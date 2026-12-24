import { ABS_LIMITS, BUILDING_BY_ID, GOOD_IDS, GOODS, NEEDS, SKILL_DEFS, TUNE, getMethod, regionPerk, tenantYield } from './data';
import { STAFFING_HORIZON, extraNeed, poolKey, poolOf } from './staffing';
import { workforce } from './pops';
import { FLOW_ZERO, availableMethods, collectionRatio, mainOutput, priceFormula, isGovernment, regionById, shippingRate, wageCostOf, wagesAt } from './economy';
import { harvestFactorEma } from './land';
import { BY_EMA, PRICE_MIN } from './market';
import { lockedDemand } from './needs';
import { clamp } from './rng';
import { SKILLS } from './types';
import type { Building, Company, GoodId, Kingdom, MethodDef, Region, Skill, World } from './types';

/**
 * 시장 전망: AI 투자 판단의 공통 바탕. 상품마다 대륙 전체의 앞으로의 수요와 공급을 세고 그 비율로 장기 가격을 본다.
 * - 수요 = 지금 수요(이동평균) + 공사 중인 건물의 투입 + 대체 수요 + 공사 중 건물이 데려갈 소작농의 수확 (freed)
 * - 잠재 수요: 더 나은 방식으로 바꾸면 쓸 투입. AI 투자 판단은 세지 않고, 화면 미리보기(estimateAfterEntry)의 산출 값 변화에만 들어간다
 * - 공급 = 지금 공급 + 공사 중인 건물의 산출
 * 같은 주에 착공하면 전망에 바로 반영해(add) 여럿이 같은 빈자리로 몰리지 않게 한다.
 */
export interface Outlook {
  demand: GoodSums;
  latent: GoodSums;
  supply: GoodSums;
  /**
   * withLatent: 잠재 수요까지 센 가격 (파는 쪽). 사는 쪽(원료비)은 false.
   * regionId: 지역 밖으로 못 나가는 상품(perishable, 운송)은 그 지역의 수요·공급만 센다 (price·sellRate·sold 모두. 다른 상품은 대륙 그대로)
   */
  price(g: GoodId, dS?: number, dD?: number, withLatent?: boolean, regionId?: number): number;
  /** 공급 dS 를 더했을 때 대륙 공급 중 팔리는 비율 0..1 (수요 = 지금 + 잠재 + 그 값에서 돌아오는 수요) */
  sellRate(g: GoodId, dS?: number, regionId?: number): number;
  /** 공급 dS, 수요 dD 를 더했을 때 대륙 공급 중 수요(withLatent: 잠재 수요까지)가 사 가는 비율 0..1 (시장은 공급자마다 같은 비율로 판다) */
  sold(g: GoodId, dS?: number, dD?: number, withLatent?: boolean, regionId?: number): number;
  /** 지역 밖으로 못 나가는 상품의 그 지역 수요·잠재 수요·공급 (공사 중 포함, 대륙 값과 같은 셈). 다른 상품은 대륙 값 */
  local(g: GoodId, regionId: number): { demand: number; latent: number; supply: number };
  /**
   * 소작농을 데려와 생기는 수요: 이 지역에 방식 m 을 levels 레벨 새로 돌리면 하급 일꾼(노동자·농부) 중 소작농 몫(peasantShare)이
   * 소작지를 떠나 그 수확(1인당 tenantYield)을 시장에서 사거나 더는 팔지 않는다. 상품 g 의 (수요 − 공급) 증가를 수요로 센다.
   */
  freed(g: GoodId, regionId: number, m: MethodDef, levels: number): number;
  /**
   * 남는 투입재 (투입 충족 Outlook.fill 의 바탕): 대륙 공급(이동평균, 기상 조건 보정, 절반 넘게 지은 공사의 산출) − 대륙 수요(이동평균) − 공사 중 건물의 투입.
   * 같은 주에 착공을 정하면 add 가 그 투입을 뺀다 (주간 공유 풀: 여러 공사가 같은 남는 양을 다시 세지 않는다)
   */
  spare: GoodSums;
  /**
   * 이 방식 levels 레벨의 투입 충족 0..1 = 투입재마다 min(1, 남는 양 ÷ 필요) 중 가장 작은 값 (생산은 가장 모자란 투입을 따른다).
   * 아무도 만들지도 쓰지도 않는 투입재(대륙 공급·수요 < 1, 공사 중 포함)는 1로 본다 (첫 공사)
   */
  fill(m: MethodDef, levels: number): number;
  /**
   * running: 이미 있는 건물이 방식을 바꾼 것이라 산출도 바로 남는 양에 더한다 (새 공사는 산출을 더하지 않는다).
   * regionId: 그 건물·공사의 지역 (지역 밖으로 못 나가는 상품의 지역 값에 더한다. 새 공사면 소작농을 데려와 생기는 수요 freed 도 더한다)
   */
  add(m: MethodDef, levels: number, perk: number, running?: boolean, regionId?: number): void;
}

