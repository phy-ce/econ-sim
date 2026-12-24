// 소작지 수확과 소작 소득
import { GOOD_IDS, SUBSISTENCE, TUNE, WORKFORCE_RATIO, tenantYield } from './data';
import { regionById, sellThrough, isSubsistence } from './economy';
import { harvestFactor } from './land';
import { taxRates } from './finance';
import { kingdomById } from './kingdoms';
import { findPop, payPops, workforce } from './pops';
import { clamp } from './rng';
import { ownUse } from './household';
import { WEALTH_MAX, WEALTH_MIN, wealthOf } from './types';
import type { Building, GoodBag, GoodId, Pop, Region, World } from './types';
import type { Book } from './market';
import { addLot, addBy, planDay } from './market';
import { NG, basketCostAt, useOwnKind } from './needs';

// ---------------------------------------------------------------- 소작

/** 소작지 채움 = 일하는 소작농 노동 인구 ÷ (칸 × 1칸 인원). 칸이 없으면 null */
function tenantFill(w: World, b: Building, pop = findPop(w, b.regionId, 'peasant', b.id)): number | null {
  if (b.level <= 0) return null;
  return (pop ? workforce(pop) : 0) / (b.level * SUBSISTENCE.workersPerCell);
}

/**
 * 소작지 여유 배율 (시제품 TUNE.tenantSlack > 0, 2026-11-01 마이크로 microB S3): 1 + tenantSlack × clamp(1 − 채움 ÷ 기준 채움, 0, 1).
 * 기준 채움(Region.tenantFill0) = 켜진 뒤 첫 수확 날의 채움이라 시작 상태에서 1배다 (시제품은 1 − 채움을 써서 시작 채움이 1 보다 낮은 세계에서 첫날부터 수확이 늘었다).
 * 소작농이 떠나 칸이 빌수록 남은 사람의 1인 수확이 늘고 (모두 떠나면 1 + tenantSlack 배), 기준보다 차면 1배다. 끔·기준 없음이면 1
 */
export function tenantSlackMult(w: World, r: Region, b?: Building, pop?: Pop): number {
  const a = TUNE.tenantSlack, f0 = r.tenantFill0;
  if (!a || !(f0 !== undefined && f0 > 0)) return 1;
  const sub = b ?? w.buildings.find((x) => x.regionId === r.id && isSubsistence(x.typeId));
  const f = sub ? tenantFill(w, sub, pop) : null;
  return f === null ? 1 : 1 + a * clamp(1 - f / f0, 0, 1);
}

/** 소작지 노동 인구 wf 의 하루 수확 */
function harvestOutput(wf: number): GoodBag {
  const bag: GoodBag = {};
  for (const g of Object.keys(SUBSISTENCE.output) as GoodId[]) bag[g] = wf * tenantYield(g);
  return bag;
}

/**
 * 소작지 수확 (빅토리아3 자급 산출): 소작농 노동 인구 × 1인당 산출.
 * 지대: 수확의 TUNE.rentShare 를 먼저 떼어 바로 시장에 팔고 대금은 그 지역 저택으로 간다 (그 지역 저택에 귀족이 있을 때. 소작농 부가 patronWealth 아래면 patronShare 만큼 덜 뗀다).
 * 남은 수확에서 식구가 그날 쓸 만큼 남기고 나머지를 판다 (splitHarvest). 판매 대금은 소작농 것이다 (토지세는 1인당 정액으로 따로 걷는다).
 */
export function harvest(w: World, book: Book) {
  for (const b of w.buildings) {
    if (!isSubsistence(b.typeId)) continue;
    const pop = findPop(w, b.regionId, 'peasant', b.id);
    b.last.output = {};
    if (!pop || pop.size <= 0) continue;
    const r = regionById(w, b.regionId);
    const { rent } = harvestShares(w, r, wealthOf(pop));
    // 소작지 여유 (TUNE.tenantSlack): 켜진 뒤 첫 수확 날의 채움을 기준으로 남긴다
    if (TUNE.tenantSlack && r.tenantFill0 === undefined) { const f = tenantFill(w, b, pop); if (f !== null && f > 0) r.tenantFill0 = f; }
    // 기상 조건이 걸리면 수확이 그만큼 줄어든다 (land.ts harvestFactor). 소작지 여유 배율 (끔이면 1)
    const out = harvestOutput(workforce(pop) * harvestFactor(w, r.id, 'arable') * tenantSlackMult(w, r, b, pop));
    const plannedWealth = w.config.atlasTiers && pop.consumptionPlan?.day === planDay(w,pop.id)
      ? pop.consumptionPlan.wealth : wealthOf(pop);
    const mine = GOOD_IDS.map((g) => (out[g] ?? 0) * (1 - rent));
    const kept = w.config.households && kingdomById(w, r.kingdomId).allocationLaw ? ownUse(pop.size, mine) : undefined;
    const { own, sell } = kept ? { own: kept, sell: mine.map((x, i) => Math.max(0, x - kept[i])) } : splitHarvest(pop.size, plannedWealth, GOOD_IDS.map((g) => (out[g] ?? 0) * (1 - rent)), r.lockedGoods);
    for (let i = 0; i < NG; i++) {
      const g = GOOD_IDS[i], q = out[g];
      if (!q) continue;
      b.last.output[g] = q;
      pop.inKind[g] = own[i];
      const rq = q * rent;
      if (rq > 1e-9) {
        r.market[g].supply += rq;
        addBy(r.market[g].supplyBy, 'subsistence', rq);
        addLot(book, r.id, g, { kind: 'rent', regionId: r.id, q: rq });
      }
      if (sell[i] <= 1e-9) continue;
      r.market[g].supply += sell[i];
      addBy(r.market[g].supplyBy, 'subsistence', sell[i]);
      addLot(book, r.id, g, { kind: 'sub', pop, q: sell[i] });
    }
  }
}

