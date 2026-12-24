import { ABS_LIMITS, CONSUMPTION_PER_CAPITA, GOOD_IDS, GOODS, NEEDS, TICKS_PER_WEEK, TRADING_POST, TUNE, getMethod, lockedGoodsFor, methodGoods, needsAt, rawMax } from './data';
import { CARTAGE_RATE, GOODS_PER_FREIGHT, priceFormula, regionById } from './economy';
import { borrow } from './money';
import { builderOf } from './construction';
import { isNoble, sellManorUnits, payRent, paySalvage } from './owners';
import { kingdomById, kingdomOf } from './kingdoms';
import { INVEST_CLASSES } from './policy';
import { officeLoad } from './production';
import { clamp } from './rng';
import { BASIC_VALUE, SPEND_DAYS, fillHousehold, livingOf, oldWealthOf, cutQty, PRICE_RANGE, planHousehold } from './household';
import type { HouseholdPlan } from './household';
import { bidFactor, clearAuction } from './allocation';
import type { Bid } from './allocation';
import { DEFAULT_PRICE_BAND, POP_CLASSES, WEALTH_MAX, WEALTH_MIN, wealthOf } from './types';
import type { Building, Company, GoodBag, GoodId, MarketGood, MethodDef, Pop, Region, SalvageLot, Shipment, World } from './types';
import { charge, unknownGood, transportOrder, CARGO_DECAY, CARGO_MIN, shipmentSums, addTraderOrders, settlePosts } from './trade';
import { investSurplus, buyFinanceUnits, buyNobleUnits } from './invest';
import { paySubsistence } from './harvest';
import { GOOD_INDEX, NG, capsOf, splitWeights, splitShares, useKind, updateWealth } from './needs';

// 시장 (지역마다 하나): 그날 나온 구매 주문과 판매 제안을 한 가격으로 체결한다.
// 건물 산출은 그날 못 팔면 사라진다 (재고 없음). 무역소 화물만 남겨 두었다가 다음 날 다시 내놓는다 (하루 2% 상함).
// 지역 밖으로 나가는 화물은 운송비를, 국경을 넘으면 관세를 더 낸다.

/** 돈을 내는 쪽. posts: 한 지역의 무역소들이 금고 비율(shares, 합 1)대로 나눠 낸다 */
export type Payer = { kind: 'company'; c: Company } | { kind: 'posts'; posts: Building[]; shares: number[] };

export interface Order {
  freight?: 'transport' | 'sea_transport';
  bid?: Bid;
  src: string;
  regionId: number;
  good: GoodId;
  qty: number;
  payer: Payer;
  fill?: (q: number, cost: number) => void;
  /** 부르는 값 (입찰 시장에서만. 없으면 어제 시장 가격) */
  price?: number;
  /** 못 산 비율을 적어 둔다 (다음 주문가에 쓴다) */
  note?: (missed: number) => void;
  /** 못 산 수량 (운송: 모자란 만큼 짐꾼 운임) */
  miss?: (q: number) => void;
}

type Lot =
  | { kind: 'bld'; b: Building; q: number }
  | { kind: 'sub'; pop: Pop; q: number }
  /** 지대: 수확에서 떼어 바로 파는 몫. 대금은 그 지역 저택으로 */
  | { kind: 'rent'; regionId: number; q: number }
  /** 한 시장의 무역소 화물 전부 (화물 순서대로의 수량과 화물을 산 무역소 id). 시장 안에서 화물 제안은 건물 제안 뒤·철거 자재 앞에 이어 붙으므로 한 묶음이어도 순서가 같다 */
  | { kind: 'traders'; qs: number[]; posts: (number | undefined)[] }
  | { kind: 'salvage'; lot: SalvageLot; q: number };

export interface PopPlan {
  /** 새 가계 규칙의 계획 (household.ts) */
  life?: HouseholdPlan;
  bids?: Bid[];
  surplusBid?: Bid;
  pop: Pop;
  basketCost: number;
  inKindValue: number;
  /** 상품마다 부르는 값 (GOOD_IDS 순서) */
  ask: number[];
  /** 살 수량 (GOOD_IDS 순서) */
  goods: number[];
  foodNeed: number;
  foodInKind: number;
  foodBuy: { good: GoodId; gi: number; qty: number; units: number }[];
  /** ⑦ 필요 밖으로 더 사는 곡물 수량과 그 기준(식량 필요를 곡물로 채울 양, TUNE.grainSurplusCap). 끔이면 0 */
  extraGrain: number;
  grainBase: number;
}

/** 하루 장부: 주문, 판매 제안, 가계 구매 계획 */
export interface Book {
  oceanArrivals?: Shipment[];
  orders: Order[];
  /** 시장(mkey)별 판매 제안 */
  lots: Map<number, Lot[]>;
  plans: PopPlan[];
  /** 오늘 산 무역소 화물: 도착 시장(mkey)·산 무역소마다 하나로 합친다 (열쇠 = mkey × 1e9 + 무역소 id) */
  fresh: Map<number, Shipment>;
  /** ⑦ 시장(mkey)별 필요 밖으로 더 사는 곡물 (TUNE.grainSurplusCap). 필요 주문이 다 찬 뒤 남는 물건만 받는다 (clearMarkets). 끔이면 비어 있다 */
  extra?: Map<number, number>;
}
/** ⑦ 곡물 칸과 식량 필요 1단위를 곡물로 채우는 수량 (NEEDS 식량의 곡물 선택지 units) */
const GRAIN_I = GOOD_INDEX.grain;
const GRAIN_UNITS = NEEDS.find((n) => n.id === 'nourishment')!.options.find((o) => o.good === 'grain')!.units;
/** 시장 (지역, 상품) 의 숫자 키 */
export const mkey = (regionId: number, g: GoodId) => regionId * GOOD_IDS.length + GOOD_INDEX[g];

export function newBook(): Book {
  return { orders: [], lots: new Map(), plans: [], fresh: new Map() };
}

export function addLot(book: Book, regionId: number, g: GoodId, lot: Exclude<Lot, { kind: 'traders' }>) {
  if (!(lot.q > 1e-9)) return;
  const k = mkey(regionId, g);
  const list = book.lots.get(k);
  if (list) list.push(lot); else book.lots.set(k, [lot]);
}

export function addBy(by: Record<string, number> | undefined, key: string, q: number) {
  if (!by || !(q > 0)) return;
  by[key] = (by[key] ?? 0) + q;
}
const NEED_COUNT = NEEDS.length;
const NEED_IDS = NEEDS.map((n) => n.id);
const FOOD_NEED = NEEDS.findIndex((n) => n.id === 'nourishment');
/** 필요마다 상한(max)이 있는 선택지 */
const NEED_CAPPED = NEEDS.map((n) => n.options.filter((o) => o.max != null));