/** 아무도 만들지 않는 투입재는 곧 누군가 공급한다고 보고 이 배율로 친다 */
const UNSUPPLIED_INPUT = 1.25;
/** 지역 밖으로 못 나가는 상품 (운송): 전망이 지역마다 따로 센다 */
const PERISHABLE = GOOD_IDS.filter((g) => GOODS[g].perishable);
const PRODUCIBLE = new Set<GoodId>(Object.values(BUILDING_BY_ID).flatMap((t) => t.methods.flatMap((m) => GOOD_IDS.filter((g) => (m.outputs[g] ?? 0) > 0))));

/** 장기 가격: 가격 공식과 같은 모양 (수요/공급 비율) */
function longRunPrice(g: GoodId, D: number, S: number): number {
  // 시장과 같은 공식 (economy.ts priceFormula). 사고파는 양이 둘 다 없으면 범위 아래 끝으로 본다
  if (Math.min(D, S) <= FLOW_ZERO && D <= S) return GOODS[g].basePrice * PRICE_MIN;
  return priceFormula(g, D, S);
}

/**
 * 지역의 하급 일자리 곳간(staffing.ts labourPool 의 노동자 셈) 중 소작농 몫 0..1: 실업자는 전부, 일하는 사람(소작농 포함)은 공사 기간 안에 옮겨 오는 몫.
 * 같은 직종(노동자) 재직자와 귀족·자본가는 세지 않는다
 */
function peasantShare(w: World, regionId: number): number {
  const reach = Math.min(1, TUNE.switchRate * STAFFING_HORIZON);
  let all = 0, mine = 0;
  for (const p of w.pops) {
    if (p.regionId !== regionId || p.prof === 'capitalist' || p.prof === 'aristocrat') continue;
    // 저택 지분(TUNE.manorShares): 하급 귀족은 노동자·농부 자리에 가지 않는다
    if (TUNE.manorShares && p.prof === 'gentry') continue;
    if (p.prof === 'unskilled' && p.work !== 0) continue;
    const q = workforce(p) * (p.work === 0 ? 1 : reach);
    all += q;
    if (p.prof === 'peasant') mine += q;
  }
  return all > 0 ? mine / all : 0;
}

type GoodSums = Record<GoodId, number>;
type LocalSums = Record<'demand' | 'latent' | 'supply', Partial<GoodSums>>;
type AddLocal = (regionId: number, key: keyof LocalSums, g: GoodId, q: number) => void;

/** 지역 밖으로 못 나가는 상품(운송)의 지역별 합 (대륙 합으로 보면 한 지역의 공급이 다른 지역의 수요를 채우는 것처럼 보인다) */
function localSums(w: World): Map<number, LocalSums> {
  const out = new Map<number, LocalSums>();
  for (const r of w.regions) {
    const x: LocalSums = { demand: {}, latent: {}, supply: {} };
    for (const g of PERISHABLE) { x.demand[g] = r.market[g].demandEma; x.latent[g] = 0; x.supply[g] = Math.max(0, r.market[g].supplyEma); }
    out.set(r.id, x);
  }
  return out;
}

