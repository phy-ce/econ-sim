// 가계 (2026-12-23 사용자, DECISIONS 7-68, WorldConfig.households): 의·식·주·여가 × 필수·생활·사치.
// 1. 하루에 현금의 1/SPEND_DAYS 을 쓴다. 필수(식량 먼저) → 생활 → 남은 돈.
// 2. 남은 돈의 절반은 투자를 시도한다. 투자하지 못한 돈과 나머지 절반은 사치에 쓴다.
// 3. 생활수준 = 어제 소비한 물건의 기본가 값 ÷ 필수 한 묶음의 값.
// 여기는 세계를 모르는 계산만 둔다. 주문·결제는 market.ts 가 한다.
import { CONSUMPTION_PER_CAPITA, GOODS, GOOD_IDS, NEEDS, needsAt } from './data';
import type { GoodId, HouseholdFill } from './types';

export type Tier = 'basic' | 'living' | 'luxury';
export type Category = 'food' | 'clothing' | 'housing' | 'leisure';
export interface Cell { tier: Tier; category: Category; /** 소비 단위 1의 하루 금액 (기본가). 사치는 몫 */ amount: number; /** 이 중 싼 쪽을 산다 */ goods: GoodId[] }
const cell = (tier: Tier, category: Category, amount: number, ...goods: GoodId[]): Cell => ({ tier, category, amount, goods });
export const CELLS: Cell[] = [
  cell('basic', 'food', 1.5, 'grain', 'food'),
  cell('basic', 'clothing', 0.15, 'fiber', 'cloth'),
  cell('basic', 'housing', 0.1, 'timber', 'fuel'),
  cell('basic', 'leisure', 0.05, 'liquor'),
  cell('living', 'food', 0.5, 'food'),
  cell('living', 'clothing', 0.4, 'cloth'),
  cell('living', 'housing', 0.4, 'furniture'),
  cell('living', 'leisure', 0.1, 'paper'),
  cell('living', 'leisure', 0.1, 'transport'),
  cell('luxury', 'food', 0.25, 'meat'),
  cell('luxury', 'clothing', 0.25, 'luxury_cloth'),
  cell('luxury', 'housing', 0.25, 'luxury_furniture'),
  cell('luxury', 'leisure', 0.25, 'electronics'),
];
const total = (t: Tier) => CELLS.filter((c) => c.tier === t).reduce((a, c) => a + c.amount, 0);
export const BASIC_VALUE = total('basic');
export const LIVING_VALUE = total('living');
/** 하루에 현금의 1/28 을 쓴다 */
export const SPEND_DAYS = 28;
export const INVEST_SHARE = 0.5;
/** 연간 인구 증가율 = GROWTH_BASE + 생활 충족률 × GROWTH_LIVING − 식량 부족률 × GROWTH_HUNGER (2026-12-23 사용자: 최고 3%, 식량 0%면 −10%) */
export const GROWTH_BASE = 0.01, GROWTH_LIVING = 0.02, GROWTH_HUNGER = 0.11;
export const yearlyGrowth = (food: number, living: number) => GROWTH_BASE + GROWTH_LIVING * living - GROWTH_HUNGER * (1 - food);

const GI = CELLS.map((c) => c.goods.map((g) => GOOD_IDS.indexOf(g)));
/** 상품 하나가 채우는 필요 (곡물만 기본가의 2배, 나머지는 기본가. data.ts NEEDS) */
const FILL = GOOD_IDS.map((g) => { for (const n of NEEDS) for (const o of n.options) if (o.good === g) return 1 / o.units; return GOODS[g].basePrice; });
const TIER_CELLS = (t: Tier) => CELLS.map((_, i) => i).filter((i) => CELLS[i].tier === t);
const BASIC = TIER_CELLS('basic'), LIVING = TIER_CELLS('living'), LUXURY = TIER_CELLS('luxury');