/** 비중 한 칸: 상품 위치, 필요 단위, 비중, 그 단계의 가격 */
interface Pick { gi: number; good: GoodId; units: number; share: number; price: number }
interface NeedCache { prices: number[]; weights: number[] | null; one: Pick[] | null; byKey: Map<number | string, Pick[]> }
export interface RegionDay { flat?: number[]; band?: number; /** 새 가계 규칙: 가격 범위 PRICE_RANGE */ free?: boolean; r: Region; price: number[]; mg: MarketGood[]; needs: NeedCache[]; locked: GoodId[] }
const regionDayCache = new WeakMap<Region, RegionDay>();

/** 지역별 표를 지금 가격에 맞춰 지역 id 위치에 담아 돌려준다 (regionById 처럼 같은 id 는 앞의 지역) */
function regionDays(w: World): RegionDay[] {
  const out: RegionDay[] = [];
  for (const r of w.regions) {
    let d = regionDayCache.get(r);
    if (!d) {
      d = { r, price: new Array(NG).fill(0), mg: [], needs: NEEDS.map((n) => ({ prices: n.options.map(() => NaN), weights: null, one: null, byKey: new Map() })), locked: r.lockedGoods };
      regionDayCache.set(r, d);
    }
    for (let i = 0; i < NG; i++) { const mg = r.market[GOOD_IDS[i]]; d.mg[i] = mg; d.price[i] = mg.price; }
    // 잠금이 바뀌면 비중을 다시 센다 (무게는 가격으로만 정해져 그대로 둔다)
    const k = kingdomById(w, r.kingdomId);
    d.band = k.allocationLaw ? k.priceBand ?? DEFAULT_PRICE_BAND : undefined;
    d.free = d.band !== undefined && !!w.config.households;
    d.flat = undefined;
    if (d.locked !== r.lockedGoods) { d.locked = r.lockedGoods; for (const nc of d.needs) { nc.one = null; nc.byKey.clear(); } }
    for (let ni = 0; ni < NEED_COUNT; ni++) {
      const nc = d.needs[ni], opts = NEEDS[ni].options;
      let same = true;
      for (let i = 0; i < opts.length; i++) {
        const p = d.price[GOOD_INDEX[opts[i].good]];
        if (nc.prices[i] !== p) { same = false; nc.prices[i] = p; }
      }
      if (!same) { nc.weights = null; nc.one = null; nc.byKey.clear(); }
    }
    if (out[r.id] === undefined) out[r.id] = d;
  }
  return out;
}

export function dayOf(days: RegionDay[], w: World, id: number): RegionDay {
  const d = days[id];
  if (d) return d;
  regionById(w, id); // 없는 지역: regionById 와 같은 오류
  throw new Error(`unknown region ${id}`);
}

/** 부르는 값: 어제 시장 가격에서 못 산 비율만큼 올리고, 다 샀으면 시장에 남은 비율만큼 내린다 (폭은 가격 변동폭법). cap = 이보다 비싸면 손해인 값 */
export function askPrice(d: RegionDay, gi: number, missed = 0, cap = Infinity): number {
  const ref = d.price[gi], base = GOODS[GOOD_IDS[gi]].basePrice, band = d.band ?? 0;
  const p = Math.min(ref * bidFactor(missed, d.mg[gi].unsold ?? 0, band), Math.max(cap, ref * (1 - band / 100)));
  const [min, max] = d.free ? PRICE_RANGE : [PRICE_MIN, PRICE_MAX];
  return clamp(p, base * min, base * max);
}

/** 어제 다 산 사람이 부르는 값 (같은 지역·같은 시장 단계에서는 누구나 같다) */
function askFlat(d: RegionDay): number[] {
  return (d.flat ??= d.price.map((_, i) => askPrice(d, i)));
}

/** 못 산 비율을 적는다 (0 이면 지운다) */
export function noteMiss(bag: Record<string, number>, key: string, missed: number) {
  if (missed > 1e-3) bag[key] = missed; else delete bag[key];
}

/** needSplit(r, 필요, wealth) 와 같은 비중 (가격·상한이 같으면 같은 결과) */
function pickOf(d: RegionDay, ni: number, wealth: number): Pick[] {
  const nc = d.needs[ni];
  const capped = NEED_CAPPED[ni];
  if (capped.length === 0) return (nc.one ??= makePicks(nc, ni, wealth, d.locked));
  const key = capped.length === 1 ? rawMax(capped[0].max, wealth) : capped.map((o) => rawMax(o.max, wealth)).join(',');
  let s = nc.byKey.get(key);
  if (!s) nc.byKey.set(key, (s = makePicks(nc, ni, wealth, d.locked)));
  return s;
}

function makePicks(nc: NeedCache, ni: number, wealth: number, locked: readonly GoodId[]): Pick[] {
  const need = NEEDS[ni];
  // computeSplit(need, 가격, 상한) 과 같은 계산. 무게는 가격으로만 정해지므로 상한 키끼리 같이 쓴다
  const share = splitShares((nc.weights ??= splitWeights(need, nc.prices)), capsOf(need, wealth, locked));
  return need.options.map((o, i) => ({ gi: GOOD_INDEX[o.good], good: o.good, units: o.units, share: share[i], price: nc.prices[i] }));
}

/** basketCostAt 과 같은 값 (하루 표로) */
export function basketCostDay(d: RegionDay, size: number, wealth: number): number {
  const units = size * CONSUMPTION_PER_CAPITA;
  const need = needsAt(wealth, d.locked);
  let v = 0;
  for (let ni = 0; ni < NEED_COUNT; ni++) {
    const per = need[NEED_IDS[ni]];
    if (!per) continue;
    for (const o of pickOf(d, ni, wealth)) v += per * units * o.units * o.share * o.price;
  }
  return v;
}

/** 출처 이름 (매번 새 문자열을 만들지 않게) */
const POP_SRC = Object.fromEntries(POP_CLASSES.map((s) => [s, `pop:${s}`])) as Record<string, string>;
const BLD_SRC = new Map<string, string>();
const bldSrc = (typeId: string) => {
  let s = BLD_SRC.get(typeId);
  if (s === undefined) BLD_SRC.set(typeId, (s = `bld:${typeId}`));
  return s;
};