/**
 * 기상 조건으로 줄어든 공급은 일시적이다: 조건이 걸렸던 땅의 생산자(소작지·건물) 공급을 평년 양으로 되돌려 센다.
 * 공급 EMA 에 남아 있는 배율로 나눈다 (조건이 막 시작했으면 덜, 막 끝났으면 아직 조금). 소작지는 그날 수확을 팔고(1일 전), 건물은 전날 만든 것을 판다(2일 전)
 */
function restoreHarvest(w: World, supply: GoodSums) {
  if (!(TUNE.harvestChance > 0)) return;
  for (const r of w.regions) {
    const ema = new Map<string, number>();
    for (const g of GOOD_IDS) for (const [src, q] of Object.entries(r.market[g].supplyByEma ?? {})) {
      const typeId = src === 'subsistence' ? src : src.startsWith('bld:') ? src.slice(4) : null;
      const land = typeId ? BUILDING_BY_ID[typeId].land : undefined;
      if (!land || land === 'plot') continue;
      const lag = src === 'subsistence' ? 1 : 2, key = `${land}:${lag}`;
      let f = ema.get(key);
      if (f === undefined) ema.set(key, (f = harvestFactorEma(w, r.id, land, BY_EMA, lag)));
      if (f < 1 && f > 0) supply[g] += q * (1 / f - 1);
    }
  }
}

/** 더 나은 방식으로 바꿀 만한 건물: 레벨당 투입이 cur → best 로 바뀌고, 사람이 need 만큼 더 필요하다 */
interface Switcher { b: Building; r: Region; cur: MethodDef; best: MethodDef; need: [Skill, number][] }

/** 기본가로 따져 지금 방식보다 5% 넘게 나은 방식이 있는 건물. 건축사무소는 하루 포인트가 더 많은 방식 (ai.ts 가 고르는 기준. 그 자재 수요를 보고 광산 같은 원료 건물이 들어온다) */
function switchers(w: World): Switcher[] {
  const out: Switcher[] = [];
  for (const b of w.buildings) {
    const c = w.companies.find((x) => x.id === b.companyId);
    if (!c || !b.active || BUILDING_BY_ID[b.typeId].auto) continue;
    const cur = getMethod(b.typeId, b.methodId);
    if (cur.seats) continue;
    let best: MethodDef | null = null, bestV = cur.construction ?? baseValue(cur, c);
    for (const m of availableMethods(c, b.typeId)) {
      if (m.id === cur.id) continue;
      if (cur.construction) { if ((m.construction ?? 0) > bestV) { best = m; bestV = m.construction!; } continue; }
      const v = baseValue(m, c);
      if (v > bestV * 1.05) { best = m; bestV = v; }
    }
    if (best) out.push({ b, r: regionById(w, b.regionId), cur, best, need: Object.entries(extraNeed(best, b.level, c.state, b)) as [Skill, number][] });
  }
  return out;
}

/**
 * 잠재 수요 latent 를 채운다: 더 나은 방식(switchers)이 더 쓰는 투입재 중 실제로 바꿀 수 있는 몫만.
 * 일손 = 지역·직종마다 곳간 ÷ 그 지역 후보들이 더 필요한 사람 (후보 순서와 무관),
 * 투입 = 세는 상품을 뺀 다른 새 투입재가 남는 양으로 얼마나 채워지는가 (세는 상품 자신으로 막으면 공구·금속이 시작되지 못한다)
 */
