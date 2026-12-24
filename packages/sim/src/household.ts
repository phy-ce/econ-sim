// 가계 (2026-12-23 사용자, DECISIONS 7-68, WorldConfig.households): 식·의·주·연료·여가 × 필수·생활·사치, 그 밑에 대체.
// 1. 하루에 현금의 1/SPEND_DAYS 을 쓴다. 필수(식량 먼저) → 생활 → 남은 돈. 한 단계 안에서는 기본가보다 싼 것부터 산다.
// 2. 한 칸에 물건이 둘이면 싼 쪽을 사고, 어제 못 산 만큼만 다른 쪽을 산다. 대체(섬유)는 늘 마지막이다.
// 3. 남은 돈의 절반은 투자를 시도한다. 투자하지 못한 돈과 나머지 절반은 사치에 고르게 쓴다.
// 4. 생활수준 = 어제 소비한 물건의 기본가 값 ÷ 필수 한 묶음의 값.
// 여기는 세계를 모르는 계산만 둔다. 주문·결제는 market.ts 가 한다.
import { CONSUMPTION_PER_CAPITA, GOODS, GOOD_IDS, NEEDS, needsAt } from './data';
import type { GoodId, HouseholdFill } from './types';

export type Tier = 'basic' | 'living' | 'luxury';
export type Category = 'food' | 'clothing' | 'housing' | 'fuel' | 'leisure';
export interface Cell { tier: Tier; category: Category; /** 소비 단위 1의 하루 금액 (기본가). 사치는 몫 */ amount: number; /** 이 중 싼 쪽을 산다 */ goods: GoodId[]; /** 못 구한 만큼 채우는 대체 */ backup?: GoodId }
const cell = (tier: Tier, category: Category, amount: number, ...goods: GoodId[]): Cell => ({ tier, category, amount, goods });
export const CELLS: Cell[] = [
  cell('basic', 'food', 1.5, 'grain', 'food'),
  { ...cell('basic', 'clothing', 0.15, 'cloth'), backup: 'fiber' },
  cell('basic', 'fuel', 0.1, 'timber', 'fuel'),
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
/** 연간 인구 증가율 = GROWTH_BASE + 생활 충족률 × GROWTH_LIVING − 식량 부족률 × GROWTH_HUNGER (2026-12-23 사용자: 최고 3%, 식량 0%면 −10%). 새 가계 규칙이 꺼진 세계도 쓴다 (2026-12-25 사용자, DECISIONS 7-82) */
export const GROWTH_BASE = 0.01, GROWTH_LIVING = 0.02, GROWTH_HUNGER = 0.11;
export const yearlyGrowth = (food: number, living: number) => GROWTH_BASE + GROWTH_LIVING * living - GROWTH_HUNGER * (1 - food);

const GI = CELLS.map((c) => c.goods.map((g) => GOOD_IDS.indexOf(g)));
/** 칸을 채울 수 있는 상품 전부 (대체 포함) */
const ANY = CELLS.map((c, i) => (c.backup ? [...GI[i], GOOD_IDS.indexOf(c.backup)] : GI[i]));
/** 상품 하나가 채우는 필요 (곡물만 기본가의 2배, 나머지는 기본가. data.ts NEEDS) */
const FILL = GOOD_IDS.map((g) => { for (const n of NEEDS) for (const o of n.options) if (o.good === g) return 1 / o.units; return GOODS[g].basePrice; });
const TIER_CELLS = (t: Tier) => CELLS.map((_, i) => i).filter((i) => CELLS[i].tier === t);
const BASIC = TIER_CELLS('basic'), LIVING = TIER_CELLS('living'), LUXURY = TIER_CELLS('luxury');

/** 잠긴 상품 목록 하나에서 정해지는 것: 단계마다 칸의 금액, 칸마다 살 수 있는 상품 (대체는 끝에) */
interface Menu { basic: number[]; living: number[]; luxury: number[]; goods: number[][]; /** 대체를 뺀 상품 수 */ main: number[] }
const menus = new WeakMap<readonly GoodId[], Menu>();
function menuOf(locked: readonly GoodId[]): Menu {
  let m = menus.get(locked);
  if (!m) {
    const open = (g: number) => !locked.includes(GOOD_IDS[g]);
    m = { basic: amounts(BASIC, locked), living: amounts(LIVING, locked), luxury: amounts(LUXURY, locked), goods: ANY.map((l) => l.filter(open)), main: GI.map((l) => l.filter(open).length) };
    menus.set(locked, m);
  }
  return m;
}

/** 만들 수 없는 상품의 몫은 같은 단계의 다른 칸이 나눠 갖는다 */
function amounts(cells: number[], locked: readonly GoodId[]): number[] {
  const open = cells.filter((i) => CELLS[i].goods.some((g) => !locked.includes(g)));
  const all = cells.reduce((a, i) => a + CELLS[i].amount, 0), left = open.reduce((a, i) => a + CELLS[i].amount, 0);
  return cells.map((i) => (open.includes(i) ? (CELLS[i].amount * all) / left : 0));
}

/** 가격 범위 (기본가의 배수, 2026-12-23 사용자) */
export const PRICE_RANGE = [0.2, 10] as const;

/** 주문량은 소수 둘째 자리에서 자른다 */
export const cutQty = (q: number) => Math.floor(q * 100 + 1e-9) / 100;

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
 * 하루 계획. money = 오늘 쓸 돈, ask = 부르는 값, missed = 어제 주문에서 못 산 비율 (주문하지 않은 상품은 없음),
 * inKind = 직접 기른 현물, invest(돈) = 실제로 투자한 돈
 */
export function planHousehold(size: number, money: number, ask: number[], missed: Partial<Record<GoodId, number>>, inKind: number[], locked: readonly GoodId[], invest: (amount: number) => number): HouseholdPlan {
  const units = size * CONSUMPTION_PER_CAPITA, n = ask.length, menu = menuOf(locked);
  const plan: HouseholdPlan = { goods: new Array<number>(n).fill(0), buys: [], need: new Array<number>(CELLS.length).fill(0), kind: new Array<number>(CELLS.length).fill(0) };
  const left = inKind.slice();
  let cash = Math.max(0, money);
  for (let g = 0; g < n; g++) UNIT[g] = ask[g] / FILL[g];
  const buy = (ci: number, g: number, want: number) => {
    const qty = Math.min(want, cash / ask[g]);
    if (!(qty > 0)) return;
    cash = Math.max(0, cash - qty * ask[g]);
    plan.goods[g] += qty; plan.buys.push({ cell: ci, gi: g, qty });
  };
  const fill = (cells: number[], amt: number[]) => {
    // 칸마다 살 물건을 싼 순서로 (대체는 끝에). 칸은 식량이 늘 먼저, 나머지는 기본가보다 싼 것부터
    let rows = 0;
    for (let k = 0; k < cells.length; k++) {
      const ci = cells[k], need = amt[k] * units, goods = menu.goods[ci], from = FROM[ci];
      if (!(need > 0) || !goods.length) continue;
      plan.need[ci] = need;
      from.length = goods.length;
      for (let i = 0; i < goods.length; i++) {
        const g = goods[i];
        let at = i;
        if (i < menu.main[ci]) for (; at > 0 && UNIT[from[at - 1]] > UNIT[g]; at--) from[at] = from[at - 1];
        from[at] = g;
      }
      let at = rows++;
      if (ci === BASIC[0]) for (; at > 0; at--) ROWS[at] = ROWS[at - 1];
      else for (; at > 0 && ROWS[at - 1] !== BASIC[0] && UNIT[FROM[ROWS[at - 1]][0]] > UNIT[from[0]]; at--) ROWS[at] = ROWS[at - 1];
      ROWS[at] = ci;
    }
    for (let k = 0; k < rows; k++) {
      const ci = ROWS[k], from = FROM[ci], need = plan.need[ci];
      let open = need;
      for (const g of from) {
        const use = Math.min(open, left[g] * FILL[g]);
        if (use > 0) { left[g] = Math.max(0, left[g] - use / FILL[g]); open -= use; }
      }
      plan.kind[ci] = need - open;
      for (const g of from) {
        if (!(open > 1e-9)) break;
        buy(ci, g, open / FILL[g]);
        // 어제 못 산 비율만큼 다음 물건을 함께 주문한다
        open *= missed[GOOD_IDS[g]] ?? 1;
      }
    }
  };
  fill(BASIC, menu.basic);
  fill(LIVING, menu.living);
  if (cash > 1e-9) {
    cash -= invest(cash * INVEST_SHARE);
    const rest = cash;
    for (let k = 0; k < LUXURY.length; k++) { const ci = LUXURY[k], g = GI[ci][0]; buy(ci, g, (rest * menu.luxury[k]) / ask[g]); }
  }
  return plan;
}
/** planHousehold 가 도는 동안만 쓰는 자리: 상품의 필요 1당 값, 칸마다 살 순서, 칸 순서 */
const UNIT = new Float64Array(GOOD_IDS.length);
const FROM: number[][] = CELLS.map(() => []);
const ROWS: number[] = CELLS.map(() => 0);

/** 하루 결과: got = 상품마다 실제로 산 비율. 한 상품을 여러 칸이 사면 필수가 먼저 받는다 */
export function fillHousehold(size: number, plan: HouseholdPlan, bought: number[]): HouseholdFill {
  const left = bought.slice(), got = plan.kind.slice();
  for (const b of plan.buys) { const q = Math.min(b.qty, left[b.gi]); left[b.gi] -= q; got[b.cell] += q * FILL[b.gi]; }
  const cells = new Array<number>(CELLS.length);
  let sol = 0, met = 0, living = 0;
  for (let i = 0; i < cells.length; i++) { cells[i] = plan.need[i] > 0 ? Math.min(1, got[i] / plan.need[i]) : 0; sol += got[i]; }
  for (const i of LIVING) { met += got[i]; living += plan.need[i]; }
  return { cells, food: cells[0], living: living > 0 ? Math.min(1, met / living) : 0, sol: sol / (size * CONSUMPTION_PER_CAPITA * BASIC_VALUE) };
}

/**
 * 생활 충족률 0..1 = 생활 칸이 받은 기본가 값 ÷ 생활 칸에 필요한 값. 새 가계 규칙이 꺼진 세계에서 그날 쓴 물건(used, GOOD_IDS 순서 = 산 것 + 현물)을 CELLS 에 대어 잰다.
 * 한 상품은 필수 칸이 먼저 받고 남은 것이 생활 칸을 채운다. 한 칸 안에서는 CELLS 에 적힌 순서로 받고 대체는 끝이다.
 * 잠긴 상품(locked)만 있는 칸의 몫은 같은 단계의 다른 칸이 나눠 갖는다 (amounts, 켜진 세계와 같다). 재기만 하고 아무것도 바꾸지 않는다
 */
export function livingOf(size: number, used: readonly number[], locked: readonly GoodId[]): number {
  const units = size * CONSUMPTION_PER_CAPITA, menu = menuOf(locked), left = used.slice();
  const fill = (cells: number[], amt: number[]) => {
    let need = 0, got = 0;
    for (let k = 0; k < cells.length; k++) {
      let open = amt[k] * units;
      need += open;
      for (const g of menu.goods[cells[k]]) {
        const use = Math.min(open, left[g] * FILL[g]);
        if (use > 0) { left[g] = Math.max(0, left[g] - use / FILL[g]); open -= use; got += use; }
      }
    }
    return need > 0 ? Math.min(1, got / need) : 0;
  };
  fill(BASIC, menu.basic);
  return fill(LIVING, menu.living);
}

/** 생활 충족률 0..1: 필수와 생활 칸을 기본가 값으로 합쳐 채운 비율 (이주) */
export function comfortOf(life: HouseholdFill): number {
  let got = 0;
  for (const ids of [BASIC, LIVING]) for (const i of ids) got += life.cells[i] * CELLS[i].amount;
  return got / (BASIC_VALUE + LIVING_VALUE);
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

// 다리 (다음 단계에서 지운다): 신분 자격·정치가 아직 읽는 옛 부 단계. 옛 묶음 금액이 지금 소비 금액과 같은 단계다
let bundle: number[] | undefined;
export function oldWealthOf(sol: number): number {
  bundle ??= Array.from({ length: 99 }, (_, i) => Object.values(needsAt(i + 1)).reduce((a, v) => a + v, 0));
  const v = sol * BASIC_VALUE;
  for (let i = 1; i < bundle.length; i++) if (v < bundle[i]) return Math.max(1, i + (v - bundle[i - 1]) / (bundle[i] - bundle[i - 1]));
  return 99;
}