/** 만들 수 없는 상품의 몫은 같은 단계의 다른 칸이 나눠 갖는다 */
function amounts(cells: number[], locked: readonly GoodId[]): number[] {
  const open = cells.filter((i) => CELLS[i].goods.some((g) => !locked.includes(g)));
  const all = cells.reduce((a, i) => a + CELLS[i].amount, 0), left = open.reduce((a, i) => a + CELLS[i].amount, 0);
  return cells.map((i) => (open.includes(i) ? (CELLS[i].amount * all) / left : 0));
}

/** 선택지마다의 몫 ∝ 시장에 나오는 양 × 단위 비용^-10: 나온 것 중 거의 다 싼 쪽으로 간다. 아무것도 안 나오면 첫 상품을 찾는다 */
function shares(ci: number, ask: number[], offered: number[], locked: readonly GoodId[]): number[] {
  const gi = GI[ci];
  if (gi.length === 1) return [1];
  const rel = gi.map((g, i) => (locked.includes(CELLS[ci].goods[i]) ? Infinity : ask[g] / FILL[g]));
  const out = gi.map((g, i) => (rel[i] === Infinity ? 0 : Math.max(0, offered[g]) * FILL[g]));
  if (!out.some((x) => x > 1e-6)) { const first = rel.findIndex((x) => x !== Infinity); return gi.map((_, i) => (i === first ? 1 : 0)); }
  const low = Math.min(...rel.filter((_, i) => out[i] > 1e-6));
  const wt = rel.map((x, i) => { const r = low / x, r2 = r * r, r4 = r2 * r2; return x === Infinity ? 0 : out[i] * r4 * r4 * r2; });
  const sum = wt.reduce((a, x) => a + x, 0);
  return wt.map((x) => x / sum);
}

/** 물가: 필수·생활 묶음을 사는 값 ÷ 그 묶음의 기본가 (칸마다 나온 것 중 싼 쪽) */
export function priceLevel(price: number[], offered: number[], locked: readonly GoodId[]): number {
  let v = 0, n = 0;
  for (const ids of [BASIC, LIVING]) {
    const amt = amounts(ids, locked);
    ids.forEach((ci, k) => {
      // 아무도 안 파는 물건은 물가에 넣지 않는다
      if (!(amt[k] > 0) || !GI[ci].some((g) => offered[g] > 1e-6)) return;
      const sh = shares(ci, price, offered, locked);
      GI[ci].forEach((g, i) => { v += (amt[k] * sh[i] * price[g]) / GOODS[GOOD_IDS[g]].basePrice; });
      n += amt[k];
    });
  }
  return n > 0 ? v / n : 1;
}

export interface HouseholdPlan {
  /** 살 수량 (GOOD_IDS 순서) */
  goods: number[];
  /** 칸마다 [상품 위치, 살 수량] (필수부터) */
  buys: { cell: number; gi: number; qty: number }[];
  /** 칸마다 필요한 금액과 현물로 채운 금액 (기본가) */
  need: number[];
  kind: number[];
}

/**
 * 하루 계획. money = 오늘 쓸 돈, ask = 부르는 값, inKind = 직접 기른 현물, invest(돈) = 실제로 투자한 돈
 */