function countLatent(w: World, demand: GoodSums, supply: GoodSums, latent: GoodSums, addLocal: AddLocal) {
  const cands = switchers(w);
  const need = new Map<string, number>(), pools = new Map<string, number>();
  for (const x of cands) for (const [s, n] of x.need) { const k = poolKey(x.r, s); need.set(k, (need.get(k) ?? 0) + n); }
  const room = {} as GoodSums;
  for (const g of GOOD_IDS) room[g] = supply[g] - demand[g];
  for (const x of cands) {
    let fL = 1;
    for (const [s] of x.need) {
      const n = need.get(poolKey(x.r, s)) ?? 0;
      if (n > 0) fL = Math.min(fL, clamp(poolOf(w, x.r, s, pools) / n, 0, 1));
    }
    const extra: [GoodId, number][] = [];
    for (const g of GOOD_IDS) {
      const e = ((x.best.inputs[g] ?? 0) - (x.cur.inputs[g] ?? 0)) * x.b.level;
      if (e > 0) extra.push([g, e]);
    }
    for (const [g, e] of extra) {
      let fI = 1;
      for (const [h, eh] of extra) if (h !== g) fI = Math.min(fI, clamp(room[h] / eh, 0, 1));
      latent[g] += e * (fL * fI);
      addLocal(x.r.id, 'latent', g, e * (fL * fI));
    }
  }
}

/** 대체 수요: 가공품이 비싸서 원자재로 버티는 가계 수요의 절반은 값이 내려가면 돌아온다 (공장의 원료 수요는 대체하지 않는다) */
function addSubstitutes(w: World, demand: GoodSums) {
  const household = (g: GoodId) => w.regions.reduce((a, r) => a + Object.entries(r.market[g].demandByEma ?? {}).reduce((x, [k, v]) => x + (k.startsWith('pop:') ? v : 0), 0), 0);
  for (const n of NEEDS) for (const opt of n.options) {
    if (!opt.appeal || opt.appeal <= 1) continue;
    for (const other of n.options) if (other !== opt) demand[opt.good] += (household(other.good) / other.units) * opt.units * 0.5;
  }
}

