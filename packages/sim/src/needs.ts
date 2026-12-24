// 가계 필요: 대체재 나누기, 묶음 비용, 부와 저축
import { ABS_LIMITS, CONSUMPTION_PER_CAPITA, GOOD_IDS, NEEDS, TICKS_PER_WEEK, TUNE, needsAt, rawMax } from './data';
import { regionById } from './economy';
import { clamp } from './rng';
import { ipow } from './rng/ipow';
import { WEALTH_MAX, WEALTH_MIN, wealthOf } from './types';
import type { GoodId, NeedDef, NeedId, Pop, PopClass, Region, World } from './types';
import type { PopPlan, RegionDay } from './market';
import { basketCostDay } from './market';

export const GOOD_INDEX = Object.fromEntries(GOOD_IDS.map((g, i) => [g, i])) as Record<GoodId, number>;

// ---------------------------------------------------------------- 하루 표 (속도용)
// 값은 needSplit·basketCostAt 과 같다 (같은 계산을 같은 순서로). 찾는 길만 짧다: 지역마다 상품 순서 가격 배열과
// 필요별 비중(그 필요의 선택지 가격이 바뀌면 지운다)을 지역 객체에 붙여 둔다 (WeakMap: 세계·불러오기마다 새로 만든다).
// 시장 단계(collectOrders·clearMarkets) 시작마다 지금 가격에 맞추고, 그 단계 안에서는 가격이 바뀌지 않는다

export const NG = GOOD_IDS.length;

/** 대체재 선택 민감도: 클수록 싼 쪽으로 쏠린다 */
export const SUBSTITUTION_EXP = 10;

/** 필요 단위 비용^-k 에 비례해서 선택지별 비중을 나누고, 상품별 최대 비중(max)을 넘는 몫은 나머지에 다시 나눈다 */
type Split = (NeedDef['options'][number] & { share: number })[];
const NEED_BY_ID = new Map(NEEDS.map((n) => [n.id, n]));
/** 필요마다 상한(max)이 있는 선택지. 나머지 선택지의 상한은 늘 1 이다 */
const CAPPED = new Map(NEEDS.map((n) => [n.id, n.options.filter((o) => o.max != null)]));
/** 같은 지역·같은 가격·같은 상한이면 같은 결과라 재사용한다 (가격이 하나라도 바뀌면 다시 계산) */
const splitCache = new WeakMap<Region, Map<NeedId, Map<number | string, { prices: number[]; split: Split; locked: GoodId[] }>>>();

/** 그 지역 가격에서 부 wealth 인 pop 이 필요를 상품별로 나눠 사는 비중 (원자재 상한은 rawMax) */
export function needSplit(r: Region, needId: NeedId, wealth = Infinity): Split {
  const need = NEED_BY_ID.get(needId)!;
  // 캐시 키: 상한이 있는 선택지의 상한 (그것이 상한 목록 전체를 정한다)
  const capped = CAPPED.get(needId)!;
  const key = capped.length === 0 ? 0 : capped.length === 1 ? rawMax(capped[0].max, wealth) : capped.map((o) => rawMax(o.max, wealth)).join(',');
  let byRegion = splitCache.get(r);
  if (!byRegion) splitCache.set(r, (byRegion = new Map()));
  let byNeed = byRegion.get(needId);
  if (!byNeed) byRegion.set(needId, (byNeed = new Map()));
  const hit = byNeed.get(key);
  if (hit && hit.locked === r.lockedGoods && samePrices(hit.prices, need, r)) return hit.split;
  const prices = need.options.map((o) => r.market[o.good].price);
  const split = computeSplit(need, prices, capsOf(need, wealth, r.lockedGoods));
  byNeed.set(key, { prices, split, locked: r.lockedGoods });
  return split;
}

/** 선택지마다 채울 수 있는 최대 비중: 상한(rawMax), 왕국이 못 만드는 상품은 0 */
export function capsOf(need: NeedDef, wealth: number, locked: readonly GoodId[]): number[] {
  return need.options.map((o) => (locked.includes(o.good) ? 0 : rawMax(o.max, wealth)));
}

/** 선택지 가격(need.options 순서)이 prices 일 때 부 wealth 인 pop 의 선택지별 비중 (AI 전망용, 캐시 없음) */
export function needSharesAt(needId: NeedId, prices: number[], wealth: number, locked: readonly GoodId[] = []): number[] {
  const need = NEED_BY_ID.get(needId)!;
  return splitShares(splitWeights(need, prices), capsOf(need, wealth, locked));
}

