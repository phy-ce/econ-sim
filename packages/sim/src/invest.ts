// 가계 투자: 저택·금융가 지분을 사는 순서와 몫
import { SKILL_DEFS, TUNE } from './data';
import { companyById, wagesAt } from './economy';
import { shareWeight } from './ownership';
import { taxDue } from './finance';
import { choiceYield, isNoble, sellManorUnits, treasuryOver, treasuryTarget } from './owners';
import { flow, kingdomById, kingdomOf, toTreasury } from './kingdoms';
import { INVEST_CLASSES } from './policy';
import { addFund } from './pops';
import { SKILLS } from './types';
import type { Building, Pop, World } from './types';

/** 생활비를 넘는 현금 중 하루에 금고로 가는 비율 */
export const INVEST_RATE = 0.05;

/**
 * 팝의 남는 현금 (빅토리아3 투자 풀 대신 금융가 펀드): 생활비와 세금의 며칠분(TUNE.cashBufferDays)을 넘는 현금의 INVEST_RATE 가 매일
 * 그 지역 금융가 지분을 사는 데 쓰인다 (투자법이 허용한 계층만). 이것이 민간 투자의 재원이다. 쓰고 남는 소득이 꾸준하면 부 단계가 올라 쓰는 양이 는다.
 * 투자법 밖 계층은 저축을 그대로 들고 있는다. 소작농만 예외: 생활비와 세금의 TUNE.peasantKeepWeeks 주치를 넘는 저축은 그날 그 지역 저택 금고로 간다
 * (지분도 대가도 없다. 저택이 없는 지역이면 그 왕국에서 id 가 가장 작은 저택). TUNE.manorTargetMult > 0 이면 저택은 앉은 귀족의 몫이 목표에 못 미치는 만큼만 거둔다
 * (manorNeed, 소작농 인원 비율로 나눈다). 나머지는 소작농 저축에 남는다.
 * 세금은 걷는 쪽과 같은 계산(taxDue)이다: 토지세법이면 소작농은 1인당 정액을 현금으로 내고, 다른 pop 은 낼 세금이 없다.
 */
export function investSurplus(w: World, p: Pop, cashCost: number) {
  const daily = Math.max(0, cashCost) + taxDue(w, p);
  if (p.prof === 'peasant') {
    let extra = p.savings - daily * 7 * TUNE.peasantKeepWeeks;
    const m = extra > 0 ? manorOf(w, p.regionId) : undefined;
    if (!m) return;
    if (TUNE.manorTargetMult > 0) extra = Math.min(extra, manorTake(w, m, p));
    if (!(extra > 0)) return;
    p.savings -= extra;
    toTreasury(m, extra, 'skim');
    return;
  }
  const k = kingdomById(w, kingdomOf(w, p.regionId));
  if (TUNE.manorShares && isNoble(p.prof)) { nobleInvest(w, p, daily, INVEST_CLASSES[k.investLaw].includes(p.prof)); return; }
  if (!INVEST_CLASSES[k.investLaw].includes(p.prof)) return;
  const over = (p.savings - daily * TUNE.cashBufferDays) * INVEST_RATE;
  if (over <= 0) return;
  buyFinanceUnits(w, p, over);
}

/** 그 지역 금융가 지분을 산다 (지분 가격 nav) */
export function buyFinanceUnits(w: World, p: Pop, over: number) {
  const f = financeOf(w, p.regionId);
  if (!f || treasuryOver(w, f)) return;
  p.savings -= over;
  toTreasury(f, over, 'units');
  addFund(p, f.id, over / Math.max(0.01, f.nav ?? 1));
  flow(`fbuy.${isNoble(p.prof) ? 'noble' : 'other'}.${kingdomOf(w, f.regionId)}`, over);
}

/**
 * 귀족의 남는 현금 (저택 지분 TUNE.manorShares, AI 판단): 현금이 생활비·세금 cashBufferDays 일치보다 모자라면 저택 지분을 판다 (owners.ts sellManorUnits).
 * 넘으면 넘는 돈의 INVEST_RATE 로, 지분 수익률(owners.ts choiceYield: 받은 배당 이동평균 ÷ 지분 값 (부재 지주 몫이 오간 뒤), TUNE.nobleChoice 1 이면 새 돈의 기대 수익률 ownerViews)이
 * 가장 높은 곳의 지분을 산다: 금고가 목표(treasuryTarget)에 못 미친 저택 (TUNE.manorBuyScope 범위: 어느 지역·왕국이든 / 같은 왕국 / 자기 지역, 목표까지 남은 만큼만), 또는 (투자법이 허용하면) 자기 지역 금융가.
 * 같은 수익률이면 자기 지역 저택, 그다음 id 가 작은 저택. 저택은 금고 목표를 넘겨 새 지분을 팔지 않는다 (넘는 금고는 돌려주므로, 넘겨 팔면 산 돈이 바로 되돌아와 돈다).
 * TUNE.manorSellCap > 0: 저택 하나가 하루에 파는 새 지분은 받은 배당·지대 이동평균(하루) × 그 값까지 (manorRoom)
 */