export function marketOutlook(w: World): Outlook {
  const shareMemo = new Map<number, number>();
  const shareOf = (regionId: number) => { let x = shareMemo.get(regionId); if (x === undefined) shareMemo.set(regionId, (x = peasantShare(w, regionId))); return x; };
  const freed = (g: GoodId, regionId: number, m: MethodDef, levels: number) => {
    const q = tenantYield(g);
    if (!q) return 0;
    return q * ((m.workers.unskilled ?? 0) + (m.workers.farmer ?? 0)) * levels * shareOf(regionId);
  };
  const demand = {} as GoodSums, latent = {} as GoodSums, supply = {} as GoodSums, spare = {} as GoodSums;
  for (const g of GOOD_IDS) {
    let d = 0, s = 0;
    for (const r of w.regions) { d += r.market[g].demandEma; s += r.market[g].supplyEma; }
    demand[g] = d; latent[g] = 0; supply[g] = Math.max(0, s);
  }
  const LOCAL = localSums(w);
  const addLocal: AddLocal = (regionId, key, g, q) => {
    const x = LOCAL.get(regionId);
    if (x && GOODS[g].perishable) x[key][g] = (x[key][g] ?? 0) + q;
  };
  restoreHarvest(w, supply);
  for (const g of GOOD_IDS) spare[g] = supply[g] - demand[g];
  for (const k of w.constructions) {
    const m = getMethod(k.typeId, k.methodId);
    const perk = 1 + regionPerk(k.regionId, k.typeId, w);
    // 남는 투입재에는 절반 넘게 지은 공사의 산출만 센다 (막 시작한 공사의 산출을 믿고 지으면 원료가 끊긴다)
    const half = k.points >= k.required / 2;
    for (const g of GOOD_IDS) {
      const out = (m.outputs[g] ?? 0) * perk * (k.levels ?? 1), inp = (m.inputs[g] ?? 0) * (k.levels ?? 1);
      supply[g] += out;
      demand[g] += inp;
      spare[g] -= inp;
      if (half) spare[g] += out;
      addLocal(k.regionId, 'supply', g, out);
      addLocal(k.regionId, 'demand', g, inp);
    }
  }
  // 공사 중 건물이 데려갈 소작농의 수확도 수요로 센다 (freed, 남는 투입재 spare 에는 넣지 않는다)
  for (const k of w.constructions) {
    const m = getMethod(k.typeId, k.methodId);
    for (const g of GOOD_IDS) { const q = freed(g, k.regionId, m, k.levels ?? 1); demand[g] += q; addLocal(k.regionId, 'demand', g, q); }
  }
  countLatent(w, demand, supply, latent, addLocal);
  addSubstitutes(w, demand);
  /** 이 상품을 볼 범위의 수요·잠재 수요·공급: 지역 밖으로 못 나가는 상품이고 지역이 주어지면 그 지역, 아니면 대륙 */
  const view = (g: GoodId, regionId?: number) => {
    const x = regionId != null && GOODS[g].perishable ? LOCAL.get(regionId) : undefined;
    return x ? { D: x.demand[g] ?? 0, L: x.latent[g] ?? 0, S: x.supply[g] ?? 0 } : { D: demand[g], L: latent[g], S: supply[g] };
  };
  return {
    demand, latent, supply, spare, freed,
    local(g, regionId) { const v = view(g, regionId); return { demand: v.D, latent: v.L, supply: v.S }; },
    fill(m, levels) {
      let f = 1;
      if (!(levels > 0)) return f;
      for (const k in m.inputs) {
        const g = k as GoodId, need = (m.inputs[g] ?? 0) * levels;
        if (!(need > 0)) continue;
        // 첫 공사: 아무도 만들지도(공사 중 포함) 쓰지도 않는 투입재는 다 채운다고 본다. 그 수요를 보고 원료 건물이 들어온다
        // (막으면 광석 → 철처럼 수요가 없어 아무도 원료를 만들지 않는 사슬이 영원히 시작되지 않는다). 착공하면 add 가 수요를 더해 다음 공사는 막힌다
        if (PRODUCIBLE.has(g) && supply[g] < ABS_LIMITS.unsuppliedQty && demand[g] < ABS_LIMITS.unsuppliedQty) continue;
        f = Math.min(f, clamp(spare[g] / need, 0, 1));
      }
      return f;
    },
    price(g, dS = 0, dD = 0, withLatent = true, regionId) {
      const v = view(g, regionId);
      const S = v.S + dS, D = v.D + dD + (withLatent ? v.L : 0);
      if (S < ABS_LIMITS.unsuppliedQty && dD > 0) return GOODS[g].basePrice * UNSUPPLIED_INPUT;
      return longRunPrice(g, D, S);
    },
    sellRate(g, dS = 0, regionId) {
      const v = view(g, regionId);
      const S = v.S + dS;
      if (S < 1e-6) return 1;
      return Math.min(1, (v.D + v.L) / S);
    },
    sold(g, dS = 0, dD = 0, withLatent = false, regionId) {
      const v = view(g, regionId);
      const S = v.S + dS;
      return S < 1e-6 ? 1 : Math.min(1, (v.D + dD + (withLatent ? v.L : 0)) / S);
    },
    add(m, levels, perk, running = false, regionId) {
      for (const g of GOOD_IDS) {
        const out = (m.outputs[g] ?? 0) * levels * perk, inp = (m.inputs[g] ?? 0) * levels;
        supply[g] += out;
        demand[g] += inp;
        const q = regionId != null && !running ? freed(g, regionId, m, levels) : 0;
        demand[g] += q;
        spare[g] -= inp;
        if (running) spare[g] += out;
        if (regionId != null) { addLocal(regionId, 'supply', g, out); addLocal(regionId, 'demand', g, inp + q); }
      }
    },
  };
}

/** 기본가 기준 하루 이윤 (방식끼리 비교용) */
export function baseValue(m: MethodDef, c: Company): number {
  let v = 0;
  for (const g of GOOD_IDS) v += ((m.outputs[g] ?? 0) - (m.inputs[g] ?? 0)) * GOODS[g].basePrice;
  return v - wageCostOf(m, c.wages, c.state);
}

interface Valuation { revenue: number; inputCost: number; wageCost: number; profit: number; utilization: number }

