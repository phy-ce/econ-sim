import { ABS_LIMITS, CONSUMPTION_PER_CAPITA, GOOD_IDS, GOODS, NEEDS, SKILL_DEFS, SUBSISTENCE, TICKS_PER_WEEK, TRADING_POST, TUNE, WORKFORCE_RATIO, getMethod, lockedGoodsFor, methodGoods, needsAt, rawMax, tenantYield, tradeReserveOf } from './data';
import { builderOf, CARTAGE_RATE, GOODS_PER_FREIGHT, borrow, companyById, harvestFactor, priceFormula, regionById, sellThrough, shareWeight, shippingRate, isSubsistence, wagesAt } from './economy';
import { choiceYield, isNoble, sellManorUnits, treasuryOver, treasuryTarget, payRent, paySalvage, taxDue, taxRates } from './finance';
import { borderDuties, flow, kingdomById, kingdomOf, payBorderDuties, toTreasury } from './kingdoms';
import { INVEST_CLASSES } from './policy';
import { addFund, findPop, payPops, payProf, workforce } from './pops';
import { officeLoad } from './production';
import { clamp } from './rng';
import { ipow } from './rng/ipow';
import { BASIC_VALUE, SPEND_DAYS, fillHousehold, livingOf, oldWealthOf, cutQty, PRICE_RANGE, ownUse, planHousehold, type HouseholdPlan } from './household';
import { bidFactor, clearAuction, type Bid } from './allocation';
import { DEFAULT_PRICE_BAND, POP_CLASSES, SKILLS, WEALTH_MAX, WEALTH_MIN, crewOf, wealthOf } from './types';
import type { Building, Company, GoodBag, GoodId, MarketGood, NeedDef, NeedId, Pop, PopClass, Region, SalvageLot, Shipment, World } from './types';

// 시장 (지역마다 하나): 그날 나온 구매 주문과 판매 제안을 한 가격으로 체결한다.
// 건물 산출은 그날 못 팔면 사라진다 (재고 없음). 무역소 화물만 남겨 두었다가 다음 날 다시 내놓는다 (하루 2% 상함).
// 지역 밖으로 나가는 화물은 운송비를, 국경을 넘으면 관세를 더 낸다.

/** 돈을 내는 쪽. posts: 한 지역의 무역소들이 금고 비율(shares, 합 1)대로 나눠 낸다 */
type Payer = { kind: 'company'; c: Company } | { kind: 'posts'; posts: Building[]; shares: number[] };