export function resetMarkets(w: World) {
  for (const r of w.regions) {
    for (const g of GOOD_IDS) {
      const mg = r.market[g];
      mg.demand = 0; mg.supply = 0; mg.sold = 0; mg.shippedIn = 0; mg.shippedOut = 0;
      if (mg.auction) mg.auction = null; // 지우면(delete) 그 객체가 느려진다
      mg.demandBy = {}; mg.supplyBy = {};
    }
    for (const s of POP_CLASSES) if (r.households[s]) r.households[s].consumed = {};
  }
  for (const p of w.pops) { p.lastIncome = 0; p.incomeBreakdown = {}; p.lastSpend = 0; p.inKind = {}; }
}

// ---------------------------------------------------------------- 주문

/** 가계가 하루에 저축에서 꺼내 쓸 수 있는 비율 */
export const SAVINGS_DRAW = 0.02;

/** 식량 상품별 원래 계획량 (pop 하나를 처리하는 동안만 쓰고 0으로 되돌린다) */
const FOOD_Q = new Float64Array(NG);

// Stable weekly slots survive saves. A new group receives an initial plan immediately.
export function planDay(w: World, id: number) {
  return w.tick - ((w.tick + id) % TICKS_PER_WEEK);
}

function loadOf(w: World, builder: Company, seen: Map<number, number>): number {
  let v = seen.get(builder.id);
  if (v === undefined) seen.set(builder.id, (v = officeLoad(w, builder)));
  return v;
}

export function collectOrders(w: World, book: Book) {
  const weekly = !!w.config.atlasTiers && w.tick >= 0;
  const days = regionDays(w);
  companyOrders(w, book, days, weekly);
  // 같은 지역·같은 부(0.1 단위)의 pop 은 그 필요를 처음 계산한 비중을 같이 쓴다 (지역 id 위치)
  const memos: PickMemo[] = [];
  for (const p of w.pops) {
    if (p.size < ABS_LIMITS.popMin) continue;
    const d = dayOf(days, w, p.regionId);
    if (d.free) householdOrder(w, book, p, d);
    else basketOrder(w, book, p, d, weekly, (memos[d.r.id] ??= new Map()));
  }
  addTraderOrders(w, book, days);
}

/** 기업의 투입재 주문 (2일분 보유 목표). 모자라면 왕실은 국채로 빌리고, 그래도 모자라면(민간은 바로) 현금만큼 줄인다 */
function companyOrders(w: World, book: Book, days: RegionDay[], weekly: boolean) {
  /** 공사 명단의 주인(왕실 회사 id) → 그 왕국 사무소의 오늘 가동 비율 */
  const loads = new Map<number, number>();
  for (const c of w.companies) {
    const operating: Order[] = [];
    let load: number | undefined;
    for (const b of w.buildings) {
      if (b.companyId !== c.id || !b.active) continue;
      // 건축사무소는 오늘 가동 비율(production.ts officeLoad)만큼만 채운다 (맡은 공사가 없으면 사지 않는다. 있는 재고는 그대로 둔다)
      const run = getMethod(b.typeId, b.methodId).construction ? (b.idle ? 0 : (load ??= loadOf(w, builderOf(w, c), loads))) : 1;
      if (run > 0) inputOrders(w, operating, c, b, dayOf(days, w, b.regionId), run, weekly);
    }
    let cost = 0;
    for (const o of operating) cost = cost + o.qty * (o.price ?? dayOf(days, w, o.regionId).price[GOOD_INDEX[o.good]]);
    if (c.cash < cost) borrow(w, c, cost - c.cash);
    const scale = cost > 0 ? clamp(c.cash / cost, 0, 1) : 1;
    for (const o of operating) {
      o.qty *= scale;
      if (o.qty > 1e-9) book.orders.push(o);
    }
  }
}

/** 건물 하나의 투입재 주문을 out 에 넣는다 (run = 가동 비율) */
function inputOrders(w: World, out: Order[], c: Company, b: Building, rd: RegionDay, run: number, weekly: boolean) {
  const method = getMethod(b.typeId, b.methodId);
  const st = Math.max(b.last.staffing, b.crew ?? 0);
  const day = planDay(w, b.id);
  if (weekly && (b.procurement?.day !== day || b.procurement.method !== b.methodId)) {
    const daily: GoodBag = {};
    for (const g of GOOD_IDS) {
      const use = (method.inputs[g] ?? 0) * b.level * b.utilization * st * run;
      // Spread the correction toward one day's closing stock over the week.
      if (use > 0) daily[g] = Math.max(0, use + (use - (b.stock[g] ?? 0)) / TICKS_PER_WEEK);
    }
    b.procurement = {day, method: b.methodId, daily};
  }
  const worth = rd.band === undefined ? Infinity : inputWorth(method, rd);
  for (const g of methodGoods(method).in) {
    const per = method.inputs[g];
    if (!per) continue;
    const room = Math.max(0, per * b.level * b.utilization * st * 2 * run - (b.stock[g] ?? 0));
    const want = weekly ? Math.min(room, b.procurement!.daily[g] ?? 0) : room;
    if (want <= 1e-9) continue;
    out.push({
      src: bldSrc(b.typeId), regionId: b.regionId, good: g, qty: want, payer: { kind: 'company', c },
      fill: (q, cost) => { b.stock[g] = (b.stock[g] ?? 0) + q; b.last.inputCost += cost; },
      ...(rd.band === undefined ? {} : {
        price: askPrice(rd, GOOD_INDEX[g], b.missed?.[g], rd.price[GOOD_INDEX[g]] * worth),
        note: (m: number) => noteMiss(b.missed ??= {}, g, m),
      }),
    });
  }
}

/** 산출값 ÷ 원료값: 이 배율을 넘겨 부르면 만들수록 손해다 (임금은 이미 나간 돈이라 빼지 않는다) */
function inputWorth(method: MethodDef, rd: RegionDay): number {
  let out = 0, inp = 0;
  const io = methodGoods(method);
  for (const g of io.out) out += method.outputs[g]! * rd.price[GOOD_INDEX[g]];
  for (const g of io.in) inp += method.inputs[g]! * rd.price[GOOD_INDEX[g]];
  return out > 0 && inp > 0 ? out / inp : Infinity;
}

/** 한 지역의 비중 기억: 부 키 → 필요별 비중 */
type PickMemo = Map<number, (Pick[] | undefined)[]>;
function memoOf(memos: PickMemo, wealth: number): (Pick[] | undefined)[] {
  const key = Math.round(wealth * 10);
  let memo = memos.get(key);
  if (!memo) memos.set(key, (memo = new Array(NEED_COUNT)));
  return memo;
}