/**
 * 새로 지을지 판단할 때 쓰는 장기 임금: 그 지역 회사 임금(wagesAt)과 지역 시장 임금 52주 이동평균(Region.wageAvg) 중 큰 값.
 * 지역을 안 주거나 지역 임금이 아직 없으면 지금 임금과 기본 임금 × TUNE.investWage 중 큰 값.
 * 왕실의 정부 건물(행정청 등)은 정책(국영 임금 수준)이 정하므로 지금 국영 임금 그대로 본다
 */
export function longRunWages(c: Company, typeId: string, w?: World, r?: Region): Record<Skill, number> {
  if (w && r?.wages) {
    const now = wagesAt(c, typeId, w, r.id);
    if (c.state && isGovernment(typeId)) return now;
    const lr = {} as Record<Skill, number>;
    for (const s of SKILLS) lr[s] = Math.max(now[s], r.wageAvg?.[s] ?? now[s]);
    return lr;
  }
  if (c.state && c.stateWages && isGovernment(typeId)) return c.stateWages;
  const out = {} as Record<Skill, number>;
  for (const s of SKILLS) out[s] = Math.max(c.wages[s], SKILL_DEFS[s].baseWage * TUNE.investWage);
  return out;
}

/**
 * 한 지역에 이 방식으로 levels 개를 새로 돌릴 때의 장기 하루 손익 (가장 이익이 나는 가동률로).
 * existing: 이미 돌고 있는 레벨의 손익 (그 산출과 투입은 이미 전망에 들어 있으므로 더하지 않는다). 짓기와 철거를 같은 계산으로 비교한다.
 * 매출 = 산출 × 팔리는 비율 × 값. 값은 들어간 뒤의 장기 가격과 현지 가격의 평균이고, 지역 밖으로 나가는 몫은 운송비를 뺀다.
 * 팔리는 비율 = 수요(지금 + 공사 중 투입 + 대체 수요 + 데려올 소작농의 수확 freed) ÷ (공급 + 내 산출), 장기 가격도 같은 수요로 (잠재 수요 제외).
 * 투입재: 사들인 뒤의 장기 가격(잠재 수요 제외)과 현지 가격의 평균, 지역에서 모자란 몫은 운송비를 더한다.
 */
export function valueMethod(w: World, o: Outlook, r: Region, c: Company, typeId: string, m: MethodDef, levels = 1, existing = false, fill?: number): Valuation {
  const fixed = valueFixed(w, r, c, typeId, m);
  let best: Valuation | null = null;
  for (const u of [1, 0.75, 0.5, 0.25]) {
    const v = valueAt(o, r, c, m, levels * u, existing, fixed, fill);
    if (!best || v.profit > best.profit) best = { ...v, utilization: u };
  }
  return best!;
}

/** valueAt 에서 가동률과 무관한 값 (가동률마다 다시 세지 않는다) */
interface ValueFixed {
  perk: number;
  ship: number;
  /** 행정청: 그 왕국과 공사 중인 행정청까지 센 지금 징수 한도 */
  kingdom?: Kingdom;
  cap: number;
  /** 레벨 1 장기 인건비 */
  wage: number;
  /** 이 방식이 쓰거나 만드는 상품 (GOOD_IDS 순서) */
  goods: GoodId[];
}

const goodsCache = new WeakMap<MethodDef, GoodId[]>();
function goodsOf(m: MethodDef): GoodId[] {
  let gs = goodsCache.get(m);
  if (!gs) goodsCache.set(m, (gs = GOOD_IDS.filter((g) => (m.outputs[g] ?? 0) !== 0 || (m.inputs[g] ?? 0) !== 0)));
  return gs;
}