function nobleInvest(w: World, p: Pop, daily: number, financeOk: boolean) {
  const gap = daily * TUNE.cashBufferDays - p.savings;
  if (gap > 0) { sellManorUnits(w, p, gap); return; }
  buyNobleUnits(w, p, -gap * INVEST_RATE, financeOk);
}

export function buyNobleUnits(w: World, p: Pop, over: number, financeOk: boolean) {
  if (!(over > 0)) return;
  // 살 수 있는 저택 (TUNE.manorBuyScope): 'world' 어느 저택이든, 'kingdom' 같은 왕국, 'region' 자기 지역만
  const scope = TUNE.manorBuyScope, kid = scope === 'kingdom' ? kingdomOf(w, p.regionId) : 0;
  let best: Building | undefined, by = -1, room = Infinity;
  for (const x of rankedManors(w)) {
    const home = x.o.regionId === p.regionId;
    if (!home && (scope === 'region' || (scope === 'kingdom' && kingdomOf(w, x.o.regionId) !== kid))) continue;
    const r = manorRoom(w, x.o);
    if (!(r > 1e-9)) continue;
    if (!best) { best = x.o; by = x.y; room = r; if (home) break; continue; }
    if (home) { if (x.y >= by) { best = x.o; by = x.y; room = r; } break; }
  }
  const f = financeOk ? financeOf(w, p.regionId) : undefined;
  const fin = f && !treasuryOver(w, f) ? f : undefined;
  const yf = fin ? choiceYield(w, fin) : -1;
  // TUNE.manorInvestSplit 1: 저택과 금융가에 수익률 비율로 나눠 산다 (둘 다 0 이면 반씩). 0: 수익률이 높은 한 곳에 다 산다
  let toFin = 0;
  if (fin && best) toFin = TUNE.manorInvestSplit ? (by + yf > 0 ? yf / (by + yf) : 0.5) : yf > by ? 1 : 0;
  else if (fin) toFin = 1;
  const buy = (o: Building, amt: number) => {
    if (!(amt > 0)) return;
    p.savings -= amt;
    toTreasury(o, amt, 'units');
    addFund(p, o.id, amt / Math.max(0.01, o.nav ?? 1));
    if (o.typeId === 'manor') flow(o.regionId === p.regionId ? 'mbuy.home' : kingdomOf(w, o.regionId) === kingdomOf(w, p.regionId) ? 'mbuy.away' : 'mbuy.foreign', amt);
    flow(`${o.typeId === 'manor' ? 'mbuy' : 'fbuy'}.noble.${kingdomOf(w, o.regionId)}`, amt);
  };
  if (best) buy(best, Math.min(over * (1 - toFin), room));
  if (fin) buy(fin, over * toFin);
}

/**
 * 저택과 그 수익률(choiceYield), 수익률 높은 순 (같으면 id 순). 금고 목표(treasuryTarget, TUNE.treasuryKeepWeeks 0 이면 없음)도 함께.
 * TUNE.manorSellCap > 0 이면 목표를 그날 처음 금고 + 받은 배당·지대 이동평균 × manorSellCap 으로 묶는다 (하루 새 지분 상한). 틱마다 처음 물을 때 정한다
 */
interface RankedManor { o: Building; y: number; target: number }
const manorRankCache = new WeakMap<World, { tick: number; list: RankedManor[]; byId: Map<number, RankedManor> }>();
function rankedManors(w: World): RankedManor[] {
  return manorRanks(w).list;
}
function manorRanks(w: World) {
  let c = manorRankCache.get(w);
  if (!c || c.tick !== w.tick) {
    const list: RankedManor[] = [];
    for (const b of w.buildings) {
      if (b.typeId !== 'manor') continue;
      let target = TUNE.treasuryKeepWeeks > 0 ? treasuryTarget(w, b) : Infinity;
      if (TUNE.manorSellCap > 0) target = Math.min(target, (b.cash ?? 0) + Math.max(0, b.profitEma) * TUNE.manorSellCap);
      list.push({ o: b, y: choiceYield(w, b), target });
    }
    list.sort((a, b) => b.y - a.y || a.o.id - b.o.id);
    c = { tick: w.tick, list, byId: new Map(list.map((x) => [x.o.id, x])) };
    manorRankCache.set(w, c);
  }
  return c;
}
/** 저택이 오늘 더 팔 수 있는 새 지분 값 = 금고 목표 − 지금 금고 (목표는 그 틱 처음 물을 때의 값) */
function manorRoom(w: World, o: Building): number {
  const x = manorRanks(w).byId.get(o.id);
  return (x ? x.target : Infinity) - (o.cash ?? 0);
}