/** 이번 주 소비 계획: 부 단계, 하루 지출 한도, 상품 비중을 그 주 첫날 정한다 */
function weekPlan(p: Pop, d: RegionDay, day: number, memos: PickMemo): NonNullable<Pop['consumptionPlan']> {
  if (p.consumptionPlan?.day === day) return p.consumptionPlan;
  const wealth = wealthOf(p), memo = memoOf(memos, wealth);
  const allowance = (p.incomeEma + p.savings * SAVINGS_DRAW) / p.size;
  return (p.consumptionPlan = {
    day, wealth, allowance, previousAllowance: p.consumptionPlan?.allowance ?? allowance,
    extraLimit: TUNE.grainSurplusCap,
    choices: NEEDS.map((_, ni) => (memo[ni] ??= pickOf(d, ni, wealth))
      .filter(o => o.share > 0).map(({gi,good,units,share}) => ({gi,good,units,share}))),
  });
}

/** 가계의 하루 주문 (새 가계 규칙이 꺼진 시장): 부 단계에 맞는 묶음. 현물을 먼저 쓰고, 예산이 모자라면 줄인다 */
function basketOrder(w: World, book: Book, p: Pop, d: RegionDay, weekly: boolean, memos: PickMemo) {
  const week = weekly ? weekPlan(p, d, planDay(w, p.id), memos) : undefined;
  const L = week?.wealth ?? wealthOf(p);
  const memo = memoOf(memos, L);
  const need = needsAt(L, d.locked);
  const units0 = p.size * CONSUMPTION_PER_CAPITA;
  const goods: number[] = new Array(NG).fill(0);
  // 현물이 없으면 (소작농 말고는 늘) 현물 쓰기를 건너뛴다: 다 0 이면 useKind 는 필요를 그대로 돌려준다
  let inKind: number[] | null = null;
  for (const _g in p.inKind) { inKind = GOOD_IDS.map((g) => p.inKind[g] ?? 0); break; }
  // 부르는 값이 오르면 같은 예산으로 사는 양이 준다
  const ask = d.band === undefined ? d.price : d.price.map((_, i) => askPrice(d, i, p.missed?.[GOOD_IDS[i]]));
  let cashCost = 0, payCost = 0, foodNeed = 0, foodInKind = 0;
  const foodBuy: PopPlan['foodBuy'] = [];
  for (let ni = 0; ni < NEED_COUNT; ni++) {
    const per = need[NEED_IDS[ni]];
    if (!per) continue;
    // 현물을 먼저 쓰고 (useKind), 남은 필요를 산다
    const total = per * units0;
    const units = inKind ? useKind(NEEDS[ni], total, L, inKind) : total;
    const isFood = ni === FOOD_NEED;
    if (isFood) { foodNeed = total; foodInKind = total - units; }
    for (const opt of week?.choices[ni] ?? (memo[ni] ??= pickOf(d, ni, L))) {
      const qty = units * opt.units * opt.share;
      if (qty <= 0) continue;
      cashCost += qty * d.price[opt.gi];
      payCost += qty * ask[opt.gi];
      if (isFood) foodBuy.push({ good: opt.good, gi: opt.gi, qty, units: opt.units });
      goods[opt.gi] += qty;
    }
  }
  // 쓴 현물의 시장가 (소작농은 수확에서 그날 쓸 만큼만 현물로 남기므로 남는 현물은 없다)
  let inKindValue = 0;
  if (inKind) for (let i = 0; i < NG; i++) {
    const had = p.inKind[GOOD_IDS[i]] ?? 0;
    if (had > 0) inKindValue += (had - inKind[i]) * d.price[i];
  }
  // A population group represents many households. One seventh adopts the
  // new spending limit each day. The two endpoints are fixed for the week.
  const dailyLimit = week
    ? p.size * (week.previousAllowance + (week.allowance - week.previousAllowance) * (w.tick - week.day + 1) / TICKS_PER_WEEK)
    : p.incomeEma + p.savings * SAVINGS_DRAW;
  const budget = Math.max(0, Math.min(p.savings, dailyLimit));
  const boughtAll = fitBudget(goods, foodBuy, ask, payCost, budget);
  const plan: PopPlan = { pop: p, basketCost: cashCost + inKindValue, inKindValue, ask, goods, foodNeed, foodInKind, foodBuy, extraGrain: 0, grainBase: 0 };
  // Weekly limit order: use only the discount available at today's price.
  if (TUNE.grainSurplusCap > 0 && boughtAll) addExtraGrain(book, plan, d.price[GRAIN_I], week?.extraLimit ?? TUNE.grainSurplusCap, budget - payCost);
  book.plans.push(plan);
  addDemand(p, d, goods);
}

/** 돈이 모자라면 식량부터 산다: 식량 몫을 먼저 채우고 남는 돈으로 나머지를 같은 비율로 산다. 다 살 수 있으면 true */
function fitBudget(goods: number[], foodBuy: PopPlan['foodBuy'], ask: number[], payCost: number, budget: number): boolean {
  let foodCost = 0;
  for (const f of foodBuy) foodCost = foodCost + f.qty * ask[f.gi];
  const foodFrac = foodCost > 0 ? Math.min(1, budget / foodCost) : 1;
  const restCost = payCost - foodCost;
  const restFrac = restCost > 1e-9 ? clamp((budget - foodCost) / restCost, 0, 1) : 1;
  for (const f of foodBuy) { FOOD_Q[f.gi] = FOOD_Q[f.gi] + f.qty; f.qty *= foodFrac; }
  for (let i = 0; i < NG; i++) {
    const all = goods[i];
    if (all <= 0) continue;
    const fq = Math.min(all, FOOD_Q[i]);
    goods[i] = fq * foodFrac + (all - fq) * restFrac;
  }
  for (const f of foodBuy) FOOD_Q[f.gi] = 0;
  return restFrac >= 1 && foodFrac >= 1;
}

/** ⑦ 남는 식량 (TUNE.grainSurplusCap > 0): 곡물이 기본가보다 싸면 묶음을 다 사고 남는 돈(left)으로 곡물을 더 산다 (필요량은 그대로) */
function addExtraGrain(book: Book, plan: PopPlan, price: number, limit: number, left: number) {
  const s = price > 0 ? Math.min(limit, GOODS.grain.basePrice / price - 1) : 0;
  if (!(s > 0)) return;
  plan.grainBase = plan.foodNeed * GRAIN_UNITS;
  const extra = plan.extraGrain = Math.max(0, Math.min(plan.grainBase * s, left / plan.ask[GRAIN_I]));
  plan.goods[GRAIN_I] += extra;
  if (!(extra > 0)) return;
  const k = plan.pop.regionId * NG + GRAIN_I;
  (book.extra ??= new Map()).set(k, (book.extra.get(k) ?? 0) + extra);
}