function valueFixed(w: World, r: Region, c: Company, typeId: string, m: MethodDef): ValueFixed {
  const perk = 1 + regionPerk(r.id, typeId, w);
  const ship = shippingRate(w, r.id);
  let kingdom: Kingdom | undefined, cap = 0;
  if (m.taxCapacity && c.state) {
    kingdom = w.kingdoms.find((x) => x.id === r.kingdomId);
    // 공사 중인 행정청의 한도도 이미 있는 것으로 친다
    let pending = 0;
    for (const x of w.constructions) {
      const pm = getMethod(x.typeId, x.methodId);
      if (pm.taxCapacity && regionById(w, x.regionId).kingdomId === r.kingdomId) pending += pm.taxCapacity * (x.levels ?? 1);
    }
    if (kingdom) cap = (kingdom.taxCapacity ?? 0) + pending * TUNE.adminScale;
  }
  // 새로 지을지 판단할 때는 장기 임금으로 본다 (longRunWages)
  const wage = wageCostOf(m, longRunWages(c, typeId, w, r), c.state);
  return { perk, ship, kingdom, cap, wage, goods: goodsOf(m) };
}

/**
 * 투입 충족 (fill): 주어지면 그 값, 아니면 새로 짓는 레벨(existing = false)이면 전망의 남는 투입재로 채우는 비율 (Outlook.fill,
 * 가동률마다 그 필요로 센다). 매출(행정청 세금 몫 포함)과 원료비에 곱하고 인건비는 그대로 낸다 (생산은 가장 모자란 투입을 따른다)
 */
function valueAt(o: Outlook, r: Region, c: Company, m: MethodDef, levels: number, existing: boolean, fixed: ValueFixed, fillIn?: number): Omit<Valuation, 'utilization'> {
  const { perk, ship } = fixed;
  let revenue = 0, inputCost = 0;
  // 쓰지도 만들지도 않는 상품은 산출·투입이 0 이라 건너뛴다
  for (const g of fixed.goods) {
    const out = (m.outputs[g] ?? 0) * levels * perk;
    if (out > 0) {
      const dS = existing ? 0 : out;
      const outside = GOODS[g].perishable ? 0 : clamp(1 - r.market[g].demandEma / out, 0, 1);
      // 잠재 수요는 세지 않고 팔리는 몫만 판다고 본다
      const dD = existing ? 0 : o.freed(g, r.id, m, levels);
      const p = o.price(g, dS, dD, false, r.id);
      const sold = o.sold(g, dS, dD, false, r.id);
      // 지역 밖으로 못 나가는 상품은 이 지역의 장기 가격(내 산출을 넣은 값)만 본다. 지금 현지 값은 공급이 없으면 가격 상한이라 들어간 뒤의 값과 크게 다르다
      if (GOODS[g].perishable) revenue += out * sold * p;
      else revenue += out * sold * ((1 - outside) * (p + r.market[g].price) / 2 + outside * p * (1 - ship));
    }
    const inp = (m.inputs[g] ?? 0) * levels;
    if (inp > 0) {
      const dD = existing ? 0 : inp;
      const lr = PRODUCIBLE.has(g) ? Math.min(o.price(g, 0, dD, false, r.id), GOODS[g].basePrice * UNSUPPLIED_INPUT) : o.price(g, 0, dD, false, r.id);
      const p = (lr + r.market[g].price) / 2;
      const imported = GOODS[g].perishable ? 0 : clamp(1 - r.market[g].supplyEma / inp, 0, 1);
      inputCost += inp * p * (1 + ship * imported);
    }
  }
  // 행정청: 지금 한도 때문에 못 걷는 세금을 이만큼 더 걷는다
  if (m.taxCapacity && c.state) {
    const k = fixed.kingdom;
    // 늘어난 한도만큼 징수율 곡선이 오르는 몫 × 걷어야 할 세금
    if (k) {
      const cap = fixed.cap, n = k.taxDue ?? 0, add = m.taxCapacity * TUNE.adminScale * levels * perk;
      revenue += (k.taxOwed ?? 0) * (existing ? collectionRatio(cap, n) - collectionRatio(Math.max(0, cap - add), n) : collectionRatio(cap + add, n) - collectionRatio(cap, n));
    }
  }
  const fill = fillIn ?? (!existing ? o.fill(m, levels) : 1);
  if (fill < 1) { revenue *= fill; inputCost *= fill; }
  const wageCost = fixed.wage * levels;
  return { revenue, inputCost, wageCost, profit: revenue - inputCost - wageCost };
}