/** 소작농 저축이 가는 저택: 그 지역 저택, 없으면 그 왕국에서 id 가 가장 작은 저택 (날마다 같은 세계면 다시 찾지 않는다) */
interface ManorCache { tick: number; byRegion: Map<number, Building>; byKingdom: Map<number, Building>; need?: Map<number, number>; peasants?: Map<number, number> }
const manorCache = new WeakMap<World, ManorCache>();
function manorCacheOf(w: World): ManorCache {
  let c = manorCache.get(w);
  if (!c || c.tick !== w.tick) {
    c = { tick: w.tick, byRegion: new Map(), byKingdom: new Map() };
    for (const b of w.buildings) {
      if (b.typeId !== 'manor') continue;
      c.byRegion.set(b.regionId, b);
      const kid = kingdomOf(w, b.regionId), cur = c.byKingdom.get(kid);
      if (!cur || b.id < cur.id) c.byKingdom.set(kid, b);
    }
    manorCache.set(w, c);
  }
  return c;
}
function manorOf(w: World, regionId: number): Building | undefined {
  const c = manorCacheOf(w);
  return c.byRegion.get(regionId) ?? c.byKingdom.get(kingdomOf(w, regionId));
}

/**
 * 저택의 하루 필요 (TUNE.manorTargetMult > 0): 앉은 귀족 1몫의 목표 = 그 지역 민간 전문가 임금 × manorTargetMult.
 * 필요 = max(0, 목표 × 앉은 몫 합 − 받은 배당·지대 이동평균) = 앉은 몫 합 × (목표 − 1몫의 하루 몫 shareWage). 앉은 사람이 없으면 0
 */
export function manorNeed(w: World, m: Building): number {
  const k = kingdomById(w, kingdomOf(w, m.regionId));
  const firm = companyById(w, k.privateIds[0]);
  const expert = firm ? wagesAt(firm, m.typeId, w, m.regionId).expert : SKILL_DEFS.expert.baseWage;
  let shares = 0;
  for (const s of SKILLS) shares += shareWeight(s) * m.employed[s];
  return Math.max(0, expert * TUNE.manorTargetMult * shares - Math.max(0, m.profitEma));
}

/**
 * 소작농 pop p 에게서 저택 m 이 오늘 거둘 수 있는 한도: 저택의 하루 필요(manorNeed) × p 인원 ÷ 그 저택으로 저축이 가는 소작농 인원.
 * 인원 비율로 나누므로 pop 순서와 상관없다. 둘 다 그날 처음 물을 때 정한다
 */
function manorTake(w: World, m: Building, p: Pop): number {
  const c = manorCacheOf(w);
  if (!c.need) {
    c.need = new Map(); c.peasants = new Map();
    for (const q of w.pops) {
      if (q.prof !== 'peasant' || q.size <= 0) continue;
      const mq = c.byRegion.get(q.regionId) ?? c.byKingdom.get(kingdomOf(w, q.regionId));
      if (mq) c.peasants.set(mq.id, (c.peasants.get(mq.id) ?? 0) + q.size);
    }
  }
  let need = c.need.get(m.id);
  if (need === undefined) { need = manorNeed(w, m); c.need.set(m.id, need); }
  const n = c.peasants!.get(m.id) ?? 0;
  return n > 0 ? (need * p.size) / n : 0;
}

/** 지역의 금융가 (지역 id → 건물, 날마다 같은 세계면 다시 찾지 않는다) */
const financeCache = new WeakMap<World, { tick: number; byRegion: Map<number, Building> }>();
function financeOf(w: World, regionId: number): Building | undefined {
  let c = financeCache.get(w);
  if (!c || c.tick !== w.tick) {
    c = { tick: w.tick, byRegion: new Map() };
    for (const b of w.buildings) if (b.typeId === 'finance') c.byRegion.set(b.regionId, b);
    financeCache.set(w, c);
  }
  return c.byRegion.get(regionId);
}