function samePrices(prices: number[], need: NeedDef, r: Region): boolean {
  for (let i = 0; i < prices.length; i++) if (prices[i] !== r.market[need.options[i].good].price) return false;
  return true;
}

function computeSplit(need: NeedDef, prices: number[], caps: number[]): Split {
  const share = splitShares(splitWeights(need, prices), caps);
  return need.options.map((o, i) => ({ ...o, share: share[i] }));
}

/** 선택지별 무게: (가장 싼 필요 단위 비용 / 그 선택지 비용)^k. 가격으로만 정해진다 */
export function splitWeights(need: NeedDef, prices: number[]): number[] {
  const costs = need.options.map((o, i) => o.units * prices[i]);
  const min = Math.min(...costs);
  return costs.map((c) => ipow(min / c, SUBSTITUTION_EXP));
}

/** 무게대로 나누고 상한(caps)을 넘는 몫은 나머지에 다시 나눈 비중 */
export function splitShares(weights: number[], caps: number[]): number[] {
  const share = new Array(weights.length).fill(0);
  const capped = new Array(weights.length).fill(false);
  let left = 1;
  for (let pass = 0; pass < weights.length && left > 1e-12; pass++) {
    let sum = 0;
    for (let i = 0; i < weights.length; i++) sum = sum + (capped[i] ? 0 : weights[i]);
    if (sum <= 0) break;
    let spill = 0;
    for (let i = 0; i < weights.length; i++) {
      if (capped[i]) continue;
      const max = caps[i];
      const want = share[i] + (left * weights[i]) / sum;
      if (want > max) { spill += want - max; share[i] = max; capped[i] = true; } else share[i] = want;
    }
    left = spill;
  }
  return share;
}

/** 그 부 단계의 하루 소비 묶음 비용 (지역 가격 기준) */
export function basketCostAt(r: Region, size: number, wealth: number): number {
  const units = size * CONSUMPTION_PER_CAPITA;
  const need = needsAt(wealth, r.lockedGoods);
  let v = 0;
  for (const n of NEEDS) {
    const per = need[n.id];
    if (!per) continue;
    for (const opt of needSplit(r, n.id, wealth)) v += per * units * opt.units * opt.share * r.market[opt.good].price;
  }
  return v;
}

/**
 * 필요 하나(units 단위)를 가진 현물로 채운다. 가계 주문(collectOrders)과 소작농 판매(useOwnKind)가 같이 쓰는 규칙:
 * 선택지 순서로, 상품마다 그 상품이 채울 수 있는 최대 비중(rawMax)까지만 쓴다.
 * left(GOOD_IDS 순서 수량)에서 쓴 만큼 빼고, 현물로 못 채운 필요 단위를 돌려준다
 */
export function useKind(n: NeedDef, units: number, wealth: number, left: number[]): number {
  const total = units;
  for (const opt of n.options) {
    const i = GOOD_INDEX[opt.good];
    const a = left[i];
    if (a <= 0 || units <= 0) continue;
    const use = Math.min(units, a / opt.units, rawMax(opt.max, wealth) * total);
    left[i] = a - use * opt.units;
    units -= use;
  }
  return units;
}

/** size 명, 부 wealth 인 pop 이 현물 left(GOOD_IDS 순서) 로 오늘 필요를 채우고 남는 양 (left 를 그 양으로 바꿔 돌려준다) */
export function useOwnKind(size: number, wealth: number, left: number[], locked?: readonly GoodId[]): number[] {
  const units0 = size * CONSUMPTION_PER_CAPITA;
  const need = needsAt(wealth, locked);
  for (const n of NEEDS) {
    const per = need[n.id];
    if (per) useKind(n, per * units0, wealth, left);
  }
  return left;
}

/** 왕국 주민이 잠긴 상품 g 를 열면 하루에 살 양 (지금 부 기준, 대체재는 상한까지. AI 연구 판단 outlook.ts techValue) */
export function lockedDemand(w: World, kingdomId: number, g: GoodId): number {
  let q = 0;
  for (const p of w.pops) {
    const r = regionById(w, p.regionId);
    if (r.kingdomId !== kingdomId || p.size < ABS_LIMITS.popMin) continue;
    const L = wealthOf(p), need = needsAt(L, r.lockedGoods.filter((x) => x !== g));
    for (const n of NEEDS) for (const o of n.options) if (o.good === g) q += need[n.id] * p.size * CONSUMPTION_PER_CAPITA * o.units * rawMax(o.max, L);
  }
  return q;
}