/**
 * 소작지의 남에게 가는 몫: rent = 수확 중 지대로 떼는 비율 (그 지역 저택에 귀족이 있을 때만, 부 wealth 가 patronWealth 아래면 patronShare 만큼 덜),
 * tax = 소작농 노동 인구 1명(식구 포함)이 하루에 내는 토지세 (토지세 세법일 때, 정액 × 징수율)
 */
export function harvestShares(w: World, r: Region, wealth = WEALTH_MAX): { rent: number; tax: number } {
  const base = hasLandlords(w, r.id) ? TUNE.rentShare : 0;
  const rent = wealth < TUNE.patronWealth ? base * (1 - TUNE.patronShare) : base;
  const kd = kingdomById(w, r.kingdomId);
  const tax = (taxRates(kd).land * (kd.taxRatio ?? 1)) / WORKFORCE_RATIO;
  return { rent, tax };
}

/**
 * 소작지 수확 out(GOOD_IDS 순서)을 size 명, 부 wealth 인 소작농이 나누는 법 (현물 사용 순서·상한은 collectOrders 와 같다).
 * 그날 지금 부 단계로 쓸 만큼 쓰고(own) 나머지를 판다(sell). 수확이 필요보다 적으면 다 쓰고 팔지 않는다
 */
export function splitHarvest(size: number, wealth: number, out: number[], locked?: readonly GoodId[]): { own: number[]; sell: number[] } {
  const left = useOwnKind(size, wealth, out.slice(), locked);
  return { own: out.map((x, i) => Math.max(0, x - left[i])), sell: left.map((x) => Math.max(0, x)) };
}


/**
 * 소작농 노동 인구 1인당 하루 소득: 지대(후원 포함)를 뗀 수확의 판매 대금(시장 판매율만큼) + 그날 쓴 현물의 시장가 − 1인당 토지세.
 * 쓰고 남아 버려지는 현물은 소득이 아니다
 */
export function tenantIncomePerWorker(w: World, r: Region, wealth: number): number {
  const out = harvestOutput(harvestFactor(w, r.id, 'arable') * tenantSlackMult(w, r));
  const sh = harvestShares(w, r, wealth);
  const { own, sell } = splitHarvest(1 / WORKFORCE_RATIO, wealth, GOOD_IDS.map((g) => (out[g] ?? 0) * (1 - sh.rent)), r.lockedGoods);
  let v = 0;
  for (let i = 0; i < NG; i++) {
    const mg = r.market[GOOD_IDS[i]];
    v += sell[i] * mg.price * sellThrough(mg) + own[i] * mg.price;
  }
  v -= sh.tax;
  return v;
}

/** 소작농 시작 부: 그 부의 소득(tenantIncomePerWorker × 노동 인구)으로 묶음 비용을 감당하는 가장 높은 단계 */
export function affordableTenantWealth(w: World, r: Region, size: number, wf: number): number {
  let L = WEALTH_MIN;
  while (L < WEALTH_MAX && basketCostAt(r, size, L + 1) <= tenantIncomePerWorker(w, r, L + 1) * wf) L++;
  return L;
}

/** 그 지역 저택에 귀족이 앉아 있는가 (소작지 지대를 받을 사람) */
function hasLandlords(w: World, regionId: number): boolean {
  const manor = w.buildings.find((x) => x.regionId === regionId && x.typeId === 'manor');
  const lords = manor ? findPop(w, regionId, 'aristocrat', manor.id) : undefined;
  return !!lords && lords.size > 0;
}

/** 현물 판매 대금은 판 pop 에게 */
export function paySubsistence(w: World, pop: Pop, amount: number) {
  if (!payPops([pop], amount, undefined, 'sales')) w.fund += amount;
}