/** 가계가 살 수량을 시장 수요에 더한다. 수요에 넣지 않는 아주 작은 양은 계획에서도 지운다 (남기면 결제 때 아무도 팔지 않은 값을 내서 돈이 사라진다) */
function addDemand(p: Pop, d: RegionDay, goods: number[]) {
  const src = POP_SRC[p.prof] ?? `pop:${p.prof}`;
  for (let i = 0; i < NG; i++) {
    const q = goods[i];
    if (q <= 1e-9) { goods[i] = 0; continue; }
    const mg = d.mg[i];
    mg.demand += q;
    addBy(mg.demandBy, src, q);
  }
}

/** 새 가계 규칙의 하루 주문 (household.ts) */
function householdOrder(w: World, book: Book, p: Pop, d: RegionDay) {
  const flat = askFlat(d), miss = p.missed, ask = new Array<number>(NG), inKind = new Array<number>(NG);
  for (let i = 0; i < NG; i++) {
    const g = GOOD_IDS[i], m = miss?.[g];
    ask[i] = m ? askPrice(d, i, m) : flat[i];
    inKind[i] = p.inKind[g] ?? 0;
  }
  // 필수를 살 현금이 없으면 가진 지분부터 판다
  const base = p.size * CONSUMPTION_PER_CAPITA;
  if (p.fund) sellManorUnits(w, p, base * BASIC_VALUE * SPEND_DAYS - p.savings, true);
  const life = planHousehold(p.size, p.savings / SPEND_DAYS, ask, p.missed ?? {}, inKind, d.locked, (amt) => investCash(w, p, amt));
  const goods = life.goods;
  let inKindValue = 0;
  for (let i = 0; i < NG; i++) inKindValue += inKind[i] * d.price[i];
  book.plans.push({ pop: p, life, basketCost: 0, inKindValue, ask, goods, foodNeed: 0, foodInKind: 0, foodBuy: [], extraGrain: 0, grainBase: 0 });
  for (let i = 0; i < NG; i++) goods[i] = cutQty(goods[i]);
  addDemand(p, d, goods);
}

/** 투자 시도: 투자법과 살 지분이 허락하는 만큼 사고, 실제로 쓴 돈을 돌려준다 */
function investCash(w: World, p: Pop, amt: number): number {
  const before = p.savings;
  const ok = INVEST_CLASSES[kingdomById(w, kingdomOf(w, p.regionId)).investLaw].includes(p.prof);
  if (TUNE.manorShares && isNoble(p.prof)) buyNobleUnits(w, p, amt, ok);
  else if (ok) buyFinanceUnits(w, p, amt);
  return before - p.savings;
}

// ---------------------------------------------------------------- 체결

/** 팔리지 않은 무역소 화물 중 가격 신호에 공급으로 세는 비율 (같은 화물을 매일 새 공급으로 세지 않게) */
export const STALE_SIGNAL = 0.02;

/** 배분법이 있는 왕국의 시장은 모두 입찰로 나눈다: 주문마다 부르는 값을 붙여 시장(mkey)별로 모은다 */
function collectBids(w: World, book: Book, days: RegionDay[]) {
  const bids = new Map<number, Bid[]>();
  const add = (mk: number, b: Bid) => {
    const list = bids.get(mk);
    if (list) list.push(b); else bids.set(mk, [b]);
    return b;
  };
  for (const o of book.orders) {
    const d = dayOf(days, w, o.regionId), gi = GOOD_INDEX[o.good];
    if (d.band === undefined) continue;
    o.bid = add(o.regionId * NG + gi, { qty: o.qty, price: o.price ?? askPrice(d, gi), household: false, filled: 0 });
  }
  for (const plan of book.plans) {
    const region = plan.pop.regionId, d = dayOf(days, w, region);
    if (d.band === undefined) continue;
    plan.bids = [];
    for (let i = 0; i < NG; i++) {
      const extra = i === GRAIN_I ? plan.extraGrain : 0, qty = plan.goods[i] - extra;
      if (qty > 0) plan.bids[i] = add(region * NG + i, { qty, price: plan.ask[i], household: true, filled: 0 });
      if (extra > 0) plan.surplusBid = add(region * NG + i, { qty: extra, price: plan.ask[i], household: true, extra: true, filled: 0 });
    }
  }
  return bids;
}

/** 체결하는 동안 같이 쓰는 표 */
interface Clearing {
  days: RegionDay[];
  /** 입찰 시장(mkey)별 주문 */
  bids: Map<number, Bid[]>;
  /** 지역 id → 화물 주문 (체결된 만큼 운송을 산다) */
  freight: Map<number, Order[]>;
  /** 시장(mkey)별 체결률 */
  buyFill: number[];
  /** ⑦ 더 사는 곡물의 체결률 (필요 주문이 다 찬 뒤 남는 물건 ÷ 더 사려는 양). 없는 시장은 buyFill 과 같다 */
  extraFill: number[];
  companyOf: Map<number, Company>;
  postOf: Map<number, Building>;
  /** 왕국마다 아직 못 만드는 상품 (unmadeIn) */
  unmade: Map<number, GoodId[]>;
}

export function clearMarkets(w: World, book: Book) {
  const days = regionDays(w);
  offerOutput(w, book, days);
  offerCargo(w, book, days);
  offerSalvage(w, book, days);

  if (w.config.households) book.orders = book.orders.filter((o) => (o.qty = cutQty(o.qty)) > 0);
  const freight = new Map<number, Order[]>();
  for (const o of book.orders) {
    const mg = dayOf(days, w, o.regionId).r.market[o.good];
    mg.demand += o.qty;
    addBy(mg.demandBy, o.src, o.qty);
    if (!o.freight) continue;
    const list = freight.get(o.regionId);
    if (list) list.push(o); else freight.set(o.regionId, [o]);
  }

  const companyOf = new Map<number, Company>();
  for (const c of w.companies) if (!companyOf.has(c.id)) companyOf.set(c.id, c);
  const postOf = new Map<number, Building>();
  for (const b of w.buildings) if (b.typeId === TRADING_POST) postOf.set(b.id, b);
  const cl: Clearing = { days, bids: collectBids(w, book, days), freight, buyFill: [], extraFill: [], companyOf, postOf, unmade: new Map() };

  const transport = GOOD_INDEX.transport;
  for (const r of w.regions) for (let slot = 0; slot < NG; slot++) {
    // Sea transport is last in GOOD_IDS. Settle both freight markets after cargo.
    clearMarket(w, book, cl, r, !r.tradeLinks ? slot : slot === NG - 1 ? transport : slot >= transport ? slot + 1 : slot);
  }
  payOrders(w, book, cl);
  settlePosts(w, companyOf);
  for (const plan of book.plans) settleHousehold(w, plan, cl);
}