interface Order {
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

interface PopPlan {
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

const GOOD_INDEX = Object.fromEntries(GOOD_IDS.map((g, i) => [g, i])) as Record<GoodId, number>;
/** ⑦ 곡물 칸과 식량 필요 1단위를 곡물로 채우는 수량 (NEEDS 식량의 곡물 선택지 units) */
const GRAIN_I = GOOD_INDEX.grain;
const GRAIN_UNITS = NEEDS.find((n) => n.id === 'nourishment')!.options.find((o) => o.good === 'grain')!.units;
/** 시장 (지역, 상품) 의 숫자 키 */
const mkey = (regionId: number, g: GoodId) => regionId * GOOD_IDS.length + GOOD_INDEX[g];

export function newBook(): Book {
  return { orders: [], lots: new Map(), plans: [], fresh: new Map() };
}

function addLot(book: Book, regionId: number, g: GoodId, lot: Exclude<Lot, { kind: 'traders' }>) {
  if (!(lot.q > 1e-9)) return;
  const k = mkey(regionId, g);
  const list = book.lots.get(k);
  if (list) list.push(lot); else book.lots.set(k, [lot]);
}

function addBy(by: Record<string, number> | undefined, key: string, q: number) {
  if (!by || !(q > 0)) return;
  by[key] = (by[key] ?? 0) + q;
}

// ---------------------------------------------------------------- 하루 표 (속도용)
// 값은 needSplit·basketCostAt 과 같다 (같은 계산을 같은 순서로). 찾는 길만 짧다: 지역마다 상품 순서 가격 배열과
// 필요별 비중(그 필요의 선택지 가격이 바뀌면 지운다)을 지역 객체에 붙여 둔다 (WeakMap: 세계·불러오기마다 새로 만든다).
// 시장 단계(collectOrders·clearMarkets) 시작마다 지금 가격에 맞추고, 그 단계 안에서는 가격이 바뀌지 않는다

const NG = GOOD_IDS.length;
const NEED_COUNT = NEEDS.length;
const NEED_IDS = NEEDS.map((n) => n.id);
const FOOD_NEED = NEEDS.findIndex((n) => n.id === 'nourishment');
/** 필요마다 상한(max)이 있는 선택지 */
const NEED_CAPPED = NEEDS.map((n) => n.options.filter((o) => o.max != null));

/** 비중 한 칸: 상품 위치, 필요 단위, 비중, 그 단계의 가격 */
interface Pick { gi: number; good: GoodId; units: number; share: number; price: number }
interface NeedCache { prices: number[]; weights: number[] | null; one: Pick[] | null; byKey: Map<number | string, Pick[]> }
interface RegionDay { flat?: number[]; band?: number; /** 새 가계 규칙: 가격 범위 PRICE_RANGE */ free?: boolean; r: Region; price: number[]; mg: MarketGood[]; needs: NeedCache[]; locked: GoodId[] }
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

function dayOf(days: RegionDay[], w: World, id: number): RegionDay {
  const d = days[id];
  if (d) return d;
  regionById(w, id); // 없는 지역: regionById 와 같은 오류
  throw new Error(`unknown region ${id}`);
}

/** 부르는 값: 어제 시장 가격에서 못 산 비율만큼 올리고, 다 샀으면 시장에 남은 비율만큼 내린다 (폭은 가격 변동폭법). cap = 이보다 비싸면 손해인 값 */
function askPrice(d: RegionDay, gi: number, missed = 0, cap = Infinity): number {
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
function noteMiss(bag: Record<string, number>, key: string, missed: number) {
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
  return need.options.map((o, i) => ({ gi: GOOD_INDEX[o.good], good: o.good, units: o.good === 'grain' ? o.units * grainEatMult(nc.prices[i]) : o.units, share: share[i], price: nc.prices[i] }));
}

/** basketCostAt 과 같은 값 (하루 표로) */
function basketCostDay(d: RegionDay, size: number, wealth: number): number {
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

// ---------------------------------------------------------------- 소작

/** 소작지 채움 = 일하는 소작농 노동 인구 ÷ (칸 × 1칸 인원). 칸이 없으면 null */
export function tenantFill(w: World, b: Building, pop = findPop(w, b.regionId, 'peasant', b.id)): number | null {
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
    // 기상 조건이 걸리면 수확이 그만큼 줄어든다 (economy.ts harvestFactor). 소작지 여유 배율 (끔이면 1)
    const out = harvestOutput(workforce(pop) * harvestFactor(w, r.id, 'arable') * tenantSlackMult(w, r, b, pop));
    const plannedWealth = w.config.atlasTiers && pop.consumptionPlan?.day === planDay(w,pop.id)
      ? pop.consumptionPlan.wealth : wealthOf(pop);
    const mine = GOOD_IDS.map((g) => (out[g] ?? 0) * (1 - rent));
    const kept = w.config.households && kingdomById(w, r.kingdomId).allocationLaw ? ownUse(pop.size, mine) : undefined;
    const { own, sell } = kept ? { own: kept, sell: mine.map((x, i) => Math.max(0, x - kept[i])) } : splitHarvest(pop.size, plannedWealth, GOOD_IDS.map((g) => (out[g] ?? 0) * (1 - rent)), grainEatMult(r.market.grain.price), r.lockedGoods);
    for (let i = 0; i < NG; i++) {
      const g = GOOD_IDS[i], q = out[g];
      if (!q) continue;
      sell[i] *= tenantSellFrac(r, g);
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
export function splitHarvest(size: number, wealth: number, out: number[], gm = 1, locked?: readonly GoodId[]): { own: number[]; sell: number[] } {
  const left = useOwnKind(size, wealth, out.slice(), gm, locked);
  return { own: out.map((x, i) => Math.max(0, x - left[i])), sell: left.map((x) => Math.max(0, x)) };
}

/**
 * ② 소작 판매의 값 반응 (TUNE.tenantSellRef > 0, 이슈 #11 후보, 기본 끔): 식구가 쓰고 남은 수확 중 파는 비율 = min(1, (값 ÷ 기본가) ÷ tenantSellRef).
 * 팔지 않은 몫은 사라진다 (먹거나 묵혀 썩힌다, 소득 아님). 끔이면 1
 */
export function tenantSellFrac(r: Region, g: GoodId): number {
  const ref = TUNE.tenantSellRef;
  if (!(ref > 0)) return 1;
  return Math.min(1, r.market[g].price / GOODS[g].basePrice / ref);
}

/**
 * ③ 곡물 수요의 값 반응 (TUNE.grainEatElast > 0, 이슈 #11 후보, 기본 끔): 곡물 1개가 채우는 식량 단위에 곱하는 수 = max(1, (기본가 ÷ 값)^grainEatElast), 지수는 0.5 단위로 끊는다 (Math.pow 를 쓰지 않는다).
 * 값이 기본가 아래면 같은 식량을 채우는 데 곡물이 더 든다 (싸면 더 먹는다). 끔이면 1
 */
export function grainEatMult(price: number): number {
  const e = TUNE.grainEatElast;
  if (!(e > 0) || !(price > 0)) return 1;
  const x = price / GOODS.grain.basePrice;
  if (x >= 1) return 1;
  // 엔진마다 같은 결과를 내도록 Math.pow 대신 0.5 단위 지수만 쓴다: (1/x)^정수부 × (소수부가 0.5 이상이면 1/√x)
  const n = Math.floor(e), half = e - n >= 0.5;
  return ipow(1 / x, n) * (half ? 1 / Math.sqrt(x) : 1);
}

function bagOf(q: number[]): GoodBag {
  const bag: GoodBag = {};
  for (let i = 0; i < NG; i++) if (q[i] > 0) bag[GOOD_IDS[i]] = q[i];
  return bag;
}

/**
 * 소작농 노동 인구 1인당 하루 소득: 지대(후원 포함)를 뗀 수확의 판매 대금(시장 판매율만큼) + 그날 쓴 현물의 시장가 − 1인당 토지세.
 * 쓰고 남아 버려지는 현물은 소득이 아니다
 */
export function tenantIncomePerWorker(w: World, r: Region, wealth: number): number {
  const out = harvestOutput(harvestFactor(w, r.id, 'arable') * tenantSlackMult(w, r));
  const sh = harvestShares(w, r, wealth);
  const { own, sell } = splitHarvest(1 / WORKFORCE_RATIO, wealth, GOOD_IDS.map((g) => (out[g] ?? 0) * (1 - sh.rent)), grainEatMult(r.market.grain.price), r.lockedGoods);
  let v = 0;
  for (let i = 0; i < NG; i++) {
    const mg = r.market[GOOD_IDS[i]];
    // ② 값이 싸면 덜 판다 (TUNE.tenantSellRef), ④ 먹은 현물도 팔린 비율로 할인 (TUNE.tenantKindSigma). 끔이면 둘 다 1
    v += sell[i] * tenantSellFrac(r, GOOD_IDS[i]) * mg.price * sellThrough(mg) + own[i] * mg.price * (TUNE.tenantKindSigma ? sellThrough(mg) : 1);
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
function paySubsistence(w: World, pop: Pop, amount: number) {
  if (!payPops(w, [pop], amount, undefined, 'sales')) w.fund += amount;
}

// ---------------------------------------------------------------- 주문

/** 가계가 하루에 저축에서 꺼내 쓸 수 있는 비율 */
export const SAVINGS_DRAW = 0.02;

/** 식량 상품별 원래 계획량 (pop 하나를 처리하는 동안만 쓰고 0으로 되돌린다) */
const FOOD_Q = new Float64Array(NG);

// Stable weekly slots survive saves. A new group receives an initial plan immediately.
function planDay(w: World, id: number) {
  return w.tick - ((w.tick + id) % TICKS_PER_WEEK);
}

function loadOf(w: World, builder: Company, seen: Map<number, number>): number {
  let v = seen.get(builder.id);
  if (v === undefined) seen.set(builder.id, (v = officeLoad(w, builder)));
  return v;
}

export function collectOrders(w: World, book: Book) {
  const weekly = w.config.atlasTiers && w.tick >= 0;
  const days = regionDays(w);
  // 기업: 투입재 (2일분 보유 목표). 모자라면 왕실은 국채로 빌리고, 그래도 모자라면(민간은 바로) 현금만큼 줄인다
  // 건축사무소는 오늘 가동 비율(production.ts officeLoad)의 2일분만 채운다 (맡은 공사가 없으면 사지 않는다. 있는 재고는 그대로 둔다)
  /** 공사 명단의 주인(왕실 회사 id) → 그 왕국 사무소의 오늘 가동 비율 */
  const loads = new Map<number, number>();
  for (const c of w.companies) {
    const operating: Order[] = [];
    let load: number | undefined;
    for (const b of w.buildings) {
      if (b.companyId !== c.id || !b.active) continue;
      const method = getMethod(b.typeId, b.methodId);
      const st = Math.max(b.last.staffing, b.crew ?? 0);
      const run = method.construction ? (b.idle ? 0 : (load ??= loadOf(w, builderOf(w, c), loads))) : 1;
      if (!(run > 0)) continue;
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
      const rd = dayOf(days, w, b.regionId);
      // 원료값이 산출값을 넘으면 만들수록 손해다: 그 배율까지만 올려 부른다 (임금은 이미 나간 돈이라 빼지 않는다)
      let worth = Infinity;
      if (rd.band !== undefined) {
        let out = 0, inp = 0;
        const io = methodGoods(method);
        for (const g of io.out) out += method.outputs[g]! * rd.price[GOOD_INDEX[g]];
        for (const g of io.in) inp += method.inputs[g]! * rd.price[GOOD_INDEX[g]];
        if (out > 0 && inp > 0) worth = out / inp;
      }
      for (const g of methodGoods(method).in) {
        const per = method.inputs[g];
        if (!per) continue;
        const room = Math.max(0, per * b.level * b.utilization * st * 2 * run - (b.stock[g] ?? 0));
        const want = weekly ? Math.min(room, b.procurement!.daily[g] ?? 0) : room;
        if (want <= 1e-9) continue;
        operating.push({
          src: bldSrc(b.typeId), regionId: b.regionId, good: g, qty: want, payer: { kind: 'company', c },
          fill: (q, cost) => { b.stock[g] = (b.stock[g] ?? 0) + q; b.last.inputCost += cost; },
          ...(rd.band === undefined ? {} : {
            price: askPrice(rd, GOOD_INDEX[g], b.missed?.[g], rd.price[GOOD_INDEX[g]] * worth),
            note: (m: number) => noteMiss(b.missed ??= {}, g, m),
          }),
        });
      }
    }
    let cost = 0;
    for (const o of operating) cost = cost + o.qty * (o.price ?? dayOf(days, w, o.regionId).price[GOOD_INDEX[o.good]]);
    if (c.cash < cost) borrow(w, c, cost - c.cash);
    const scale = cost > 0 ? clamp(c.cash / cost, 0, 1) : 1;
    for (const o of operating) {
      o.qty *= scale;
      if (o.qty <= 1e-9) continue;
      book.orders.push(o);
    }
  }

  // 가계 (pop 마다): 부 단계에 맞는 묶음. 현물을 먼저 쓰고, 예산이 모자라면 비례로 줄인다
  // 같은 지역·같은 부(0.1 단위)의 pop 은 그 필요를 처음 계산한 비중을 같이 쓴다 (지역 id → 부 키 → 필요별 비중)
  const groups: Map<number, (Pick[] | undefined)[]>[] = [];
  for (const p of w.pops) {
    if (p.size < ABS_LIMITS.popMin) continue;
    const d = dayOf(days, w, p.regionId);
    if (d.free) { householdOrder(w, book, p, d); continue; }
    let byWealth = groups[d.r.id];
    if (!byWealth) groups[d.r.id] = byWealth = new Map();
    const day = planDay(w, p.id);
    const previous = weekly && p.consumptionPlan?.day === day ? p.consumptionPlan : undefined;
    const L = previous?.wealth ?? wealthOf(p);
    const wk = Math.round(L * 10);
    let memo = byWealth.get(wk);
    if (!memo) byWealth.set(wk, (memo = new Array(NEED_COUNT)));
    if (weekly && !previous) {
      const allowance = (p.incomeEma + p.savings * SAVINGS_DRAW) / p.size;
      p.consumptionPlan = {
        day, wealth: L, allowance, previousAllowance: p.consumptionPlan?.allowance ?? allowance,
        extraLimit: TUNE.grainSurplusCap,
        choices: NEEDS.map((_, ni) => (memo![ni] ??= pickOf(d, ni, L))
          .filter(o => o.share > 0).map(({gi,good,units,share}) => ({gi,good,units,share}))),
      };
    }
    const plan = weekly ? p.consumptionPlan : undefined;
    const need = needsAt(L, d.locked);
    const units0 = p.size * CONSUMPTION_PER_CAPITA;
    // 상품별 수량은 GOOD_IDS 순서 배열로 센다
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
      const units = inKind ? useKind(NEEDS[ni], total, L, inKind, grainEatMult(d.price[GOOD_INDEX.grain])) : total;
      const isFood = ni === FOOD_NEED;
      if (isFood) { foodNeed = total; foodInKind = total - units; }
      for (const opt of plan?.choices[ni] ?? (memo[ni] ??= pickOf(d, ni, L))) {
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
    const basketCost = cashCost + inKindValue;
    // A population group represents many households. One seventh adopts the
    // new spending limit each day. The two endpoints are fixed for the week.
    const dailyLimit = plan
      ? p.size * (plan.previousAllowance + (plan.allowance - plan.previousAllowance) * (w.tick - plan.day + 1) / TICKS_PER_WEEK)
      : p.incomeEma + p.savings * SAVINGS_DRAW;
    const budget = Math.max(0, Math.min(p.savings, dailyLimit));
    // 돈이 모자라면 식량부터 산다: 식량 몫을 먼저 채우고 남는 돈으로 나머지를 같은 비율로 산다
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
    // ⑦ 남는 식량 (TUNE.grainSurplusCap > 0): 곡물이 기본가보다 싸면 묶음을 다 사고 남는 돈으로 곡물을 더 산다 (필요량은 그대로)
    let extraGrain = 0, grainBase = 0;
    if (TUNE.grainSurplusCap > 0 && restFrac >= 1 && foodFrac >= 1) {
      const pg = d.price[GRAIN_I];
      // Weekly limit order: use only the discount available at today's price.
      const s = pg > 0 ? Math.min(plan?.extraLimit ?? TUNE.grainSurplusCap, GOODS.grain.basePrice / pg - 1) : 0;
      if (s > 0) {
        grainBase = foodNeed * GRAIN_UNITS;
        const left = budget - payCost;
        extraGrain = Math.max(0, Math.min(grainBase * s, left / ask[GRAIN_I]));
        goods[GRAIN_I] += extraGrain;
        if (extraGrain > 0) { const ek = p.regionId * NG + GRAIN_I; (book.extra ??= new Map()).set(ek, (book.extra.get(ek) ?? 0) + extraGrain); }
      }
    }
    book.plans.push({ pop: p, basketCost, inKindValue, ask, goods, foodNeed, foodInKind, foodBuy, extraGrain, grainBase });
    const src = POP_SRC[p.prof] ?? `pop:${p.prof}`;
    for (let i = 0; i < NG; i++) {
      const q = goods[i];
      // 시장 수요에 넣지 않는 아주 작은 양은 계획에서도 지운다 (남기면 결제 때 아무도 팔지 않은 값을 내서 돈이 사라진다)
      if (q <= 1e-9) { goods[i] = 0; continue; }
      const mg = d.mg[i];
      mg.demand += q;
      addBy(mg.demandBy, src, q);
    }
  }

  addTraderOrders(w, book, days);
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
  const src = POP_SRC[p.prof] ?? `pop:${p.prof}`;
  for (let i = 0; i < NG; i++) {
    goods[i] = cutQty(goods[i]);
    if (!(goods[i] > 0)) continue;
    d.mg[i].demand += goods[i];
    addBy(d.mg[i].demandBy, src, goods[i]);
  }
}

/** 투자 시도: 투자법과 살 지분이 허락하는 만큼 사고, 실제로 쓴 돈을 돌려준다 */
function investCash(w: World, p: Pop, amt: number): number {
  const before = p.savings;
  const ok = INVEST_CLASSES[kingdomById(w, kingdomOf(w, p.regionId)).investLaw].includes(p.prof);
  if (TUNE.manorShares && isNoble(p.prof)) buyNobleUnits(w, p, amt, ok);
  else if (ok) buyFinanceUnits(w, p, amt);
  return before - p.savings;
}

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
function capsOf(need: NeedDef, wealth: number, locked: readonly GoodId[]): number[] {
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
function splitWeights(need: NeedDef, prices: number[]): number[] {
  const costs = need.options.map((o, i) => o.units * prices[i]);
  const min = Math.min(...costs);
  return costs.map((c) => ipow(min / c, SUBSTITUTION_EXP));
}

/** 무게대로 나누고 상한(caps)을 넘는 몫은 나머지에 다시 나눈 비중 */
function splitShares(weights: number[], caps: number[]): number[] {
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

// ---------------------------------------------------------------- 운송과 교역

function charge(_w: World, payer: Payer, amount: number) {
  switch (payer.kind) {
    case 'company': payer.c.cash -= amount; break;
    case 'posts': {
      // 금고 비율대로 나누고, 마지막 무역소가 남은 몫을 내서 낸 돈의 합이 amount 와 같다
      const { posts, shares } = payer;
      let rest = amount;
      for (let i = 0; i < posts.length; i++) {
        const pay = i === posts.length - 1 ? rest : amount * shares[i];
        posts[i].cash = (posts[i].cash ?? 0) - pay;
        rest -= pay;
      }
      break;
    }
  }
}

/** 사용할 수 있는 물품 목록에 없는 상품은 그 지역에 팔지도 않는다 */
const unknownGood = (w: World, r: Region, g: GoodId) => !!w.config.households && r.lockedGoods.includes(g);

/** Atlas charges for settled units. Legacy simulations pass their historical order value. */
function transportOrder(w: World, regionId: number, units: number, payer: Payer, src: string, good: 'transport' | 'sea_transport' = 'transport'): Order {
  const per = 1 / GOODS_PER_FREIGHT;
  return {
    src, regionId, good, qty: units * per, payer,
    miss: (q) => {
      const fee = (q / per) * CARTAGE_RATE;
      if (fee <= 1e-9) return;
      charge(w, payer, fee);
      payProf(w, regionId, 'unskilled', fee);
    },
  };
}

/** 운송비와 관세를 넘는 가격 차 1%당 평균 유통량의 몇 %를 옮기는가 */
export const SHIP_RATE = 10;
/** 팔리지 않은 무역소 화물이 하루에 상하는 비율 */
export const CARGO_DECAY = 0.02;
/** 묵은 화물이 이만큼(단위) 아래로 줄면 없어진다 */
export const CARGO_MIN = 1;

/**
 * 무역소 화물의 시장(mkey)별 수량 합 (화물 순서대로). 화물 목록은 이 파일만 바꾸고, updatePrices 뒤로 다음 날 addTraderOrders 까지는
 * 그대로라 같은 목록(같은 배열·같은 길이)이면 센 것을 다시 쓴다. 세계마다 따로다 (불러오면 새로 센다)
 */
const shipSums = new WeakMap<World, { list: Shipment[]; n: number; sums: number[] }>();
function shipmentSums(w: World): number[] {
  const list = w.traders.shipments;
  const c = shipSums.get(w);
  if (c && c.list === list && c.n === list.length) return c.sums;
  const sums: number[] = [];
  for (const sh of list) { const k = mkey(sh.to, sh.good); sums[k] = (sums[k] ?? 0) + sh.q; }
  shipSums.set(w, { list, n: list.length, sums });
  return sums;
}

/** 지역 교역 기록(Region.trade)의 하루 이동평균 비율 */
export const TRADE_EMA = 0.05;

/** 무역소 금고 중 그날 매입에 쓸 수 있는 돈: 금고 × 가동률 × 작업 인원 (꺼졌으면 0). 일꾼이 장사를 굴린다 */
export function postUsable(b: Building): number {
  return b.active ? Math.max(0, b.cash ?? 0) * b.utilization * Math.min(1, Math.max(0, crewOf(b))) : 0;
}

/** 무역소 금고 상한: 레벨 × 지금 방식의 레벨당 유보액 */
export function postCap(b: Building): number {
  return b.level * tradeReserveOf(b.methodId);
}

// Trade decisions are scheduled by desk. Affordability, embargoes and loss checks
// still apply to each shipment. Missing keys on later days mean no planned trade.
function tradeTarget(w: World, r: Region, key: string, target: number) {
  if (!w.config.atlasTiers || w.tick < 0) return target;
  const plan = r.tradePlan!;
  const quantities = plan.quantities;
  if (plan.started === w.tick) {
    if (target > 0) quantities[key] = target;
    return target;
  }
  return quantities[key] ?? 0;
}

/** 무역회사의 주문가: 어제 같은 거래에서 못 산 비율로 정하고, cap(도착지 값에서 운임·관세를 뺀 값)을 넘기지 않는다 */
function deskBid(d: RegionDay, g: GoodId, route: string, cap: number): { price?: number; note?: (missed: number) => void } {
  if (d.band === undefined) return {};
  const key = `${route}:${g}`;
  return { price: askPrice(d, GOOD_INDEX[g], d.r.missed?.[key], cap), note: (m) => noteMiss(d.r.missed ??= {}, key, m) };
}

// Each port uses its island's exchange. Older campaigns share a single market.
function oceanOrders(w: World, book: Book, days: RegionDay[], ports: Region[], incoming: number[]) {
  const west=ports.filter(r=>r.tradeLinks?.island!==2);
  const east=ports.filter(r=>r.tradeLinks?.island===2);
  const a: NonNullable<World["traders"]["ocean"]> = w.traders.ocean??={market:{},lots:[]};
  const local=clearBasin(w,book,days,west,incoming,a);
  if (!east.length) return;
  const b: NonNullable<World["traders"]["ocean"]> = w.traders.eastOcean??={market:{},lots:[]};
  const remote=clearBasin(w,book,days,east,incoming,b);
  // Both local auctions clear first. A buyer can then cover unmet demand
  // from yesterday's foreign listings, paying for both legs of the voyage.
  for (const [origin,source,destination,orders] of [[0,a,b,remote],[-1,b,a,local]] as const) {
    for (const {d,good,missing} of orders) {
      const quote=source.market[good], target=destination.market[good];
      if (!quote || !target || quote.price+d.rate>=target.price) continue;
      let left=Math.min(missing,tradeTarget(w,d.r,'remote:'+good,missing));
      for (const lot of source.lots) {
        if (lot.good!==good || lot.tick>=w.tick || lot.q<=0 || left<=0) continue;
        const duties=borderDuties(w,lot.from,d.r.id,good);
        const tariff=duties.total;
        const unit=quote.price*(1+tariff)+2*d.rate;
        if (!Number.isFinite(unit) || unit>=d.r.market[good].price) continue;
        const q=Math.min(left,d.capacity/2,lot.q,d.funds/unit);
        if (q<=1e-6) continue;
        const value=q*quote.price;
        charge(w,d.payer,value*(1+tariff));
        const seller=w.buildings.find(b=>b.id===lot.post);
        if (seller) seller.cash=(seller.cash??0)+value;
        else w.fund+=value;
        if (tariff) payBorderDuties(w,lot.from,d.r.id,good,value,duties);
        book.orders.push(transportOrder(w,d.r.id,2*q,d.payer,'trader','sea_transport'));
        (book.oceanArrivals??=[]).push({good,to:d.r.id,q,post:d.post.id,viaOcean:true,fromMarket:origin});
        d.funds-=unit*q;
        d.capacity-=2*q;
        lot.q-=q;
        left-=q;
        quote.inventory=Math.max(0,quote.inventory-q);
        quote.demand+=q;
        quote.sold+=q;
        target.supply+=q;
        target.sold+=q;
      }
    }
    source.lots=source.lots.filter(l=>l.q>0);
  }
}

function clearBasin(w: World, book: Book, days: RegionDay[], ports: Region[], incoming: number[], ocean: NonNullable<World['traders']['ocean']>) {
  const agents = w.buildings.filter(b => b.typeId === TRADING_POST && postUsable(b) > 0);
  const desks = ports.flatMap(r => {
    const post = agents.find(b => b.regionId === r.id);
    if (!post) return [];
    const payer: Payer = { kind: 'posts', posts: [post], shares: [1] };
    const capacity = w.buildings.filter(b=>b.regionId===r.id && b.typeId==='harbor').reduce((n,b)=>n+(b.outStock.sea_transport??0),0)*GOODS_PER_FREIGHT;
    return [{ r, post, payer, wish: 0, cut: 0, funds: postUsable(post)*0.4, rate: r.market.sea_transport.price/GOODS_PER_FREIGHT, capacity }];
  });
  const unfilled: {d: typeof desks[number];good:GoodId;missing:number}[]=[];
  if (!ports.length) return unfilled;
  for (const good of GOOD_IDS) {
    if (GOODS[good].perishable) continue;
    const mean = ports.reduce((v,r) => v + r.market[good].price, 0) / ports.length;
    const last = ocean.market[good];
    const price = last ? clamp(last.price * (1 + 0.06 * (last.demand-last.supply) / Math.max(1,last.demand+last.supply)), mean*.8, mean*1.2) : mean;
    const quote = ocean.market[good] = {price, supply: 0, demand: 0, sold: 0, inventory: 0};
    if (last?.recentFlows) ocean.market[good]!.recentFlows = last.recentFlows;
    const lots = ocean.lots.filter(l => l.good === good);
    for (const lot of lots) quote.supply += lot.q;
    const orders = desks.map(d => {
      const m = d.r.market[good];
      const unmet = Math.max(0,m.demandEma-m.supplyEma-(incoming[mkey(d.r.id,good)]??0));
      const gap = (m.price-d.rate) / price - 1;
      const target = tradeTarget(w,d.r,'buy:'+good,Math.min(unmet + m.demandEma*.05,Math.max(0,gap)*m.demandEma*SHIP_RATE));
      const wish = gap > 0 ? Math.min(d.funds/(price+d.rate),target) : 0;
      const qty = unknownGood(w, d.r, good) ? 0 : Math.min(d.capacity,wish);
      d.wish += wish; d.cut += wish-qty;
      quote.demand += qty;
      return { d, qty, gap };
    }).sort((a,b) => b.gap-a.gap);
    // Only yesterday's listings and older stock can be bought today.
    for (const {d,qty,gap} of orders) {
      let left = qty;
      for (const lot of lots) {
        if (left <= 0 || lot.from === d.r.id || lot.q <= 0) continue;
        const duties = borderDuties(w,lot.from,d.r.id,good);
        const tariff = duties.total;
        if (!Number.isFinite(tariff) || gap <= tariff) continue;
        const q = Math.min(left,lot.q,d.funds/(price*(1+tariff)+d.rate));
        if (q <= 1e-6) continue;
        const value = q * price;
        charge(w,d.payer,value*(1+tariff));
        const seller = w.buildings.find(b => b.id===lot.post);
        if (seller) seller.cash = (seller.cash??0)+value;
        else w.fund += value;
        if (tariff) payBorderDuties(w,lot.from,d.r.id,good,value,duties);
        d.funds -= value*(1+tariff)+q*d.rate;
        d.capacity -= q;
        book.orders.push(transportOrder(w,d.r.id,q,d.payer,'trader','sea_transport'));
        (book.oceanArrivals ??= []).push({good,to:d.r.id,q,post:d.post.id,viaOcean:true});
        lot.q -= q;
        left -= q;
        quote.sold += q;
      }
      if (left>0) unfilled.push({d,good,missing:left});
    }
    for (const lot of lots) {
      lot.q *= 1-CARGO_DECAY;
      if (lot.q < CARGO_MIN) lot.q=0;
      quote.inventory += lot.q;
    }
    for (const d of desks) {
      const m = d.r.market[good];
      const gap = (price-d.rate) / m.price - 1;
      if (gap <= 0 || d.funds <= 0) continue;
      const need = Math.max(0, quote.demand-quote.inventory);
      const target = tradeTarget(w,d.r,'sell:'+good,Math.min(m.supplyEma*.5, need + Math.max(0,m.supplyEma*.03-quote.inventory),
        SHIP_RATE*gap*m.supplyEma));
      const wish = Math.min(target,d.funds/price);
      const qty = Math.min(wish,d.capacity);
      d.wish += wish; d.cut += wish-qty;
      if (qty < CARGO_MIN) continue;
      d.funds -= qty*price;
      d.capacity -= qty;
      book.orders.push({src:'trader',regionId:d.r.id,good,qty,payer:d.payer,freight:'sea_transport',
        ...deskBid(dayOf(days,w,d.r.id),good,'sea',price-d.rate),
        fill(q) {
          ocean.lots.push({from:d.r.id,post:d.post.id,good,q,tick:w.tick});
          m.shippedOut += q;
          quote.inventory += q;
        }});
    }
  }
  // 배가 모자라 못 실은 비율이 다음 날 해상 운송의 주문가를 올린다
  for (const d of desks) if (d.wish > 0 || d.r.missed) noteMiss(d.r.missed ??= {}, 'freight:sea_transport', d.wish > 0 ? d.cut/d.wish : 0);
  ocean.lots = ocean.lots.filter(l => l.q > 0);
  return unfilled;
}

/**
 * 이웃 지역 값이 운송비 + 관세보다 더 비싸면 무역소가 싼 쪽에서 사서 다음 날 비싼 쪽에 판다.
 * 그날 지역 a 에서 사는 돈은 a 의 무역소들이 쓸 수 있는 금고(postUsable) 합까지다: 모자라면 그 지역 주문을 같은 비율로 줄이고, 무역소가 없으면 내보내지 않는다.
 * 대금·운임·관세는 그 지역 무역소들이 금고 비율대로 내고, 화물도 그 비율로 나눠 갖는다 (w.buildings 순서). 이웃 무역소의 화물은 무역소가 없는 지역에도 들어온다
 */
function addTraderOrders(w: World, book: Book, days: RegionDay[]) {
  // 지역마다 무역소와 쓸 수 있는 금고 (w.buildings 순서)
  const postsOf = new Map<number, { posts: Building[]; usable: number[]; total: number }>();
  for (const b of w.buildings) {
    if (b.typeId !== TRADING_POST) continue;
    const u = postUsable(b);
    if (!(u > 0)) continue;
    let e = postsOf.get(b.regionId);
    if (!e) postsOf.set(b.regionId, (e = { posts: [], usable: [], total: 0 }));
    e.posts.push(b); e.usable.push(u); e.total += u;
  }
  // 시장(mkey)별 합계는 mkey 위치의 배열로 센다
  if (w.config.atlasTiers && w.tick >= 0) {
    for (const r of w.regions) {
      const day = planDay(w, r.id);
      if (r.tradePlan?.day !== day) r.tradePlan = {day, started: w.tick, quantities: {}};
    }
  }
  const inTransitOf = shipmentSums(w);
  const ports = w.regions.filter(r => r.tradeLinks?.port);
  if (ports.length) oceanOrders(w, book, days, ports, inTransitOf);
  for (const a of w.regions) {
    const pending: { o: Order; tariff: number; ship: number; multiplier: number; ma: MarketGood; gap: number }[] = [];
    const here = postsOf.get(a.id);
    const posts = here?.posts ?? [], shares = here ? here.usable.map((u) => u / here.total) : [];
    const payer: Payer = { kind: 'posts', posts, shares };
    const baseRate = shippingRate(w, a.id);
    for (const nb of a.tradeLinks?.destinations ?? a.neighbors) {
      const multiplier = 1;
      const b = dayOf(days, w, nb).r;
      for (let gi = 0; gi < NG; gi++) {
        const g = GOOD_IDS[gi];
        if (GOODS[g].perishable || unknownGood(w, b, g)) continue;
        const ma = a.market[g], mb = b.market[g];
        const ship = a.tradeLinks ? baseRate / ma.price : baseRate;
        const duties = borderDuties(w, a.id, b.id, g);
        const tariff = duties.total;
        if (!Number.isFinite(tariff)) continue;
        const rate = ship + tariff;
        const gap = a.tradeLinks ? (mb.price-baseRate)/(ma.price*(1+tariff))-1 : (mb.price * (1 - rate)) / ma.price - 1;
        if (gap <= 0) continue;
        const inTransit = inTransitOf[b.id * NG + gi] ?? 0;
        const unmet = Math.max(0, mb.demandEma - mb.supplyEma - inTransit);
        const flow = Math.max(ma.supplyEma, mb.demandEma);
        const q = tradeTarget(w,a,nb+':'+g,Math.min(SHIP_RATE * gap * flow, unmet * 1.2 + flow * 0.05, ma.supplyEma * 0.9));
        if (q <= 1e-4) continue;
        pending.push({
          tariff, ship, multiplier, ma, gap,
          o: {
            src: 'trader', regionId: a.id, good: g, qty: q, payer,
            ...deskBid(dayOf(days, w, a.id), g, String(b.id), ma.price * (1 + gap)),
            fill: (qq, cost) => {
              // 같은 시장으로 가는 오늘 화물은 산 무역소마다 하나로 합친다 (팔리는 비율·공급 신호·재고가 합과 같다)
              const k = b.id * NG + gi;
              for (let i = 0; i < posts.length; i++) {
                const key = k * 1e9 + posts[i].id;
                const sh = book.fresh.get(key);
                if (sh) sh.q += qq * shares[i];
                else {
                  const s: Shipment = { to: b.id, good: g, q: qq * shares[i], post: posts[i].id };
                  book.fresh.set(key, s);
                  w.traders.shipments.push(s);
                }
              }
              ma.shippedOut += qq;
              const duty = cost * tariff;
              if (duty > 0) { charge(w, payer, duty); payBorderDuties(w, a.id, b.id, g, cost, duties); }
            },
          },
        });
      }
    }
    // 이 지역 주문 전체의 값(매입 + 운임 + 관세)과 기대 이익. 금고가 모자라면 같은 비율로 줄인다
    let cost = 0, gain = 0;
    for (const { o, tariff, ship: sr, ma, gap } of pending) { const v = o.qty * ma.price; cost = cost + (o.price === undefined ? v * (1 + sr + tariff) : v * sr * (1 + (dayOf(days, w, a.id).band ?? 0) / 100) + o.qty * o.price * (1 + tariff)); gain = gain + v * gap; }
    const total = (here?.total ?? 0) * (a.tradeLinks?.port && w.buildings.some(b=>b.regionId===a.id && b.typeId==='harbor' && b.active) ? .6 : 1);
    const scale = cost > 0 ? Math.min(1, total / cost) : 1;
    // AI 판단용 기록: 산 주문액, 금고가 모자라 잘린 주문액, 기대 이익률 (하루 이동평균)
    const buy = cost * scale, cut = cost - buy;
    const t = a.trade;
    if (!t) a.trade = { buy, cut, margin: cost > 0 ? gain / cost : 0 };
    else {
      t.buy = t.buy * (1 - TRADE_EMA) + buy * TRADE_EMA;
      t.cut = t.cut * (1 - TRADE_EMA) + cut * TRADE_EMA;
      // 이익률은 주문이 있는 날만 따라간다
      if (cost > 0) t.margin = t.margin * (1 - TRADE_EMA) + (gain / cost) * TRADE_EMA;
    }
    if (!here) continue;
    for (const { o, ma, multiplier } of pending) {
      o.qty *= scale;
      if (o.qty <= 1e-6) continue;
      book.orders.push(o);
      if (a.tradeLinks) o.freight = 'transport';
      else book.orders.push(transportOrder(w, o.regionId, o.qty * ma.price * multiplier, payer, 'trader'));
    }
  }
}

/**
 * 무역소 금고 정산 (매일, 체결과 결제가 끝난 뒤): 금고가 상한(postCap)을 넘으면 넘는 돈을 회사로 보낸다 (그 건물 매출, 다른 건물처럼 임금·배당에 쓰인다).
 * 헐려서 레벨이 줄어도 같은 규칙으로 넘는 돈이 나간다
 */
function settlePosts(w: World, companyOf: Map<number, Company>) {
  for (const b of w.buildings) {
    if (b.typeId !== TRADING_POST) continue;
    const over = (b.cash ?? 0) - postCap(b);
    if (!(over > 0)) continue;
    b.cash = (b.cash ?? 0) - over;
    const c = companyOf.get(b.companyId);
    if (c) c.cash += over; else w.fund += over;
    b.last.revenue += over;
  }
}

// ---------------------------------------------------------------- 체결

/** 팔리지 않은 무역소 화물 중 가격 신호에 공급으로 세는 비율 (같은 화물을 매일 새 공급으로 세지 않게) */
export const STALE_SIGNAL = 0.02;

/** 한 시장의 무역소 화물 합계 (clearMarkets 안에서만) */
interface TradeAcc { mk: number; mg: MarketGood; supply: number; shippedIn: number; by: number | undefined; qs: number[]; posts: (number | undefined)[] }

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

export function clearMarkets(w: World, book: Book) {
  const days = regionDays(w);

  // 판매 제안: 건물이 어제 만든 산출(빅토리아3처럼 재고는 없다: 그날 못 판 것은 사라진다), 전날 도착한 상인 화물
  // (건물 하나는 시장마다 판매 제안을 하나만 내므로, 건물 안에서 상품을 도는 순서는 결과에 상관없다)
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
  // 무역소 화물: 시장마다 화물 순서대로 공급·도착량·출처별 공급을 더하고 (그동안 그 시장의 이 값들은 다른 데서 바뀌지 않는다),
  // 판매 제안은 시장마다 한 묶음으로 낸다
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
  // 철거 자재: 남은 양을 남은 날 수로 나눠 내놓는다 (그날 못 판 것은 사라진다)
  for (const lot of w.salvage) {
    const q = lot.q / Math.max(1, lot.days);
    lot.q -= q; lot.days -= 1;
    const mg = dayOf(days, w, lot.regionId).r.market[lot.good];
    mg.supply += q;
    addBy(mg.supplyBy, 'salvage', q);
    addLot(book, lot.regionId, lot.good, { kind: 'salvage', lot, q });
  }
  w.salvage = w.salvage.filter((l) => l.days > 0 && l.q > 1e-6);

  if (w.config.households) book.orders = book.orders.filter((o) => (o.qty = cutQty(o.qty)) > 0);
  for (const o of book.orders) {
    const mg = dayOf(days, w, o.regionId).r.market[o.good];
    mg.demand += o.qty;
    addBy(mg.demandBy, o.src, o.qty);
  }

  // 시장마다: 체결률, 판매 대금 분배, 남은 물건 처리
  const companyOf = new Map<number, Company>();
  for (const c of w.companies) if (!companyOf.has(c.id)) companyOf.set(c.id, c);
  const postOf = new Map<number, Building>();
  for (const b of w.buildings) if (b.typeId === TRADING_POST) postOf.set(b.id, b);
  const buyFill: number[] = [];
  const bids = collectBids(w, book, days);
  const freight = new Map<number, Order[]>();
  for (const order of book.orders) if (order.freight) {
    const list = freight.get(order.regionId) ?? [];
    list.push(order);
    freight.set(order.regionId, list);
  }
  /** ⑦ 더 사는 곡물의 체결률 (필요 주문이 다 찬 뒤 남는 물건 ÷ 더 사려는 양). 없는 시장은 buyFill 과 같다 */
  const extraFill: number[] = [];
  for (const r of w.regions) {
    const transport = GOOD_INDEX.transport;
    for (let slot = 0; slot < NG; slot++) {
      // Sea transport is last in GOOD_IDS. Settle both freight markets after cargo.
      const gi = !r.tradeLinks ? slot : slot === NG - 1 ? transport : slot >= transport ? slot + 1 : slot;
      const g = GOOD_IDS[gi];
      const mg = r.market[g];
      const mk = r.id * NG + gi;
      if ((gi === transport || g === 'sea_transport') && r.tradeLinks) for (const o of freight.get(r.id) ?? []) {
        if (o.freight !== g) continue;
        const q = o.bid?.filled ?? o.qty * buyFill[mkey(r.id, o.good)];
        if (!(q > 0)) continue;
        const order = transportOrder(w, r.id, q, o.payer, 'trader', o.freight);
        // 운송이 아직 없으면 모두 짐꾼이 나른다
        if (gi === transport && unknownGood(w, r, g)) { order.miss!(order.qty); continue; }
        book.orders.push(order);
        mg.demand += order.qty;
        addBy(mg.demandBy, order.src, order.qty);
        const d = dayOf(days, w, r.id);
        if (d.band !== undefined) {
          // 짐꾼 운임보다 비싸면 운송을 사지 않는 편이 낫다
          const key = `freight:${g}`;
          order.bid = { qty: order.qty, household: false, price: askPrice(d, gi, r.missed?.[key], CARTAGE_RATE * GOODS_PER_FREIGHT), filled: 0 };
          if (gi === transport) order.note = (m) => noteMiss(r.missed ??= {}, key, m);
          if (!bids.has(mk)) bids.set(mk, []);
          bids.get(mk)!.push(order.bid);
        }
      }
      const lots = book.lots.get(mk);
      let offered = 0;
      if (lots) for (const l of lots) {
        if (l.kind === 'traders') for (const q of l.qs) offered = offered + q;
        else offered = offered + l.q;
      }
      const auction = bids.get(mk);
      let sold = Math.min(mg.demand, offered);
      if (auction) {
        const result = clearAuction(auction, offered, kingdomById(w, r.kingdomId).allocationLaw!.share);
        sold = result.sold;
        mg.auction = { reference: mg.price, price: result.price, reserved: result.reserved, household: result.household };
      }
      buyFill[mk] = mg.demand > 0 ? sold / mg.demand : 1;
      // ⑦ 더 사는 곡물은 뒤 순서: 필요 주문(d0)을 먼저 채우고 남는 물건만 받는다 (전체 체결량 sold 는 같다)
      const ex = book.extra?.get(mk) ?? 0;
      if (ex > 0) {
        const d0 = Math.max(0, mg.demand - ex);
        buyFill[mk] = d0 > 0 ? Math.min(1, offered / d0) : 1;
        extraFill[mk] = clamp((offered - d0) / ex, 0, 1);
      }
      if (!lots) { mg.sold = sold; continue; }
      const sellFrac = offered > 0 ? sold / offered : 0;
      const p = mg.auction?.price ?? mg.price;
      for (const lot of lots) {
        if (lot.kind === 'traders') {
          // 판매 대금은 화물을 산 무역소 금고로 (헐렸으면 주인 없는 돈). 팔리지 않은 화물은 하루 2% 상하고 시장·무역소마다 묵은 화물 하나로 합친다.
          // CARGO_MIN 아래로 줄면 없어진다
          const unsold = new Map<number | undefined, number>();
          lot.qs.forEach((q0, i) => {
            const q = q0 * sellFrac, amt = q * p;
            const id = lot.posts[i];
            const post = id !== undefined ? postOf.get(id) : undefined;
            if (post) post.cash = (post.cash ?? 0) + amt; else w.fund += amt;
            unsold.set(id, (unsold.get(id) ?? 0) + (q0 - q));
          });
          for (const [id, u] of unsold) {
            const left = u * (1 - CARGO_DECAY);
            if (left >= CARGO_MIN) w.traders.shipments.push({ to: r.id, good: g, q: left, stale: true, ...(id !== undefined ? { post: id } : {}) });
          }
          continue;
        }
        const q = lot.q * sellFrac, amt = q * p;
        switch (lot.kind) {
          case 'bld': {
            // 그날 못 판 것은 사라진다
            lot.b.outStock[g] = 0;
            const c = companyOf.get(lot.b.companyId);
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
      mg.sold = sold;
    }
  }

  // 구매자 결제 (같은 시장 안에서 필요 주문은 같은 비율 buyFill 로 받는다. 가계의 ⑦ 추가 곡물은 아래 가계 결제에서 extraFill 로 따로 받는다)
  for (const o of book.orders) {
    const gi = GOOD_INDEX[o.good];
    const fr = buyFill[o.regionId * NG + gi] ?? 1;
    const q = o.bid?.filled ?? o.qty * fr;
    if (o.bid && o.note) o.note(1 - q / o.qty);
    if (o.miss && o.qty - q > 1e-9) o.miss(o.qty - q);
    if (q <= 0) continue;
    const d = dayOf(days, w, o.regionId);
    const cost = q * (o.bid?.price ?? d.price[gi]);
    charge(w, o.payer, cost);
    o.fill?.(q, cost);
  }
  settlePosts(w, companyOf);

  /** 왕국마다 아직 못 만드는 상품 (생활 충족률을 재는 데만 쓴다. 켜진 세계의 잠긴 상품과 같은 목록) */
  const unmade = new Map<number, GoodId[]>();
  const unmadeIn = (k: number): GoodId[] => {
    let l = unmade.get(k);
    if (!l) { const gov = kingdomById(w, k).governmentId; unmade.set(k, (l = lockedGoodsFor(w.companies.find((c) => c.id === gov)?.research.known ?? [], true))); }
    return l;
  };
  // 가계: 결제, 충족률, 부 단계
  for (const plan of book.plans) {
    const p = plan.pop;
    const d = dayOf(days, w, p.regionId);
    const r = d.r;
    const hh = r.households[p.prof];
    const base = r.id * NG;
    let got = plan.inKindValue, spent = 0;
    /** 오늘 쓴 물건: 산 것 + 현물 (GOOD_IDS 순서) */
    const used = GOOD_IDS.map((g) => p.inKind[g] ?? 0);
    for (let i = 0; i < NG; i++) {
      const want = plan.goods[i];
      if (want <= 0) continue;
      const ex = i === GRAIN_I ? plan.extraGrain : 0;
      const q = plan.bids ? (plan.bids[i]?.filled ?? 0) + (ex ? plan.surplusBid?.filled ?? 0 : 0)
        : ex > 0 ? (want - ex) * (buyFill[base + i] ?? 1) + ex * (extraFill[base + i] ?? 1) : want * (buyFill[base + i] ?? 1);
      const cost = q * (plan.bids ? plan.ask[i] : d.price[i]);
      spent += cost;
      got += q * d.price[i];
      used[i] += q;
      if (hh) { const g = GOOD_IDS[i]; hh.consumed[g] = (hh.consumed[g] ?? 0) + q; }
    }
    if (plan.bids) {
      const missed: GoodBag = {};
      for (let i = 0; i < NG; i++) { 
        // 싸서 더 사려던 곡물도 못 사면 못 산 것으로 센다
        const b = plan.bids[i], more = i === GRAIN_I ? plan.surplusBid : undefined;
        const want = (b?.qty ?? 0) + (more?.qty ?? 0);
        if (!(want > 0)) continue;
        const part = 1 - ((b?.filled ?? 0) + (more?.filled ?? 0)) / want;
        // 새 가계는 다 산 상품도 0으로 적어, 주문하지 않은 상품과 구별한다
        if (plan.life) missed[GOOD_IDS[i]] = part > 1e-3 ? part : 0; else noteMiss(missed, GOOD_IDS[i], part);
      }
      p.missed = missed;
    }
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
      if (hh) for (const g in p.inKind) hh.consumed[g as GoodId] = (hh.consumed[g as GoodId] ?? 0) + (p.inKind[g as GoodId] ?? 0);
      continue;
    }
    investSurplus(w, p, plan.basketCost - plan.inKindValue);
    if (hh) for (const g in p.inKind) hh.consumed[g as GoodId] = (hh.consumed[g as GoodId] ?? 0) + (p.inKind[g as GoodId] ?? 0);
    p.fulfillment = plan.basketCost > 0 ? Math.min(1, got / plan.basketCost) : 1;
    let fed = plan.foodInKind;
    for (const f of plan.foodBuy) {
      const b = plan.bids?.[f.gi];
      fed += (f.qty * (b ? b.filled / b.qty : buyFill[base + f.gi] ?? 1)) / f.units;
    }
    p.food = plan.foodNeed > 0 ? Math.min(1, fed / plan.foodNeed) : 1;
    p.living = livingOf(p.size, used, unmadeIn(r.kingdomId));
    // ⑦ 더 먹은 곡물 (체결된 만큼) ÷ 기준. 끔이면 칸을 만들지 않는다
    if (TUNE.grainSurplusCap > 0) p.foodSurplus = plan.grainBase > 0 ? (plan.surplusBid?.filled ?? plan.extraGrain * (extraFill[base + GRAIN_I] ?? 1)) / plan.grainBase : 0;
    updateWealth(p, d, plan);
  }
}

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
function investSurplus(w: World, p: Pop, cashCost: number) {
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
function buyFinanceUnits(w: World, p: Pop, over: number) {
  const f = financeOf(w, p.regionId);
  if (!f || treasuryOver(w, f)) return;
  p.savings -= over;
  toTreasury(f, over, 'units');
  addFund(p, f.id, over / Math.max(0.01, f.nav ?? 1));
  flow(`fbuy.${isNoble(p.prof) ? 'noble' : 'other'}.${kingdomOf(w, f.regionId)}`, over);
}

/**
 * 귀족의 남는 현금 (저택 지분 TUNE.manorShares, AI 판단): 현금이 생활비·세금 cashBufferDays 일치보다 모자라면 저택 지분을 판다 (finance.ts sellManorUnits).
 * 넘으면 넘는 돈의 INVEST_RATE 로, 지분 수익률(finance.ts choiceYield: 받은 배당 이동평균 ÷ 지분 값 (부재 지주 몫이 오간 뒤), TUNE.nobleChoice 1 이면 새 돈의 기대 수익률 ownerViews)이
 * 가장 높은 곳의 지분을 산다: 금고가 목표(treasuryTarget)에 못 미친 저택 (TUNE.manorBuyScope 범위: 어느 지역·왕국이든 / 같은 왕국 / 자기 지역, 목표까지 남은 만큼만), 또는 (투자법이 허용하면) 자기 지역 금융가.
 * 같은 수익률이면 자기 지역 저택, 그다음 id 가 작은 저택. 저택은 금고 목표를 넘겨 새 지분을 팔지 않는다 (넘는 금고는 돌려주므로, 넘겨 팔면 산 돈이 바로 되돌아와 돈다).
 * TUNE.manorSellCap > 0: 저택 하나가 하루에 파는 새 지분은 받은 배당·지대 이동평균(하루) × 그 값까지 (manorRoom)
 */
function nobleInvest(w: World, p: Pop, daily: number, financeOk: boolean) {
  const gap = daily * TUNE.cashBufferDays - p.savings;
  if (gap > 0) { sellManorUnits(w, p, gap); return; }
  buyNobleUnits(w, p, -gap * INVEST_RATE, financeOk);
}

function buyNobleUnits(w: World, p: Pop, over: number, financeOk: boolean) {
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

/** 그 부 단계의 하루 소비 묶음 비용 (지역 가격 기준) */
export function basketCostAt(r: Region, size: number, wealth: number): number {
  const units = size * CONSUMPTION_PER_CAPITA;
  const need = needsAt(wealth, r.lockedGoods);
  let v = 0;
  for (const n of NEEDS) {
    const per = need[n.id];
    if (!per) continue;
    for (const opt of needSplit(r, n.id, wealth)) v += per * units * opt.units * (opt.good === 'grain' ? grainEatMult(r.market.grain.price) : 1) * opt.share * r.market[opt.good].price;
  }
  return v;
}

/**
 * 필요 하나(units 단위)를 가진 현물로 채운다. 가계 주문(collectOrders)과 소작농 판매(useOwnKind)가 같이 쓰는 규칙:
 * 선택지 순서로, 상품마다 그 상품이 채울 수 있는 최대 비중(rawMax)까지만 쓴다.
 * left(GOOD_IDS 순서 수량)에서 쓴 만큼 빼고, 현물로 못 채운 필요 단위를 돌려준다
 */
function useKind(n: NeedDef, units: number, wealth: number, left: number[], gm = 1): number {
  const total = units;
  for (const opt of n.options) {
    const i = GOOD_INDEX[opt.good];
    const a = left[i];
    if (a <= 0 || units <= 0) continue;
    // ③ 곡물 1개가 채우는 식량 (grainEatMult, 끔이면 gm = 1)
    const ou = opt.good === 'grain' ? opt.units * gm : opt.units;
    const use = Math.min(units, a / ou, rawMax(opt.max, wealth) * total);
    left[i] = a - use * ou;
    units -= use;
  }
  return units;
}

/** size 명, 부 wealth 인 pop 이 현물 left(GOOD_IDS 순서) 로 오늘 필요를 채우고 남는 양 (left 를 그 양으로 바꿔 돌려준다) */
function useOwnKind(size: number, wealth: number, left: number[], gm = 1, locked?: readonly GoodId[]): number[] {
  const units0 = size * CONSUMPTION_PER_CAPITA;
  const need = needsAt(wealth, locked);
  for (const n of NEEDS) {
    const per = need[n.id];
    if (per) useKind(n, per * units0, wealth, left, gm);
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
function updateWealth(p: Pop, rd: RegionDay, plan: PopPlan) {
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