/** 하루 소득으로 감당할 수 있는 가장 높은 부 단계 (시작 부) */
export function affordableWealth(r: Region, size: number, income: number): number {
  let L = WEALTH_MIN;
  while (L < WEALTH_MAX && basketCostAt(r, size, L + 1) <= income) L++;
  return L;
}

/**
 * 부 단계 이동: 실제 소득(현금 소득 + 직접 쓴 현물)과 생활비로만 정한다. 저축을 꺼내 쓰는 돈과, 내놓았지만 안 팔리고 사라진 물건은 소득이 아니다
 * (TUNE.wealthSavWeeks > 0 이면 (기본 52) 생활비 wealthSavBuffer 주치를 넘는 저축 ÷ wealthSavWeeks 주를 소득에 더한다).
 * 소득이 다음 단계 묶음 비용의 102%를 넘으면 오르고, 지금 단계의 98%에 못 미치면 내린다.
 * 물건이 없어 필요를 못 채운 것은 생활수준(popSol)에만 나타난다
 */
export function updateWealth(p: Pop, rd: RegionDay, plan: PopPlan) {
  const L = wealthOf(p);
  const costCur = basketCostDay(rd, p.size, L);
  const costNext = basketCostDay(rd, p.size, Math.min(WEALTH_MAX, L + 1));
  p.wealth = clamp(p.wealth + wealthMove(p, L, plan.inKindValue, costCur, costNext).drift, WEALTH_MIN, WEALTH_MAX);
}

/** 저축 일부를 부를 정하는 소득에 더하는 직업 (TUNE.wealthSavWeeks) */
export const SAVINGS_COUNT: readonly PopClass[] = ['peasant', 'unskilled', 'farmer'];

/** 부 이동 한 번의 셈 (updateWealth·wealthDrivers 가 같이 쓴다): 소득 = 현금 소득 이동평균 + 쓴 현물 (+ 소작농·노동자·농부의 저축 몫), 하루 부 변화 drift */
function wealthMove(p: Pop, L: number, inKind: number, costCur: number, costNext: number) {
  // 소득 = 판 돈(현금 소득에 들어 있다) + 먹고 쓴 현물
  const income = Math.max(0, p.incomeEma);
  // 저축을 부에 넣기 (TUNE.wealthSavWeeks > 0, 기본 52, SAVINGS_COUNT 직업만): 생활비 wealthSavBuffer 주치를 넘는 저축 ÷ wealthSavWeeks 주
  const fromSavings = TUNE.wealthSavWeeks > 0 && SAVINGS_COUNT.includes(p.prof)
    ? Math.max(0, p.savings - TUNE.wealthSavBuffer * TICKS_PER_WEEK * costCur) / (TUNE.wealthSavWeeks * TICKS_PER_WEEK) : 0;
  const total = income + inKind + fromSavings;
  let drift = 0;
  if (L < WEALTH_MAX && total > costNext * 1.02) drift = Math.min(0.03, 0.03 * (total / costNext - 1));
  else if (costCur > 0 && total < costCur * 0.98) drift = -Math.min(0.03, 0.015 * (1 - total / costCur));
  return { income, inKind, fromSavings, costNow: costCur, costNext, drift };
}

/**
 * pop 하나의 부 이동 요인 (화면용 읽기 함수, 세계를 바꾸지 않는다): updateWealth 와 같은 식(wealthMove).
 * 돈 칸은 그 pop 합계 하루 값 (ƒ/일): income = 현금 소득 이동평균, inKind = 어제 쓴 현물(Pop.inKind)의 지금 지역 시장가,
 * fromSavings = 저축 몫 (생활비 wealthSavBuffer 주치를 넘는 저축 ÷ wealthSavWeeks 주, 소작농·노동자·농부가 아니면 0),
 * costNow·costNext = 지금·다음 단계 생활비 (최고 단계면 같다, 지금 지역 가격). drift = 하루 부 변화 (단계/일).
 * 가격은 하루 끝에 움직이므로 현물·생활비는 updateWealth 가 그날 쓴 값과 조금 다를 수 있다
 */
export function wealthDrivers(w: World, p: Pop): { income: number; inKind: number; fromSavings: number; costNow: number; costNext: number; drift: number } {
  const r = w.regions.find((x) => x.id === p.regionId)!;
  const L = wealthOf(p);
  let inKind = 0;
  for (const g in p.inKind) inKind += (p.inKind[g as GoodId] ?? 0) * r.market[g as GoodId].price;
  const costNow = basketCostAt(r, p.size, L);
  const costNext = L < WEALTH_MAX ? basketCostAt(r, p.size, Math.min(WEALTH_MAX, L + 1)) : costNow;
  return wealthMove(p, L, inKind, costNow, costNext);
}