/** 판매 제안: 건물이 어제 만든 산출 (빅토리아3처럼 재고는 없다: 그날 못 판 것은 사라진다) */
function offerOutput(w: World, book: Book, days: RegionDay[]) {
  // 건물 하나는 시장마다 판매 제안을 하나만 내므로, 건물 안에서 상품을 도는 순서는 결과에 상관없다
  for (const b of w.buildings) {
    let src: string | undefined, market: Region['market'] | undefined;
    for (const k in b.outStock) {
      const g = k as GoodId;
      const q = b.outStock[g] ?? 0;
      if (q <= 1e-9) continue;
      const mg = (market ??= dayOf(days, w, b.regionId).r.market)[g];
      mg.supply += q;
      addBy(mg.supplyBy, (src ??= bldSrc(b.typeId)), q);
      addLot(book, b.regionId, g, { kind: 'bld', b, q });
    }
  }
}

/** 한 시장의 무역소 화물 합계 (offerCargo 안에서만) */
interface TradeAcc { mk: number; mg: MarketGood; supply: number; shippedIn: number; by: number | undefined; qs: number[]; posts: (number | undefined)[] }

/**
 * 무역소 화물: 시장마다 화물 순서대로 공급·도착량·출처별 공급을 더하고 (그동안 그 시장의 이 값들은 다른 데서 바뀌지 않는다),
 * 판매 제안은 시장마다 한 묶음으로 낸다
 */
function offerCargo(w: World, book: Book, days: RegionDay[]) {
  const trade: TradeAcc[] = [], tradeOrder: TradeAcc[] = [];
  for (const sh of w.traders.shipments) {
    const mk = sh.to * NG + GOOD_INDEX[sh.good];
    let a = trade[mk];
    if (!a) {
      const mg = dayOf(days, w, sh.to).r.market[sh.good];
      a = trade[mk] = { mk, mg, supply: mg.supply, shippedIn: mg.shippedIn, by: undefined, qs: [], posts: [] };
      tradeOrder.push(a);
    }
    const signal = sh.stale ? sh.q * STALE_SIGNAL : sh.q;
    a.supply += signal;
    // addBy(supplyBy, 'trader', signal) 와 같은 합
    if (signal > 0 && a.mg.supplyBy) a.by = (a.by ?? a.mg.supplyBy.trader ?? 0) + signal;
    a.shippedIn += sh.q;
    if (sh.q > 1e-9) { a.qs.push(sh.q); a.posts.push(sh.post); }
  }
  for (const a of tradeOrder) {
    a.mg.supply = a.supply;
    a.mg.shippedIn = a.shippedIn;
    if (a.by !== undefined) a.mg.supplyBy!.trader = a.by;
    if (a.qs.length === 0) continue;
    const list = book.lots.get(a.mk), lot: Lot = { kind: 'traders', qs: a.qs, posts: a.posts };
    if (list) list.push(lot); else book.lots.set(a.mk, [lot]);
  }
  w.traders.shipments = book.oceanArrivals ?? [];
}

/** 철거 자재: 남은 양을 남은 날 수로 나눠 내놓는다 (그날 못 판 것은 사라진다) */
function offerSalvage(w: World, book: Book, days: RegionDay[]) {
  for (const lot of w.salvage) {
    const q = lot.q / Math.max(1, lot.days);
    lot.q -= q; lot.days -= 1;
    const mg = dayOf(days, w, lot.regionId).r.market[lot.good];
    mg.supply += q;
    addBy(mg.supplyBy, 'salvage', q);
    addLot(book, lot.regionId, lot.good, { kind: 'salvage', lot, q });
  }
  w.salvage = w.salvage.filter((l) => l.days > 0 && l.q > 1e-6);
}

/** 시장 하나: 체결률을 정하고 판매 대금을 나눈다 */
function clearMarket(w: World, book: Book, cl: Clearing, r: Region, gi: number) {
  const g = GOOD_IDS[gi], mg = r.market[g], mk = r.id * NG + gi;
  if ((g === 'transport' || g === 'sea_transport') && r.tradeLinks) orderFreight(w, book, cl, r, g);
  const lots = book.lots.get(mk);
  let offered = 0;
  if (lots) for (const l of lots) {
    if (l.kind === 'traders') for (const q of l.qs) offered = offered + q;
    else offered = offered + l.q;
  }
  const auction = cl.bids.get(mk);
  let sold = Math.min(mg.demand, offered);
  if (auction) {
    const result = clearAuction(auction, offered, kingdomById(w, r.kingdomId).allocationLaw!.share);
    sold = result.sold;
    mg.auction = { reference: mg.price, price: result.price, reserved: result.reserved, household: result.household };
  }
  cl.buyFill[mk] = mg.demand > 0 ? sold / mg.demand : 1;
  // ⑦ 더 사는 곡물은 뒤 순서: 필요 주문(d0)을 먼저 채우고 남는 물건만 받는다 (전체 체결량 sold 는 같다)
  const ex = book.extra?.get(mk) ?? 0;
  if (ex > 0) {
    const d0 = Math.max(0, mg.demand - ex);
    cl.buyFill[mk] = d0 > 0 ? Math.min(1, offered / d0) : 1;
    cl.extraFill[mk] = clamp((offered - d0) / ex, 0, 1);
  }
  if (lots) paySellers(w, cl, r, g, lots, offered > 0 ? sold / offered : 0);
  mg.sold = sold;
}

/** 체결된 화물만큼 운송(육상·해상)을 산다 */
function orderFreight(w: World, book: Book, cl: Clearing, r: Region, g: 'transport' | 'sea_transport') {
  const mg = r.market[g], land = g === 'transport';
  for (const o of cl.freight.get(r.id) ?? []) {
    if (o.freight !== g) continue;
    const q = o.bid?.filled ?? o.qty * cl.buyFill[mkey(r.id, o.good)];
    if (!(q > 0)) continue;
    const order = transportOrder(w, r.id, q, o.payer, 'trader', g);
    // 운송이 아직 없으면 모두 짐꾼이 나른다
    if (land && unknownGood(w, r, g)) { order.miss!(order.qty); continue; }
    book.orders.push(order);
    mg.demand += order.qty;
    addBy(mg.demandBy, order.src, order.qty);
    const d = dayOf(cl.days, w, r.id);
    if (d.band === undefined) continue;
    // 짐꾼 운임보다 비싸면 운송을 사지 않는 편이 낫다
    const key = `freight:${g}`;
    order.bid = { qty: order.qty, household: false, price: askPrice(d, GOOD_INDEX[g], r.missed?.[key], CARTAGE_RATE * GOODS_PER_FREIGHT), filled: 0 };
    if (land) order.note = (m) => noteMiss(r.missed ??= {}, key, m);
    const mk = mkey(r.id, g), list = cl.bids.get(mk);
    if (list) list.push(order.bid); else cl.bids.set(mk, [order.bid]);
  }
}