/** 이 기술을 열면 회사가 얻는 하루 가치 추정 */
export function techValue(w: World, o: Outlook, c: Company, techId: string): number {
  let value = 0;
  const home = w.regions.find((r) => r.kingdomId === c.kingdomId)!;
  for (const t of Object.values(BUILDING_BY_ID)) {
    for (const m of t.methods) {
      if (m.tech !== techId) continue;
      for (const b of w.buildings) {
        if (b.companyId !== c.id || b.typeId !== t.id) continue;
        const r = regionById(w, b.regionId);
        value += Math.max(0, valueMethod(w, o, r, c, t.id, m, b.level).profit - valueMethod(w, o, r, c, t.id, getMethod(b.typeId, b.methodId), b.level).profit);
      }
      value += Math.max(0, valueMethod(w, o, home, c, t.id, m, 1).profit);
      // 이 기술이 여는 주민 수요 (data.ts lockedGoodsFor): 열기 전에는 수요가 없어 값이 안 오르므로, 그 수요를 채울 레벨의 기본가 이윤으로 본다
      for (const g of home.lockedGoods) if ((m.outputs[g] ?? 0) > 0) value += (lockedDemand(w, c.kingdomId, g) / m.outputs[g]!) * Math.max(0, baseValue(m, c));
    }
  }
  return value;
}

/**
 * 건설 미리보기. 기본은 AI의 잉여분 기준이며 shared는 기존 주문과 비례 경쟁하는 화면용 추정이다.
 * wages 는 보는 회사의 임금이다. outputPriceChange 는 들어간 뒤 대표 산출(mainOutput)의 장기 가격 변화율이다
 */
export function estimateAfterEntry(
  w: World, regionId: number, typeId: string, methodId: string, wages: Record<Skill, number>, levels = 1,
  inputModel: 'spare' | 'shared' = 'spare',
): Valuation & { margin: number; outputPriceChange: number; inputFill?: number; bottleneck?: GoodId } {
  const r = regionById(w, regionId);
  const owner = w.companies.find((c) => c.wages === wages) ?? w.companies.find((c) => c.state && c.kingdomId === r.kingdomId)!;
  const m = getMethod(typeId, methodId);
  const o = marketOutlook(w);
  // 화면 추정에만 쓴다. AI 투자는 남는 투입재(spare)를 겹쳐 세지 않는다
  function sharedInputs(scale: number) {
    let inputFill = 1, bottleneck: GoodId | undefined;
    for (const good of Object.keys(m.inputs) as GoodId[]) {
      const need = (m.inputs[good] ?? 0) * scale;
      if (need <= 0) continue;
      const { supply, demand } = o.local(good,regionId);
      const ratio = supply / (demand + need);
      if (ratio < inputFill) { inputFill = Math.max(0,ratio); bottleneck = good; }
    }
    return { inputFill, bottleneck };
  }
  const forecast = inputModel === 'shared' ? { ...o, fill: (_m: MethodDef, scale: number) => sharedInputs(scale).inputFill } : o;
  const v = valueMethod(w, forecast, r, { ...owner, wages }, typeId, m, levels);
  const g = mainOutput(typeId, methodId);
  const before = g ? o.price(g, 0, 0, true, regionId) : 0;
  const after = g ? o.price(g, (m.outputs[g] ?? 0) * levels, 0, true, regionId) : 0;
  const per = (x: number) => x / levels;
  const cost = per(v.inputCost) + per(v.wageCost);
  return {
    revenue: per(v.revenue), inputCost: per(v.inputCost), wageCost: per(v.wageCost), profit: per(v.profit), utilization: v.utilization,
    margin: cost > 0 ? per(v.profit) / cost : 0, outputPriceChange: before > 0 ? after / before - 1 : 0,
    ...(inputModel === 'shared' ? sharedInputs(levels*v.utilization) : {}),
  };
}