export function planHousehold(size: number, money: number, ask: number[], offered: number[], inKind: number[], locked: readonly GoodId[], invest: (amount: number) => number): HouseholdPlan {
  const units = size * CONSUMPTION_PER_CAPITA;
  const plan: HouseholdPlan = { goods: GOOD_IDS.map(() => 0), buys: [], need: CELLS.map(() => 0), kind: CELLS.map(() => 0) };
  const left = inKind.slice();
  let cash = Math.max(0, money);
  const level = priceLevel(ask, offered, locked);
  /** 칸들을 같은 비율로 채운다. 쓴 돈을 cash 에서 뺀다 */
  const fill = (cells: number[], amt: number[]) => {
    const want: HouseholdPlan['buys'] = [];
    let cost = 0;
    cells.forEach((ci, k) => {
      const need = amt[k] * units;
      if (!(need > 0)) return;
      plan.need[ci] = need;
      let open = need;
      for (const g of GI[ci]) {
        const use = Math.min(open, left[g] * FILL[g]);
        if (use > 0) { left[g] = Math.max(0, left[g] - use / FILL[g]); open -= use; }
      }
      plan.kind[ci] = need - open;
      if (!(open > 0)) return;
      const sh = shares(ci, ask, offered, locked);
      GI[ci].forEach((g, i) => { 
        // 식량이 아니면 물가보다 k배 비쌀 때 1/k 만 산다
        const thrift = ci === BASIC[0] ? 1 : Math.min(1, (level * GOODS[GOOD_IDS[g]].basePrice) / ask[g]);
        const qty = (open * sh[i] * thrift) / FILL[g];
        if (qty > 0) { want.push({ cell: ci, gi: g, qty }); cost += qty * ask[g]; } });
    });
    const f = cost > cash ? cash / cost : 1;
    for (const b of want) { b.qty *= f; plan.goods[b.gi] += b.qty; plan.buys.push(b); }
    cash = f < 1 ? 0 : cash - cost;
  };
  const basic = amounts(BASIC, locked);
  fill([BASIC[0]], [basic[0]]);
  fill(BASIC.slice(1), basic.slice(1));
  fill(LIVING, amounts(LIVING, locked));
  if (cash > 1e-9) {
    cash -= invest(cash * INVEST_SHARE);
    const lux = amounts(LUXURY, locked);
    LUXURY.forEach((ci, k) => {
      const g = GI[ci][0], qty = (cash * lux[k]) / ask[g];
      if (!(qty > 0)) return;
      plan.goods[g] += qty; plan.buys.push({ cell: ci, gi: g, qty });
    });
  }
  return plan;
}

/** 하루 결과: got = 상품마다 실제로 산 비율. 한 상품을 여러 칸이 사면 필수가 먼저 받는다 */
export function fillHousehold(size: number, plan: HouseholdPlan, bought: number[]): HouseholdFill {
  const left = bought.slice(), got = plan.kind.slice();
  for (const b of plan.buys) { const q = Math.min(b.qty, left[b.gi]); left[b.gi] -= q; got[b.cell] += q * FILL[b.gi]; }
  const cells = CELLS.map((_, i) => (plan.need[i] > 0 ? Math.min(1, got[i] / plan.need[i]) : 0));
  const sum = (ids: number[], v: number[]) => ids.reduce((a, i) => a + v[i], 0);
  const living = sum(LIVING, plan.need);
  return {
    cells, food: cells[0], living: living > 0 ? Math.min(1, sum(LIVING, got) / living) : 0,
    sol: got.reduce((a, v) => a + v, 0) / (size * CONSUMPTION_PER_CAPITA * BASIC_VALUE),
  };
}

/** 소작농이 수확에서 직접 쓰는 양: 필수의 식·의·주만 (GOOD_IDS 순서) */
export function ownUse(size: number, out: number[]): number[] {
  const own = out.map(() => 0);
  for (const ci of BASIC) {
    let open = CELLS[ci].amount * size * CONSUMPTION_PER_CAPITA;
    for (const g of GI[ci]) { const use = Math.min(open, (out[g] - own[g]) * FILL[g]); if (use > 0) { own[g] += use / FILL[g]; open -= use; } }
  }
  return own;
}

// 다리 (다음 단계에서 지운다): 자격·문해력·정치가 아직 읽는 옛 부 단계. 옛 묶음 금액이 지금 소비 금액과 같은 단계다
let bundle: number[] | undefined;
export function oldWealthOf(sol: number): number {
  bundle ??= Array.from({ length: 99 }, (_, i) => Object.values(needsAt(i + 1)).reduce((a, v) => a + v, 0));
  const v = sol * BASIC_VALUE;
  for (let i = 1; i < bundle.length; i++) if (v < bundle[i]) return Math.max(1, i + (v - bundle[i - 1]) / (bundle[i] - bundle[i - 1]));
  return 99;
}