/** 판매 대금을 판 쪽에 준다 (sellFrac = 내놓은 것 중 팔린 비율). 무역소 화물만 남겨 두고, 그 밖의 못 판 것은 사라진다 */
function paySellers(w: World, cl: Clearing, r: Region, g: GoodId, lots: Lot[], sellFrac: number) {
  const p = r.market[g].auction?.price ?? r.market[g].price;
  for (const lot of lots) {
    if (lot.kind === 'traders') { payCargo(w, cl, r, g, lot, sellFrac, p); continue; }
    const q = lot.q * sellFrac, amt = q * p;
    switch (lot.kind) {
      case 'bld': {
        lot.b.outStock[g] = 0;
        const c = cl.companyOf.get(lot.b.companyId);
        if (c) c.cash += amt; else w.fund += amt;
        lot.b.last.revenue += amt;
        break;
      }
      case 'sub':
        paySubsistence(w, lot.pop, amt);
        break;
      case 'rent':
        // 지대 판매 대금은 그 지역 저택으로 (받을 귀족이 없으면 주인 없는 돈)
        if (!payRent(w, lot.regionId, amt)) w.fund += amt;
        break;
      case 'salvage':
        paySalvage(w, lot.lot, amt);
        break;
    }
  }
}

/**
 * 무역소 화물의 판매 대금은 화물을 산 무역소 금고로 (헐렸으면 주인 없는 돈). 팔리지 않은 화물은 하루 2% 상하고 시장·무역소마다 묵은 화물 하나로 합친다.
 * CARGO_MIN 아래로 줄면 없어진다
 */
function payCargo(w: World, cl: Clearing, r: Region, g: GoodId, lot: Extract<Lot, { kind: 'traders' }>, sellFrac: number, p: number) {
  const unsold = new Map<number | undefined, number>();
  lot.qs.forEach((q0, i) => {
    const q = q0 * sellFrac, amt = q * p;
    const id = lot.posts[i];
    const post = id !== undefined ? cl.postOf.get(id) : undefined;
    if (post) post.cash = (post.cash ?? 0) + amt; else w.fund += amt;
    unsold.set(id, (unsold.get(id) ?? 0) + (q0 - q));
  });
  for (const [id, u] of unsold) {
    const left = u * (1 - CARGO_DECAY);
    if (left >= CARGO_MIN) w.traders.shipments.push({ to: r.id, good: g, q: left, stale: true, ...(id !== undefined ? { post: id } : {}) });
  }
}

/** 기업·무역소·운송 주문의 결제 */
function payOrders(w: World, book: Book, cl: Clearing) {
  for (const o of book.orders) {
    const gi = GOOD_INDEX[o.good];
    const q = o.bid?.filled ?? o.qty * (cl.buyFill[o.regionId * NG + gi] ?? 1);
    if (o.bid && o.note) o.note(1 - q / o.qty);
    if (o.miss && o.qty - q > 1e-9) o.miss(o.qty - q);
    if (q <= 0) continue;
    const cost = q * (o.bid?.price ?? dayOf(cl.days, w, o.regionId).price[gi]);
    charge(w, o.payer, cost);
    o.fill?.(q, cost);
  }
}

/** 왕국 k 가 아직 못 만드는 상품 (생활 충족률을 재는 데만 쓴다. 켜진 세계의 잠긴 상품과 같은 목록) */
function unmadeIn(w: World, cl: Clearing, k: number): GoodId[] {
  let l = cl.unmade.get(k);
  if (!l) { const gov = kingdomById(w, k).governmentId; cl.unmade.set(k, (l = lockedGoodsFor(w.companies.find((c) => c.id === gov)?.research.known ?? [], true))); }
  return l;
}

/** 가계 하나: 결제, 충족률, 부 단계 */
function settleHousehold(w: World, plan: PopPlan, cl: Clearing) {
  const p = plan.pop, { buyFill, extraFill } = cl;
  const d = dayOf(cl.days, w, p.regionId);
  const hh = d.r.households[p.prof];
  const base = d.r.id * NG;
  let got = plan.inKindValue, spent = 0;
  /** 오늘 쓴 물건: 산 것 + 현물 (GOOD_IDS 순서) */
  const used = GOOD_IDS.map((g) => p.inKind[g] ?? 0);
  for (let i = 0; i < NG; i++) {
    const want = plan.goods[i];
    if (want <= 0) continue;
    const ex = i === GRAIN_I ? plan.extraGrain : 0;
    const q = plan.bids ? (plan.bids[i]?.filled ?? 0) + (ex ? plan.surplusBid?.filled ?? 0 : 0)
      : ex > 0 ? (want - ex) * (buyFill[base + i] ?? 1) + ex * (extraFill[base + i] ?? 1) : want * (buyFill[base + i] ?? 1);
    spent += q * (plan.bids ? plan.ask[i] : d.price[i]);
    got += q * d.price[i];
    used[i] += q;
    if (hh) { const g = GOOD_IDS[i]; hh.consumed[g] = (hh.consumed[g] ?? 0) + q; }
  }
  if (hh) for (const g in p.inKind) hh.consumed[g as GoodId] = (hh.consumed[g as GoodId] ?? 0) + (p.inKind[g as GoodId] ?? 0);
  if (plan.bids) p.missed = missedOf(plan, plan.bids);
  p.savings -= spent;
  p.lastSpend += spent;
  if (plan.life) {
    const bought = new Array<number>(NG);
    for (let i = 0; i < NG; i++) bought[i] = plan.bids![i]?.filled ?? 0;
    const life = p.life = fillHousehold(p.size, plan.life, bought);
    p.food = life.food;
    let want = plan.inKindValue;
    for (let i = 0; i < NG; i++) want += plan.goods[i] * d.price[i];
    p.fulfillment = want > 0 ? Math.min(1, got / want) : 1;
    p.wealth = clamp(oldWealthOf(life.sol), WEALTH_MIN, WEALTH_MAX);
    return;
  }
  investSurplus(w, p, plan.basketCost - plan.inKindValue);
  p.fulfillment = plan.basketCost > 0 ? Math.min(1, got / plan.basketCost) : 1;
  let fed = plan.foodInKind;
  for (const f of plan.foodBuy) {
    const b = plan.bids?.[f.gi];
    fed += (f.qty * (b ? b.filled / b.qty : buyFill[base + f.gi] ?? 1)) / f.units;
  }
  p.food = plan.foodNeed > 0 ? Math.min(1, fed / plan.foodNeed) : 1;
  p.living = livingOf(p.size, used, unmadeIn(w, cl, d.r.kingdomId));
  // ⑦ 더 먹은 곡물 (체결된 만큼) ÷ 기준. 끔이면 칸을 만들지 않는다
  if (TUNE.grainSurplusCap > 0) p.foodSurplus = plan.grainBase > 0 ? (plan.surplusBid?.filled ?? plan.extraGrain * (extraFill[base + GRAIN_I] ?? 1)) / plan.grainBase : 0;
  updateWealth(p, d, plan);
}

/** 상품마다 못 산 비율 (다음 주문가에 쓴다). 싸서 더 사려던 곡물도 못 사면 못 산 것으로 센다 */
function missedOf(plan: PopPlan, bids: Bid[]): GoodBag {
  const missed: GoodBag = {};
  for (let i = 0; i < NG; i++) {
    const b = bids[i], more = i === GRAIN_I ? plan.surplusBid : undefined;
    const want = (b?.qty ?? 0) + (more?.qty ?? 0);
    if (!(want > 0)) continue;
    const part = 1 - ((b?.filled ?? 0) + (more?.filled ?? 0)) / want;
    // 새 가계는 다 산 상품도 0으로 적어, 주문하지 않은 상품과 구별한다
    if (plan.life) missed[GOOD_IDS[i]] = part > 1e-3 ? part : 0; else noteMiss(missed, GOOD_IDS[i], part);
  }
  return missed;
}

// ---------------------------------------------------------------- 가격

/** 빅토리아3 가격 범위 (기본가 배수). 시장 가격(updatePrices)과 AI 장기 가격(outlook.ts longRunPrice) 모두 여기서 읽는다 */
export const PRICE_MIN = 0.25;
export const PRICE_MAX = 1.75;
/** 하루에 목표 가격으로 다가가는 비율 */
export const PRICE_SPEED = 0.03;
/** 수요·공급 평균이 하루에 따라가는 비율 */
export const FLOW_EMA = 0.1;

/** 수요·공급 이동평균 하루치 */
function flowEma(ema: number, cur: number): number {
  return ema * (1 - FLOW_EMA) + cur * FLOW_EMA;
}
/** 출처별 수요·공급 이동평균의 하루 비율 (outlook.ts 가 기상 조건 되돌리기에 쓴다) */
export const BY_EMA = 0.1;
/** 출처별 이동평균이 이 값 이하로 내려가면 지운다 (사라진 출처가 목록에 끝없이 남지 않게) */
const BY_EMA_MIN = 0.05;

/** 출처별 이동평균 (새 객체) */
function emaBy(prev: Record<string, number> | undefined, cur: Record<string, number> | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  const p = prev ?? {}, c = cur ?? {};
  // 키 순서: 어제 키, 그다음 오늘 새로 생긴 키
  for (const k in p) {
    const v = (p[k] ?? 0) * (1 - BY_EMA) + (c[k] ?? 0) * BY_EMA;
    if (v > BY_EMA_MIN) out[k] = v;
  }
  for (const k in c) {
    if (Object.hasOwn(p, k)) continue;
    const v = (c[k] ?? 0) * BY_EMA;
    if (v > BY_EMA_MIN) out[k] = v;
  }
  return out;
}

/** 가격을 가격 공식 쪽으로 움직인다. 화면용 재고(inventory)는 팔리지 않고 남은 상인 화물이다 */
export function updatePrices(w: World) {
  const stockOf = shipmentSums(w);
  if (w.config.atlasTiers && w.tick >= 0) {
    for (const ocean of [w.traders.ocean, w.traders.eastOcean]) {
      for (const m of Object.values(ocean?.market ?? {})) {
        const samples = m.recentFlows ??= [];
        samples.push({demand:m.demand, supply:m.supply});
        if (samples.length > TICKS_PER_WEEK) samples.shift();
      }
    }
  }
  for (const r of w.regions) {
    for (const g of GOOD_IDS) {
      const mg: MarketGood = r.market[g];
      const base = GOODS[g].basePrice;
      if (w.config.atlasTiers && w.tick >= 0) {
        const samples = mg.recentFlows ??= [];
        // resetMarkets replaces the source dictionaries every day.
        samples.push({demand:mg.demand, supply:mg.supply, demandBy:mg.demandBy, supplyBy:mg.supplyBy});
        if (samples.length > TICKS_PER_WEEK) samples.shift();
      }
      mg.volumeEma = mg.volumeEma * 0.98 + mg.sold * 0.02;
      mg.demandEma = flowEma(mg.demandEma, mg.demand);
      mg.supplyEma = flowEma(mg.supplyEma, mg.supply);
      mg.demandByEma = emaBy(mg.demandByEma, mg.demandBy);
      mg.supplyByEma = emaBy(mg.supplyByEma, mg.supplyBy);
      mg.inventory = stockOf[mkey(r.id, g)] ?? 0;
      // 흐름이 끊긴 시장은 이동평균이 둘 다 같은 비율로 줄어 마지막 쏠림이 남으므로, 가격이 쏠린 쪽 끝으로 간다
      const target = priceFormula(g, mg.demandEma, mg.supplyEma);
      const law = kingdomById(w, r.kingdomId);
      if (law.allocationLaw) {
        // 입찰 시장: 오늘 체결된 값의 평균이 내일의 기준이다. 사려는 사람이 없으면 변동폭만큼 내린다
        mg.unsold = mg.supply > 1e-9 ? clamp(1 - mg.sold / mg.supply, 0, 1) : 0;
        const next = mg.auction ? mg.auction.price : mg.price * bidFactor(0, mg.unsold, law.priceBand ?? DEFAULT_PRICE_BAND);
        const [min, max] = w.config.households ? PRICE_RANGE : [PRICE_MIN, PRICE_MAX];
        mg.price = clamp(next, base * min, base * max);
      } else mg.price = clamp(mg.price + (target - mg.price) * PRICE_SPEED, base * PRICE_MIN, base * PRICE_MAX);
    }
  }
}
