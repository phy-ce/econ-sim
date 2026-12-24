// 규칙 사전의 셈: 항목마다 값(params), 예시(example), 지금 게임의 값(live)을 낸다.
// 글(제목·규칙·공식·이름표)은 packages/sim/text/encyclopedia.ko.json, encyclopedia.en.json 에 항목 id 로 있다.
// 이 파일은 글을 읽어 오지 않는다. 화면이 보고 있는 언어의 글만 받아 encyclopediaBook(글, 언어)로 합친다.
//
// 지키는 것:
// - 숫자는 옮겨 적지 않는다. params 는 코드의 상수(TUNE, data.ts 상수, 각 파일의 export const)를 읽는 함수다.
//   글의 {0}, {1} … 은 params 순서대로 채운다 (순서를 바꾸면 글도 고친다).
// - 예시(example)는 실제 sim 함수를 불러 계산한다 (priceFormula, collectionRatio, switchShare …).
// - live 는 돌고 있는 World 에서 지금 값을 읽는다. 세계를 바꾸지 않는다.
// - test/core/encyclopedia.test.ts 가 두 언어의 글과 코드가 맞는지, 모든 함수가 도는지, id·related 가 맞는지,
//   DESIGN.md 의 모든 절과 TUNE 의 모든 키가 어느 항목에 실렸는지 확인한다. 규칙을 바꾸면 여기와 글 파일 둘을 같이 고친다.

import {
  BUILDING_BY_ID, BUILDING_TYPES, CLASS_DEFS, CONSUMPTION_PER_CAPITA, DEPENDENT_CONSUMPTION, GOODS, GOOD_IDS,
  HARVEST_KINDS, HARVEST_MAX_SEASONS, HARVEST_SEASON_DAYS, HARVEST_SPREAD, HARVEST_STEP, LAW_TECH, MAX_POINTS_PER_LEVEL_DAY, NEEDS, OWNERSHIP_SEATS,
REGIONS, ATLAS_REGIONS, EXPANDED_REGIONS, STEP_PROFIT_MULT, BUILD_POINT_FACTOR, INDUSTRIES, INDUSTRY_SKILL_TOL, INDUSTRY_UPPER_INPUT_TOL, industryOf, SKILL_DEFS, SUBSISTENCE, tenantIncomeAtBase, tenantYield, TAX_PEOPLE_PER_LEVEL, TECHS, TECH_BY_ID, TECH_COST, TICKS_PER_WEEK, TICKS_PER_YEAR,
  GATED_GOODS, NEED_LUXURY_FROM, NEED_STANDARD_FROM, PLOT_JITTER, TIER_JITTER, TUNE, WORKFORCE_RATIO, getMethod, goodTechs, needsAt, rawMax, regionPerk, scaleBonus,
  buildPointsOf, TRADING_POST, TRADE_STEP_MULT, TRADE_ESCROW_SHARE, tradeReserveOf,
} from './data';
import { CARTAGE_RATE, RAIL_RATE, collectionRatio, companyById, efficiencyParts, popSol, FLOW_ZERO, priceFormula, regionById, sellThrough, shippingRate, staffing, wagesAt } from './economy';
import { BASE_CREDIT, STATE_CREDIT_GDP, creditLimit, kingdomGdp, moneyIdentity, netMinted, totalMoney } from './money';
import { holdingsOf, levelOwnersOf, isOwnerBuilding, shareWage } from './ownership';
import { constructionEstimate, officeMargin } from './construction';
import { harvestCondition, harvestFactor, quakeLabel, quakeLostCells, knownVeins, landFree, landUsed } from './land';
import { GROWTH_BASE, GROWTH_HUNGER, GROWTH_LIVING, yearlyGrowth } from './household';
import { borderCost, kingdomById, DEFAULT_TARIFF } from './kingdoms';
import { FLOW_EMA, PRICE_MAX, PRICE_MIN, PRICE_SPEED, SAVINGS_DRAW, STALE_SIGNAL } from './market';
import { SUBSTITUTION_EXP, basketCostAt, needSharesAt } from './needs';
import { harvestShares, splitHarvest, tenantIncomePerWorker, tenantSlackMult } from './harvest';
import { INVEST_RATE, manorNeed } from './invest';
import { CARGO_DECAY, CARGO_MIN, SHIP_RATE } from './trade';
import {
  BASIC_SEAT_SHARE, BASIC_YEARS, GENERATION_LOSS, HIGHER_YEARS, schooling, QUAL_DECAY, QUAL_FACTOR, QUAL_FROM, QUAL_RATE,
  workforce,
} from './pops';
import { HIRE_RATE, MARKET_WAGE_RANGE, MIGRATE_FULL, MIGRATE_MAX, MIGRATE_START, UNPAID_QUIT, WAGE_AVG_DAYS, subsistenceWage, switchShare } from './labor';
import { CREW_RATE, EXP_GAIN, MIN_UTILIZATION, RAISE_FILL, officeLoad } from './production';
import { DAILY_INTEREST, KEEP_SHARE, MINT_BASE, MINT_RATE, kingdomSchooled, researchPoints, adminCapacityOf, taxCapacity, taxRates } from './finance';
import { TREASURY_RELEASE, RESERVE_SHARE, reserveCap, weeklyOutputValue, RENT_ASSET_WEEKS } from './owners';
import { CHUNKS, INPUT_SUPPLY_MIN, MIXED_LEVELS, STARVE_FILL, OFFICE_BLOCK, OFFICE_GROWTH, STAFFING_HORIZON, SWITCH_COOLDOWN, SWITCH_GAIN, SWITCH_FLOOR, ADMIN_SWITCH_GAIN, RAMP_WEEKS, RESTART_MARGIN, RESTART_UTILIZATION } from './ai';
import { AI_JITTER, RESERVE_STREAK, TRIAL_PRICE } from './aiBuild';
import { LAW_COOLDOWN, LAW_SWITCH, WELFARE_COOLDOWN, WELFARE_SWITCH, ADMIN_STAFFED, PREMIUM_MAX, PREMIUM_STEP, STATE_HIRE_PULL } from './aiPolicy';
import { budgetPreview } from './budget';
import { ownershipAssets } from './policy';
import { welfareCapDaily, welfareIncome, welfareTarget, welfareWeekly } from './welfare';
import {
  DEFAULT_VOTING_LAW, IG_APPROVAL_CAP, IG_CHANGE_CAP, IG_CHANGE_DAYS, IG_CHANGE_STEPS, IG_FUND_MAX, IG_FUND_WEIGHT, IG_SCHOOLED_MIN, IG_SCHOOLED_WEIGHT, IG_MARGINAL,
  IG_MOOD_AT, IG_POWERFUL, IG_SOL_CAP, IG_SOL_PER, IG_STANCE_CAP, LAW_CROWN_PER_STEP, LAW_OPPOSE_MULT, VOTE_MOD, VOTING_LAWS, VOTING_NAMES, interestGroups, lawChance,
} from './interestGroups';
import { MAX_CONCURRENT_CONSTRUCTIONS, MAX_LEVELS_PER_PROJECT } from './commands';
import { START_CASH, START_FIRM_CASH, START_OFFICE_LEVELS, START_SCHOOL_LEVELS, START_TECHS, START_TRADE_LEVELS, createWorld } from './world';
import { warmUp } from './tick';
import { regionNameEn } from './i18n';
import { bidFactor, clearAuction } from './allocation';
import { BUDGET_STEPS, DEFAULT_ALLOCATION, DEFAULT_PRICE_BAND, POP_CLASSES, SKILLS, wealthOf } from './types';
import type { Building, Company, GoodId, Kingdom, PopClass, Region, Skill, World } from './types';

// ---------------------------------------------------------------- 타입

export type EncLang = 'ko' | 'en';
/** 상품·건물·지역처럼 게임 자료에 있는 이름 */
interface L10n { ko: string; en: string }
/** 이름표: 글 파일 labels 의 키, 자료의 이름, 또는 {0} 자리에 이름을 넣는 글 */
type EncLabel = string | L10n | { key: string; names: EncLabel[] };
/** 화면이 숫자를 쓰는 법: florin 플로린, pct 비율(×100 %), x 배율, day 일, week 주, people 명, pt 포인트, level 레벨, good 개 */
export type EncUnit = 'florin' | 'pct' | 'x' | 'day' | 'week' | 'people' | 'pt' | 'level' | 'good' | '';
// L 은 이름표의 꼴: 아래 셈에서는 EncLabel, encyclopediaBook 이 합친 뒤에는 그 언어의 글
export interface EncRow<L = string> { label: L; value: number | string; unit?: EncUnit }
interface EncParam<L = string> { label: L; value: () => number | string; unit?: EncUnit }
export interface EncExample<L = string> { inputs: EncRow<L>[]; steps: EncRow<L>[]; result: EncRow<L>[] }
export interface EncBar<L = string> { label: L; value: number; max?: number; unit?: EncUnit }
export interface EncLiveView<L = string> { rows?: EncRow<L>[]; bars?: EncBar<L>[] }
/** live 가 독자에게 고르게 하는 것 */
type EncPick = 'region' | 'good' | 'kingdom' | 'building';
export interface EncCtx { regionId: number; good: GoodId; kingdomId: number; building: string }
export interface EncLive<L = string> { pick: EncPick[]; run: (w: World, ctx: EncCtx) => EncLiveView<L> }

/** 글이 없는 항목 */
interface EncRule<L = EncLabel> {
  id: string;
  category: string;
  params: EncParam<L>[];
  example?: () => EncExample<L>;
  live?: EncLive<L>;
  related: string[];
  /** 게임에서 이 규칙이 보이는 창 (SEEN_IN) */
  seenIn: string[];
  /** 규칙이 있는 sim 파일 (관리자용) */
  source: string[];
  /** docs/DESIGN.md 의 절 번호 (DESIGN_SECTIONS 키) */
  design: string[];
}

/** 글 파일 하나 (text/encyclopedia.<언어>.json) */
export interface EncText {
  /** 분류 id → 이름 (ENC_CATEGORIES) */
  categories: Record<string, string>;
  /** 게임 창 → 이름 (SEEN_IN) */
  seenIn: Record<string, string>;
  /** 항목 id → 글. rule 은 한 줄 규칙, formula 는 짧은 공식 (둘 다 {n} 은 params[n]), labels 는 값·예시·live 의 이름표 */
  entries: Record<string, { title: string; rule: string; formula?: string; labels?: Record<string, string> }>;
}

/** 글까지 합친 항목 (한 언어) */
export interface EncEntry extends EncRule<string> { title: string; rule: string; formula?: string }
export interface EncBook {
  categories: { id: string; title: string }[];
  seenIn: Record<string, string>;
  entries: EncEntry[];
  byId: Record<string, EncEntry>;
}

// ---------------------------------------------------------------- 도우미

const t = (ko: string, en: string | undefined): L10n => ({ ko, en: en ?? ko });
const label = (key: string, ...names: EncLabel[]): EncLabel => ({ key, names });
const p = (name: EncLabel, value: () => number | string, unit: EncUnit = ''): EncParam<EncLabel> => ({ label: name, value, unit });
const row = (name: EncLabel, value: number | string, unit: EncUnit = ''): EncRow<EncLabel> => ({ label: name, value, unit });
/** 법을 여는 기술 이름 (LAW_TECH) */
const lawTech = (law: keyof typeof LAW_TECH): string => { const id = LAW_TECH[law]; return id ? TECH_BY_ID[id]?.name ?? id : '-'; };
const bar = (name: EncLabel, value: number, unit: EncUnit = '', max?: number): EncBar<EncLabel> => ({ label: name, value, unit, max });
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

type TuneKey = keyof typeof TUNE;
/** 항목에 실린 TUNE 키 (시험이 모든 키가 실렸는지 본다) */
export const TUNE_DOCUMENTED = new Set<TuneKey>();
/** 비교 실행용 손잡이: 기본값이 기능을 끄고 있어 규칙이 아니다 */
export const TUNE_EXPERIMENTAL: TuneKey[] = ['needMul', 'crownGdpReserve'];

function showTune(v: unknown): number | string {
  if (typeof v === 'number') return Number.isFinite(v) ? v : '∞';
  if (Array.isArray(v)) return v.join(' / ');
  if (v && typeof v === 'object') return Object.entries(v as Record<string, number>).map(([k, x]) => `${k} ${x}`).join(' / ');
  return String(v);
}
/** TUNE 값을 읽는 조정값 줄. 이름표 키는 TUNE 키와 같다 */
function tune(key: TuneKey, unit: EncUnit = ''): EncParam<EncLabel> {
  TUNE_DOCUMENTED.add(key);
  return { label: key, value: () => showTune(TUNE[key]), unit };
}

const regionOf = (w: World, ctx: EncCtx): Region => w.regions.find((r) => r.id === ctx.regionId) ?? w.regions[0];
const kingdomOfCtx = (w: World, ctx: EncCtx): Kingdom => w.kingdoms.find((k) => k.id === ctx.kingdomId) ?? w.kingdoms[0];
const govOf = (w: World, k: Kingdom): Company | undefined => companyById(w, k.governmentId);
const regionLabel = (r: Region): L10n => t(r.name, regionNameEn(r.id));
const goodLabel = (g: GoodId): L10n => t(GOODS[g].name, GOODS[g].nameEn ?? g);
const classLabel = (c: PopClass): L10n => t(CLASS_DEFS[c].name, CLASS_DEFS[c].nameEn ?? c);
const buildingLabel = (typeId: string): L10n => t(BUILDING_BY_ID[typeId].name, BUILDING_BY_ID[typeId].nameEn ?? typeId);
const regionPeople = (w: World, regionId: number) => w.pops.reduce((a, x) => a + (x.regionId === regionId ? x.size : 0), 0);
const kingdomPeople = (w: World, kid: number) => w.pops.reduce((a, x) => a + (regionById(w, x.regionId).kingdomId === kid ? x.size : 0), 0);
const buildingsIn = (w: World, regionId: number) => w.buildings.filter((b) => b.regionId === regionId);
const tenantBuilding = (w: World, regionId: number) => w.buildings.find((b) => b.regionId === regionId && b.typeId === 'subsistence');

/** 산업 유형의 기본 방식 원료/매출 범위 (예: "45~55%") */
function shareRange(id: keyof typeof INDUSTRIES): string {
  const [lo, hi] = INDUSTRIES[id].inputShare;
  return `${Math.round(lo * 100)}~${Math.round(hi * 100)}%`;
}

/** 방식 1레벨, 기본가·기본 임금의 하루 매출·원료·임금·이익률 (methods_audit 와 같은 셈) */
export function methodMarginAtBase(typeId: string, methodId: string) {
  const m = getMethod(typeId, methodId);
  let wage = 0, input = 0, revenue = 0;
  for (const [s, n] of Object.entries(m.workers) as [Skill, number][]) wage += n * SKILL_DEFS[s].baseWage;
  for (const [g, q] of Object.entries(m.inputs) as [GoodId, number][]) input += q * GOODS[g].basePrice;
  for (const [g, q] of Object.entries(m.outputs) as [GoodId, number][]) revenue += q * GOODS[g].basePrice;
  return { wage, input, revenue, profit: revenue - wage - input, margin: revenue > 0 ? (revenue - wage - input) / revenue : 0 };
}

let exWorld: World | null = null;
/** 예시용 고정 세계 (시드 1, 첫날). 예시는 이 세계를 읽기만 한다 */
export function exampleWorld(): World {
  return (exWorld ??= TUNE.warmupDays > 0 ? warmUp(createWorld(1), TUNE.warmupDays) : createWorld(1));
}

// ---------------------------------------------------------------- 분류·창·DESIGN 절

export const ENC_CATEGORIES = ['basics', 'market', 'production', 'construction', 'labour', 'people', 'tenants', 'ownership', 'state', 'ai'];

/** 게임 창 (seenIn 키) */
export const SEEN_IN = ['map', 'region', 'market', 'resource', 'pops', 'workforce', 'company', 'finance', 'alerts', 'charts'];

/** docs/DESIGN.md 의 번호 붙은 절 (번호 → 제목 앞부분). 시험이 DESIGN.md 와 맞춰 본다 */
export const DESIGN_SECTIONS: Record<string, string> = {
  '1': '한눈에 보기',
  '2': '하루·주 순서',
  '3': '인구',
  '3.1': 'pop과 노동 인구',
  '3.2': '직종 8개',
  '3.3': '교육과 자격',
  '3.4': '인구 증감',
  '3.5': '이주',
  '4': '소작지와 지대·토지세',
  '5': '필요와 소비',
  '6': '시장과 가격',
  '7': '생산·고용·임금',
  '7.1': '생산',
  '7.2': '고용',
  '7.3': '임금',
  '7.4': '기상 조건',
  '7.5': '산림과 광맥',
  '8': '건설과 철거',
  '9': '재정',
  '9.1': '세법과 세금',
  '9.2': '예산',
  '9.3': '배당·소유 건물 금고',
  '9.4': '국채·주조',
  '9.5': '복지',
  '9.6': '이익집단',
  '10': 'AI 판단 요약',
  '11': '주요 조정값',
};

// ---------------------------------------------------------------- 항목

export const ENCYCLOPEDIA: EncRule[] = [
  // ================================================================ 기본
  {
    id: 'time-money', category: 'basics',
    params: [p('week', () => TICKS_PER_WEEK, 'day'), p('year', () => TICKS_PER_YEAR, 'day')],
    live: { pick: [], run: (w) => ({ rows: [row('day', w.tick, 'day'), row('year2', Math.floor(w.tick / TICKS_PER_YEAR) + 1), row('moneyOnTheContinent', r2(totalMoney(w)), 'florin')] }) },
    related: ['day-order', 'money-conservation'], seenIn: ['map'], source: ['data.ts', 'tick.ts'], design: ['1'],
  },
  {
    id: 'regions-kingdoms', category: 'basics',
    params: [p('classicRegions', () => REGIONS.length), p('kingdoms', () => exampleWorld().kingdoms.length), p('expandedRegions', () => EXPANDED_REGIONS.length)],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => bar(t(`${r.name} · ${kingdomById(w, r.kingdomId).name}`, `${regionNameEn(r.id)} · ${kingdomById(w, r.kingdomId).nameEn}`), Math.round(regionPeople(w, r.id)), 'people')),
      }),
    },
    related: ['start-state', 'pops'], seenIn: ['map', 'region'], source: ['world.ts', 'data.ts'], design: ['1'],
  },
  {
    id: 'start-state', category: 'basics',
    params: [
      p('tierJitter', () => TIER_JITTER, 'pct'), p('privateStartCash', () => START_CASH, 'florin'),
      p('startingTradingPostPerKingdom', () => START_TRADE_LEVELS, 'level'),
      p('plotJitter', () => PLOT_JITTER, 'pct'),
      tune('warmupDays', 'day'),
      tune('startTreasuryWeeks', 'week'),
      p('startingConstructionOffice', () => START_OFFICE_LEVELS, 'level'),
      p('startingSchoolPerCrownCapital', () => START_SCHOOL_LEVELS, 'level'),
      p('startingTechs', () => START_TECHS.join(', ')),
      tune('startLumber', 'level'), tune('startFiber', 'level'),
      tune('startWorkshop', 'level'),
      tune('startPopScale', 'x'),
      tune('startPopLand'),
    ],
    example: () => {
      const def = REGIONS[3], plots = (s: number) => Math.round((def.plot * (1 + s * PLOT_JITTER)) / 10) * 10;
      return {
        inputs: [row(label('plots', t(def.name, def.nameEn)), def.plot, 'level'), row('plotJitter', PLOT_JITTER, 'pct')],
        steps: [row('lowest', plots(-1), 'level'), row('highest', plots(1), 'level')],
        result: [row('rangeAcrossSeeds', `${plots(-1)}–${plots(1)}`, 'level')],
      };
    },
    live: { pick: [], run: (w) => ({ rows: w.regions.map((r) => ({ label: regionLabel(r), value: `T${r.tier ?? '-'} · ${Math.round(regionPeople(w, r.id)).toLocaleString()}` })) }) },
    related: ['regions-kingdoms', 'tenant-farms', 'treasury', 'start-wealth'], seenIn: ['map', 'region'], source: ['world.ts', 'data.ts', 'tick.ts warmUp'], design: ['1'],
  },
  {
    id: 'day-order', category: 'basics',
    params: [p('weeklyStepInterval', () => TICKS_PER_WEEK, 'day')],
    related: ['time-money', 'rounding', 'clearing'], seenIn: [], source: ['tick.ts'], design: ['2'],
  },
  {
    id: 'rounding', category: 'basics',
    params: [p('smallestShownUnit', () => 0.01)],
    related: ['money-conservation', 'idle-market'], seenIn: [], source: ['round.ts', 'economy.ts'], design: ['2'],
  },
  {
    id: 'money-conservation', category: 'basics',
    params: [],
    live: {
      pick: [], run: (w) => ({
        rows: [row('moneyOnTheContinent', r2(totalMoney(w)), 'florin'), row('netCreatedByStates', r2(netMinted(w)), 'florin'),
          row('conservedQuantity', r2(moneyIdentity(w)), 'florin'), row('ownerlessFund', r2(w.fund), 'florin')],
      }),
    },
    related: ['mint', 'banking', 'rounding'], seenIn: ['finance'], source: ['money.ts moneyIdentity', 'round.ts'], design: ['9.4', '2'],
  },

  // ================================================================ 시장
  {
    id: 'goods', category: 'market',
    params: [p('goods', () => GOOD_IDS.length), ...GOOD_IDS.map((g) => p(t(GOODS[g].name, GOODS[g].nameEn ?? g), () => GOODS[g].basePrice, 'florin'))],
    live: { pick: ['region'], run: (w, ctx) => { const r = regionOf(w, ctx); return { bars: GOOD_IDS.map((g) => bar(goodLabel(g), r2(r.market[g].price / GOODS[g].basePrice), 'x', PRICE_MAX)) }; } },
    related: ['price-formula', 'needs'], seenIn: ['market', 'resource'], source: ['data.ts GOODS'], design: ['6'],
  },
  {
    id: 'clearing', category: 'market',
    params: [],
    example: () => ({
      inputs: [row('demand', 120, 'good'), row('supply', 100, 'good')],
      steps: [row('volume', 100, 'good'), row('sellerFill', 1, 'pct'), row('buyerFill', r4(100 / 120), 'pct')],
      result: [row('unmetDemand', 20, 'good')],
    }),
    live: {
      pick: ['region', 'good'], run: (w, ctx) => {
        const mg = regionOf(w, ctx).market[ctx.good];
        return { rows: [row('demandToday', r2(mg.demand), 'good'), row('supplyToday', r2(mg.supply), 'good'), row('sold', r2(mg.sold), 'good'), row('price', mg.price, 'florin')] };
      },
    },
    related: ['price-formula', 'trade', 'day-order', 'surplus-food'], seenIn: ['market', 'resource'], source: ['market.ts clearMarkets'], design: ['6'],
  },
  {
    id: 'bidding', category: 'market',
    params: [p('defaultHouseholdShare', () => DEFAULT_ALLOCATION.share / 100, 'pct'), p('defaultPriceBand', () => DEFAULT_PRICE_BAND / 100, 'pct')],
    example: () => {
      const home = { qty: 60, price: 2 * bidFactor(0.5, 0, DEFAULT_PRICE_BAND), household: true, filled: 0 };
      const mill = { qty: 60, price: 2, household: false, filled: 0 };
      const result = clearAuction([home, mill], 100, DEFAULT_ALLOCATION.share);
      return {
        inputs: [row('supply', 100, 'good'), row('yesterdayPrice', 2, 'florin'), row('householdMissYesterday', 0.5, 'pct')],
        steps: [row('householdBid', r2(home.price), 'florin'), row('householdsBuy', home.filled, 'good'), row('factoryBuys', mill.filled, 'good')],
        result: [row('priceToday', r2(result.price), 'florin')],
      };
    },
    related: ['clearing', 'price-formula', 'surplus-food'], seenIn: ['market'], source: ['allocation.ts clearAuction', 'market.ts askPrice'], design: ['6'],
  },
  {
    id: 'price-formula', category: 'market',
    params: [
      p('tiltFactor', () => r2(priceFormula('grain', 2, 1) / GOODS.grain.basePrice - 1)),
      p('dailyApproach', () => PRICE_SPEED, 'pct'), p('floor', () => PRICE_MIN, 'x'), p('ceiling', () => PRICE_MAX, 'x'),
      p('demandSupplyEmaDaily', () => FLOW_EMA, 'pct'),
    ],
    example: () => {
      const D = 120, S = 100, base = GOODS.grain.basePrice, target = priceFormula('grain', D, S);
      return {
        inputs: [row('good', GOODS.grain.name), row('basePrice', base, 'florin'), row('demandEma', D, 'good'), row('supplyEma', S, 'good')],
        steps: [row('tilt120100100', 0.2), row('target', r2(target), 'florin'), row('oneDaysMoveFromBase', r2((target - base) * PRICE_SPEED), 'florin')],
        result: [row('priceformulaGrain120100', r2(target), 'florin')],
      };
    },
    live: {
      pick: ['region', 'good'], run: (w, ctx) => {
        const mg = regionOf(w, ctx).market[ctx.good], base = GOODS[ctx.good].basePrice;
        const target = priceFormula(ctx.good, mg.demandEma, mg.supplyEma);
        return {
          rows: [row('demandEma', mg.demandEma, 'good'), row('supplyEma', mg.supplyEma, 'good'), row('target', r2(target), 'florin'), row('price', mg.price, 'florin')],
          bars: [bar('floor', r2(base * PRICE_MIN), 'florin', base * PRICE_MAX), bar('base', base, 'florin', base * PRICE_MAX), bar('price', mg.price, 'florin', base * PRICE_MAX), bar('target', r2(target), 'florin', base * PRICE_MAX)],
        };
      },
    },
    related: ['clearing', 'idle-market', 'ai-outlook'], seenIn: ['market', 'resource'], source: ['economy.ts priceFormula', 'market.ts updatePrices'], design: ['6'],
  },
  {
    id: 'idle-market', category: 'market',
    params: [p('emaDailyWeight', () => FLOW_EMA, 'pct'), p('nearZero', () => FLOW_ZERO.toExponential(), 'good')],
    related: ['price-formula', 'rounding'], seenIn: ['market'], source: ['market.ts updatePrices'], design: ['6', '2'],
  },
  {
    id: 'trade', category: 'market',
    params: [p('flowMultiplePer1Gap', () => SHIP_RATE), p('cargoSpoilageDaily', () => CARGO_DECAY, 'pct'), p('staleCargoSignal', () => STALE_SIGNAL, 'pct'), p('smallestKeptCargo', () => CARGO_MIN, 'good')],
    live: {
      pick: ['good'], run: (w, ctx) => ({ bars: w.regions.map((r) => bar(regionLabel(r), r.market[ctx.good].price, 'florin', GOODS[ctx.good].basePrice * PRICE_MAX)), rows: w.regions.map((r) => row(t(r.name, regionNameEn(r.id)), `+${r2(r.market[ctx.good].shippedIn)} / −${r2(r.market[ctx.good].shippedOut)}`)) }),
    },
    related: ['trading-post', 'freight', 'tariff', 'clearing'], seenIn: ['market', 'resource'], source: ['trade.ts addTraderOrders'], design: ['6'],
  },
  {
    id: 'trading-post', category: 'market',
    params: [tune('tradeReserve', 'florin'), p('perStepMultiple', () => TRADE_STEP_MULT, 'x'), p('lockedAtConstructionOfReserve', () => TRADE_ESCROW_SHARE, 'pct'), p('constructionPointsPerLevel', () => buildPointsOf(TRADING_POST), 'pt')],
    example: () => ({
      inputs: [row('levels', 2, 'level'), row('methodStepLedgerFirm', 1)],
      steps: [row('reservePerLevel', r2(tradeReserveOf('trade_ledger')), 'florin')],
      result: [row('vaultCap', r2(2 * tradeReserveOf('trade_ledger')), 'florin')],
    }),
    live: { pick: [], run: (w) => ({ rows: w.buildings.filter((b) => b.typeId === TRADING_POST).map((b) => row(t(`${regionById(w, b.regionId).name} ${BUILDING_BY_ID[b.typeId].name}`, `${regionNameEn(b.regionId)} ${BUILDING_BY_ID[b.typeId].nameEn}`), `${r2(b.cash ?? 0)} / ${r2(b.level * tradeReserveOf(b.methodId))}`)) }) },
    related: ['trade', 'dividends', 'ai-construction'], seenIn: ['market', 'company'], source: ['data.ts tradeReserveOf', 'trade.ts settlePosts', 'commands.ts startConstruction', 'production.ts progressDemolition'], design: ['6', '8'],
  },
  {
    id: 'freight', category: 'market',
    params: [p('cartersRate', () => RAIL_RATE, 'pct'), p('porterRate', () => CARTAGE_RATE, 'pct')],
    example: () => ({
      inputs: [row('transportSupplyDemand', 0.5, 'pct'), row('transportPriceBase', 1, 'x')],
      steps: [row('railShare', r2(0.5 * RAIL_RATE), 'pct'), row('porterShare', r2(0.5 * CARTAGE_RATE), 'pct')],
      result: [row('freightRate', r4(0.5 * RAIL_RATE + 0.5 * CARTAGE_RATE), 'pct')],
    }),
    live: { pick: [], run: (w) => ({ bars: w.regions.map((r) => bar(regionLabel(r), r4(shippingRate(w, r.id)), 'pct', CARTAGE_RATE)) }) },
    related: ['trade', 'tariff'], seenIn: ['market'], source: ['economy.ts shippingRate'], design: ['6'],
  },
  {
    id: 'tariff', category: 'market',
    params: [p('defaultTariff', () => DEFAULT_TARIFF, 'pct')],
    live: {
      pick: ['region', 'good'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { rows: r.neighbors.map((n) => row(t(`${r.name} → ${regionById(w, n).name}`, `${regionNameEn(r.id)} → ${regionNameEn(n)}`), borderCost(w, r.id, n, ctx.good), 'pct')) };
      },
    },
    related: ['trade', 'freight', 'tax-laws'], seenIn: ['finance', 'market'], source: ['kingdoms.ts borderDuties'], design: ['6'],
  },

  // ================================================================ 생산
  {
    id: 'production', category: 'production',
    params: [p('crewCatchUpDaily', () => CREW_RATE, 'pct')],
    live: {
      pick: ['region'], run: (w, ctx) => ({
        bars: buildingsIn(w, regionOf(w, ctx).id).filter((b) => !BUILDING_BY_ID[b.typeId].auto).map((b) => bar(t(`${BUILDING_BY_ID[b.typeId].name} ${b.level}`, `${BUILDING_BY_ID[b.typeId].nameEn} ${b.level}`), r2(staffing(b)), 'pct', 1)),
      }),
    },
    related: ['input-fill', 'efficiency', 'methods-rule', 'harvest-conditions'], seenIn: ['region', 'company'], source: ['production.ts produce'], design: ['7', '7.1'],
  },
  {
    id: 'input-fill', category: 'production',
    params: [],
    example: () => ({
      inputs: [row('timberNeeded', 3000, 'good'), row('timberBought', 2400, 'good'), row('fibreNeeded', 500, 'good'), row('fibreBought', 500, 'good')],
      steps: [row('timberRatio', 0.8, 'pct'), row('fibreRatio', 1, 'pct')],
      result: [row('inputFill', 0.8, 'pct')],
    }),
    live: {
      pick: ['region'], run: (w, ctx) => ({
        bars: buildingsIn(w, regionOf(w, ctx).id).filter((b) => Object.keys(getMethod(b.typeId, b.methodId).inputs).length > 0).map((b) => bar(buildingLabel(b.typeId), r2(b.last.inputFill), 'pct', 1)),
      }),
    },
    related: ['production', 'admin-capacity', 'schools', 'build-points'], seenIn: ['region', 'company'], source: ['production.ts produce'], design: ['7.1'],
  },
  {
    id: 'efficiency', category: 'production',
    params: [p('experienceGainDaily', () => EXP_GAIN, 'pct'), p('scaleCap', () => r2(scaleBonus(1000)), 'x')],
    example: () => {
      const exp = 0.5, lvl = 5, perk = regionPerk(2, 'farm');
      const e = (0.4 + 0.6 * exp) * scaleBonus(lvl) * (1 + perk);
      return {
        inputs: [row('experience', exp, 'pct'), row('level', lvl, 'level'), row('riverPlainFarmPerk', perk, 'pct')],
        steps: [row('experiencePart', r2(0.4 + 0.6 * exp), 'x'), row('scaleScalebonus5', scaleBonus(lvl), 'x')],
        result: [row('efficiency', r4(e), 'x')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => ({
        bars: buildingsIn(w, regionOf(w, ctx).id).filter((b) => !BUILDING_BY_ID[b.typeId].auto).map((b) => bar(buildingLabel(b.typeId), r2(efficiencyParts(b).total), 'x', 1.5)),
      }),
    },
    related: ['production', 'regions-kingdoms'], seenIn: ['company', 'region'], source: ['economy.ts efficiencyParts', 'data.ts scaleBonus'], design: ['7.1'],
  },
  {
    id: 'profit', category: 'production',
    params: [],
    live: {
      pick: ['region'], run: (w, ctx) => ({
        rows: buildingsIn(w, regionOf(w, ctx).id).filter((b) => !BUILDING_BY_ID[b.typeId].auto).map((b) => ({ label: buildingLabel(b.typeId), value: r2(b.profitEma), unit: 'florin' as EncUnit })),
      }),
    },
    related: ['reserves', 'dividends', 'ai-utilization'], seenIn: ['company'], source: ['production.ts produce'], design: ['7.1'],
  },
  {
    id: 'methods-rule', category: 'production',
    params: [
      p('labourerBaseWage', () => SKILL_DEFS.unskilled.baseWage, 'florin'), p('skilledBaseWage', () => SKILL_DEFS.skilled.baseWage, 'florin'),
      p('expertBaseWage', () => SKILL_DEFS.expert.baseWage, 'florin'),
      p('basicMethodMargin', () => r4(methodMarginAtBase('farm', 'farm_basic').margin), 'pct'),
      p('profitMultiplierPerStep', () => STEP_PROFIT_MULT, 'x'),
      p('primaryBasicWorkers', () => INDUSTRIES.primary.workers, 'people'),
      p('processingBasicWorkers', () => INDUSTRIES.processing.workers, 'people'),
      p('heavyBasicWorkers', () => INDUSTRIES.heavy.workers, 'people'),
      p('skilledCraftsBasicWorkers', () => INDUSTRIES.luxury.workers, 'people'),
      p('primaryInputShareMax', () => INDUSTRIES.primary.inputShare[1], 'pct'),
      p('processingInputShare', () => shareRange('processing')),
      p('heavyInputShare', () => shareRange('heavy')),
      p('skilledCraftsInputShare', () => shareRange('luxury')),
      p('heavySkilledShare', () => INDUSTRIES.heavy.skillShare, 'pct'),
      p('skilledCraftsSkilledShare', () => INDUSTRIES.luxury.skillShare, 'pct'),
      p('constructionPointsFactor', () => BUILD_POINT_FACTOR, 'x'),
      p('primarySkilledShare', () => INDUSTRIES.primary.skillShare, 'pct'),
      p('processingSkilledShare', () => INDUSTRIES.processing.skillShare, 'pct'),
      p('skilledShareTolerance', () => INDUSTRY_SKILL_TOL, 'pct'),
      p('upperStepInputShareTolerance', () => INDUSTRY_UPPER_INPUT_TOL, 'pct'),
      p('transportBasicWorkers', () => INDUSTRIES.transport.workers, 'people'),
      p('transportInputShare', () => shareRange('transport')),
      tune('wageOutside', 'x'),
      p('tenantIncomeAtBasePrices', () => r2(tenantIncomeAtBase()), 'florin'),
      p('mixedFirstStepNormalPer', () => getMethod('tailor', 'textile_tailor').outputs.cloth! / getMethod('tailor', 'textile_tailor').outputs.luxury_cloth!),
      p('mixedUpperStepNormalPer', () => getMethod('tailor', 'textile_tailor_steam').outputs.cloth! / getMethod('tailor', 'textile_tailor_steam').outputs.luxury_cloth!),
    ],
    example: () => {
      const farm = methodMarginAtBase('farm', 'farm_basic'), food = methodMarginAtBase('foodplant', 'food_manual');
      return {
        inputs: [row('grainFarmGrainFarmingPrimary', getMethod('farm', 'farm_basic').workers.farmer + ' 농부 → 곡물 ' + getMethod('farm', 'farm_basic').outputs.grain),
          row('groceryPlantManualProcessingProcessing', `${getMethod('foodplant', 'food_manual').workers.unskilled}+${getMethod('foodplant', 'food_manual').workers.skilled} → 식료품 ${getMethod('foodplant', 'food_manual').outputs.food}`)],
        steps: [row('farmRevenue', farm.revenue, 'florin'), row('farmWages', farm.wage, 'florin'), row('farmInputs', farm.input, 'florin'),
          row('groceryRevenue', food.revenue, 'florin'), row('groceryWages', food.wage, 'florin'), row('groceryInputs', food.input, 'florin')],
        result: [row('farmMargin', r4(farm.margin), 'pct'), row('farmInputShare', r4(farm.input / farm.revenue), 'pct'),
          row('groceryMargin', r4(food.margin), 'pct'), row('groceryInputShare', r4(food.input / food.revenue), 'pct')],
      };
    },
    live: {
      pick: ['building'], run: (_w, ctx) => {
        const def = BUILDING_BY_ID[ctx.building];
        const ms = def.methods.filter((m) => Object.keys(m.outputs).length > 0);
        return {
          rows: ms.map((m) => { const ind = industryOf(def.id, m.id), x = methodMarginAtBase(def.id, m.id); return row(t(m.name, m.nameEn ?? m.id), `${ind ? INDUSTRIES[ind].name : '-'} · 원료 ${Math.round((x.input / Math.max(1, x.revenue)) * 100)}%`); }),
          bars: ms.map((m) => bar(t(m.name, m.nameEn ?? m.id), r4(methodMarginAtBase(def.id, m.id).margin), 'pct', 0.6)),
        };
      },
    },
    related: ['buildings', 'production', 'tech', 'market-wage', 'classes'], seenIn: ['company'], source: ['data.ts BUILDING_TYPES', 'data.ts INDUSTRIES', 'data.ts ruleBaseWage', 'cli/methods_audit.ts', 'cli/rebasewage.ts'], design: ['7.1'],
  },
  {
    id: 'buildings', category: 'production',
    params: [p('buildingTypes', () => BUILDING_TYPES.length)],
    live: {
      pick: ['building'], run: (_w, ctx) => {
        const def = BUILDING_BY_ID[ctx.building];
        const fmt = (bag: Record<string, number | undefined>) => Object.entries(bag).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
        return {
          rows: [row('land', def.land ?? '-'), row('points', buildPointsOf(def.id), 'pt'),
            ...def.methods.map((m) => ({ label: t(m.name, m.nameEn ?? m.id), value: `${fmt(m.workers)} | ${fmt(m.inputs)} → ${fmt(m.outputs)}${m.construction ? ` · ${m.construction}pt` : ''}${m.seats ? ` · ${m.seats} seats` : ''}${m.taxCapacity ? ` · ${m.taxCapacity}` : ''}${m.tech ? ` [${m.tech}]` : ''}` }))],
        };
      },
    },
    related: ['methods-rule', 'tech', 'land'], seenIn: ['company', 'region'], source: ['data.ts BUILDING_TYPES'], design: ['7.1'],
  },
  {
    id: 'tech', category: 'production',
    params: [p('techs', () => TECHS.length), p('tier1', () => TECH_COST[1], 'pt'), p('tier2', () => TECH_COST[2], 'pt'), p('tier3', () => TECH_COST[3], 'pt'), p('tier4', () => TECH_COST[4], 'pt')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const gov = govOf(w, kingdomOfCtx(w, ctx));
        if (!gov) return {};
        const cur = gov.research.current;
        return {
          rows: [row('known', gov.research.known.length), row('researching', cur ?? '-')],
          bars: cur ? [bar('progress', r2((gov.research.progress[cur] ?? 0) / (TECHS.find((x) => x.id === cur)?.cost ?? 1)), 'pct', 1)] : [],
        };
      },
    },
    related: ['research', 'ai-research', 'buildings', 'needs'], seenIn: ['finance'], source: ['data.ts TECHS', 'finance.ts advanceResearch'], design: ['7.1'],
  },
  {
    id: 'harvest-conditions', category: 'production',
    params: [
      p('season', () => HARVEST_SEASON_DAYS, 'day'), tune('harvestChance', 'pct'), p('perIntensity', () => HARVEST_STEP, 'pct'),
      p('maxSeasons', () => HARVEST_MAX_SEASONS), p('spread', () => HARVEST_SPREAD, 'pct'), tune('harvestIntensity'),
      p('kinds', () => HARVEST_KINDS.map((k) => `${k.name}: ${k.lands.join('·')}`).join(' / ')),
    ],
    example: () => {
      const [lo, hi] = TUNE.harvestIntensity;
      return {
        inputs: [row('intensity', 4), row('perIntensity', HARVEST_STEP, 'pct')],
        steps: [row('range', `${lo}–${hi}`)],
        result: [row('outputFactor', r2(1 - 4 * HARVEST_STEP), 'x')],
      };
    },
    live: {
      pick: [], run: (w) => ({
        rows: w.regions.map((r) => { const c = harvestCondition(w, r.id); return { label: regionLabel(r), value: c ? `${c.kind} −${Math.round(c.cut * 100)}% · ${c.end - w.tick}` : '-' }; }),
        bars: w.regions.map((r) => bar(regionLabel(r), r2(harvestFactor(w, r.id, 'arable')), 'x', 1)),
      }),
    },
    related: ['production', 'tenant-income', 'ai-construction'], seenIn: ['map', 'region', 'alerts'], source: ['land.ts harvestCondition', 'data.ts HARVEST_*'], design: ['7.4'],
  },
  {
    id: 'forests-veins', category: 'production',
    params: [tune('prospectStart', 'pct'), tune('prospectChance', 'pct'), tune('prospectFind', 'pct')],
    example: () => {
      const def = REGIONS.find((r) => r.id === 6)!;
      return {
        inputs: [row('northernMiningIronPotential', def.veins.iron, 'level')],
        steps: [row('startShare', TUNE.prospectStart, 'pct')],
        result: [row('knownAtStart10s', knownVeins(def.veins).iron, 'level')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), def = ATLAS_REGIONS.find((d) => d.id === r.id)!;
        return { bars: [bar('ironFound', r.deposits.iron, 'level', Math.max(1, def.veins.iron)), bar('coalFound', r.deposits.coal, 'level', Math.max(1, def.veins.coal)), bar('forest', r.land.forest, 'level')] };
      },
    },
    related: ['land', 'buildings'], seenIn: ['region', 'alerts'], source: ['land.ts prospect', 'data.ts REGIONS'], design: ['7.5'],
  },

  // ================================================================ 건설
  {
    id: 'build-points', category: 'construction',
    params: [p('maxPerLevelPerDay', () => MAX_POINTS_PER_LEVEL_DAY, 'pt'), tune('officeIdleDays', 'day'), tune('buildCostMult')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k);
        if (!gov) return {};
        const est = constructionEstimate(w, gov, 'farm');
        return { rows: [row('capacityPerDay', r2(est.pointsPerDay), 'pt'), row('todaysLoad', r2(officeLoad(w, gov)), 'pct'), row('costPerDayAtFull', r2(est.costPerDay), 'florin'), row('queuedProjects', w.constructions.filter((c) => kingdomById(w, regionById(w, c.regionId).kingdomId) === k).length)] };
      },
    },
    related: ['build-cost', 'ai-office', 'input-fill'], seenIn: ['company', 'finance'], source: ['production.ts allocateConstruction', 'production.ts officeLoad', 'construction.ts builderOf'], design: ['8'],
  },
  {
    id: 'build-cost', category: 'construction',
    params: BUILDING_BY_ID.builder.methods.map((m) => p(label('margin', t(m.name, m.nameEn ?? m.id)), () => officeMargin(m.id), 'pct')),
    example: () => {
      const w = exampleWorld(), k = w.kingdoms[0], gov = govOf(w, k)!;
      const firm = companyById(w, k.privateIds[0]) ?? gov;
      const est = constructionEstimate(w, gov, 'farm'), priv = constructionEstimate(w, firm, 'farm');
      return {
        inputs: [row('grainFarmPoints', est.required, 'pt'), row('officeCapacityDay', r2(est.pointsPerDay), 'pt'), row('officeCostDayAtFull', r2(est.costPerDay), 'florin'), row('todaysLoad', r2(officeLoad(w, gov)), 'pct')],
        steps: [row('costPerPointAtFull', r2(est.costPerPoint), 'florin'), row('pricePerPoint1Margin', r2(priv.feePerPoint), 'florin'), row('days', r2(est.days), 'day')],
        result: [row('feeForOneLevelPrivate', Math.round(priv.cost), 'florin'), row('officeUpkeepForOneLevel', Math.round(est.cost), 'florin')],
      };
    },
    related: ['build-points', 'privatize', 'reserves', 'treasury'], seenIn: ['company', 'finance', 'region'], source: ['construction.ts constructionEstimate', 'construction.ts officePrice', 'construction.ts officeFeeMult', 'production.ts allocateConstruction'], design: ['8'],
  },
  {
    id: 'land', category: 'construction',
    params: [p('concurrentProjects', () => MAX_CONCURRENT_CONSTRUCTIONS), p('maxLevelsPerOrder', () => MAX_LEVELS_PER_PROJECT, 'level')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: (['arable', 'forest', 'ore', 'plot'] as const).map((l) => bar(t(l, l), landUsed(w, r.id, l), 'level', Math.max(1, landUsed(w, r.id, l) + landFree(w, r.id, l)))) };
      },
    },
    related: ['forests-veins', 'tenant-farms', 'ai-swap'], seenIn: ['region'], source: ['land.ts landFree', 'commands.ts startProjects'], design: ['8'],
  },
  {
    id: 'privatize', category: 'construction',
    params: [tune('privatizeMargin'), tune('privatizePayback'), tune('ownerTilt', 'pct')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), rows: EncRow<EncLabel>[] = [];
        for (const b of w.buildings) {
          if (b.regionId !== r.id) continue;
          for (const x of levelOwnersOf(w, b)) {
            const who = x.owner === 'state' ? 'state' : t(`${regionById(w, x.regionId!).name} ${BUILDING_BY_ID[x.owner].name}`, `${regionNameEn(x.regionId!)} ${BUILDING_BY_ID[x.owner].nameEn}`);
            rows.push(row(label('ownedBy', buildingLabel(b.typeId), who), x.levels, 'level'));
          }
        }
        return { rows };
      },
    },
    related: ['owner-buildings', 'owner-treasury', 'dividends'], seenIn: ['company'], source: ['ownership.ts levelOwnersOf', 'ai.ts buyLevels', 'production.ts privatizeLevel'], design: ['8', '9.3'],
  },
  {
    id: 'tier-buildings', category: 'construction',
    params: [],
    related: ['build-points', 'demolition', 'ai-methods'], seenIn: ['company', 'region'], source: ['production.ts moveTierLevels', 'economy.ts freeLevels', 'commands.ts startConstruction', 'tradingPosts.ts growTradingPosts'], design: ['8'],
  },
  {
    id: 'demolition', category: 'construction',
    params: [tune('salvageShare', 'pct'), tune('salvageDays', 'day')],
    related: ['ai-demolition', 'ai-swap'], seenIn: ['company'], source: ['production.ts progressDemolition'], design: ['8'],
  },

  // ================================================================ 노동
  {
    id: 'best-seat', category: 'labour',
    params: [p('dailyHiring', () => HIRE_RATE, 'pct')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), bars: EncBar<EncLabel>[] = [];
        const sub = subsistenceWage(w, r);
        bars.push(bar('tenantFarm', r2(sub), 'florin'));
        for (const b of buildingsIn(w, r.id)) {
          const def = BUILDING_BY_ID[b.typeId];
          if (def.auto && !def.ownership) continue;
          const c = companyById(w, b.companyId), m = getMethod(b.typeId, b.methodId);
          for (const s of SKILLS) if ((m.workers[s] ?? 0) > 0) {
            const wage = def.ownership ? shareWage(b, s) : c ? wagesAt(c, b.typeId, w, b.regionId)[s] : 0;
            bars.push(bar(t(`${def.name} · ${SKILL_DEFS[s].name}`, `${def.nameEn} · ${SKILL_DEFS[s].nameEn}`), r2(wage), 'florin'));
          }
        }
        bars.sort((a, b) => b.value - a.value);
        return { bars: bars.slice(0, 16) };
      },
    },
    related: ['switching', 'qualifications', 'tenant-income', 'shares'], seenIn: ['workforce', 'region'], source: ['labor.ts laborMarket'], design: ['7.2'],
  },
  {
    id: 'switching', category: 'labour',
    params: [tune('switchPremium', 'x'), tune('switchRate', 'pct'), tune('switchMax', 'pct')],
    example: () => ({
      inputs: [row('currentIncome', 10, 'florin'), row('newSeat', 15, 'florin')],
      steps: [row('ratio', 1.5, 'x')],
      result: [row('switchshare1015PerDay', r4(switchShare(10, 15)), 'pct')],
    }),
    related: ['best-seat', 'migration'], seenIn: ['workforce'], source: ['labor.ts switchShare'], design: ['7.2'],
  },
  {
    id: 'layoffs', category: 'labour',
    params: [p('unpaidQuit', () => UNPAID_QUIT, 'pct'), tune('ratioGate')],
    related: ['best-seat', 'production'], seenIn: ['workforce'], source: ['labor.ts laborMarket'], design: ['7.2'],
  },
  {
    id: 'market-wage', category: 'labour',
    params: [p('safetyFloor', () => MARKET_WAGE_RANGE[0], 'x'), p('safetyCap', () => MARKET_WAGE_RANGE[1], 'x'), p('investmentMovingAverage', () => WAGE_AVG_DAYS, 'day'), tune('wageTargetSpeed', 'pct'), tune('wageTargetSpan', 'x')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx);
        const r = w.regions.find((x) => x.kingdomId === k.id && x.wages);
        if (!r) return {};
        return { rows: [row('region', r.id), row('labourerMarketWage', r.wages!.unskilled, 'florin'), row('skilledMarketWage', r.wages!.skilled, 'florin'), row('expertMarketWage', r.wages!.expert, 'florin'), row('tenantIncome', subsistenceWage(w, r), 'florin')] };
      },
    },
    related: ['state-wages', 'best-seat', 'tenant-income', 'ai-wage-premium'], seenIn: ['workforce'], source: ['labor.ts updateMarketWages', 'labor.ts labourTable', 'economy.ts wagesAt'], design: ['7.3'],
  },
  {
    id: 'ai-wage-premium', category: 'ai',
    params: [p('premiumCap', () => PREMIUM_MAX, 'pct'), p('weeklyStep', () => PREMIUM_STEP, 'pct')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), c = companyById(w, k.privateIds[0]);
        if (!c?.aiPremium) return {};
        return { bars: Object.entries(c.aiPremium).map(([rid, x]) => bar(regionLabel(w.regions.find((r) => r.id === Number(rid))!), r2(x.off.unskilled), 'pct', PREMIUM_MAX)) };
      },
    },
    related: ['market-wage', 'tenant-income', 'best-seat'], seenIn: [], source: ['aiPolicy.ts adjustPremium', 'economy.ts wagesAt'], design: ['7.3', '10'],
  },
  {
    id: 'ai-state-premium', category: 'ai',
    params: [tune('aiStatePremium', 'pct'), p('staffedAt', () => ADMIN_STAFFED, 'pct'), p('hiringPull', () => STATE_HIRE_PULL, 'x'), p('weeklyCut', () => PREMIUM_STEP, 'pct')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), c = companyById(w, k.governmentId);
        if (!c?.statePremium) return {};
        return { bars: Object.entries(c.statePremium).map(([rid, x]) => bar(regionLabel(w.regions.find((r) => r.id === Number(rid))!), r2(Math.max(...SKILLS.map((s) => x[s]))), 'pct', Math.max(1, TUNE.aiStatePremium))) };
      },
    },
    related: ['state-wages', 'ai-budget', 'ai-wage-premium', 'shares'], seenIn: [], source: ['aiPolicy.ts adjustStatePremium', 'finance.ts applyStateWages'], design: ['7.3', '10'],
  },
  {
    id: 'state-wages', category: 'labour',
    params: [tune('govWageLevels', 'x')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k);
        return { rows: [row('wageIndex', k.wageIndex ?? 1, 'x'), row('stateWageStep', k.budget.wages), row('stateLabourerWage', gov?.stateWages?.unskilled ?? 0, 'florin'), row('stateSkilledWage', gov?.stateWages?.skilled ?? 0, 'florin'), row('crownProducerLabourerWage', gov?.wages.unskilled ?? 0, 'florin')] };
      },
    },
    related: ['budget-steps', 'market-wage', 'ai-state-premium'], seenIn: ['finance'], source: ['finance.ts updateWageIndex', 'finance.ts applyStateWages', 'economy.ts wagesAt'], design: ['9.2', '7.3'],
  },
  {
    id: 'migration', category: 'labour',
    params: [p('startRatio', () => MIGRATE_START, 'x'), p('fullRatio', () => MIGRATE_FULL, 'x'), p('maxDaily', () => MIGRATE_MAX, 'pct'), tune('employedMigrate', 'x')],
    related: ['best-seat', 'food'], seenIn: ['pops', 'map'], source: ['labor.ts migrate'], design: ['3.5'],
  },

  // ================================================================ 인구
  {
    id: 'pops', category: 'people',
    params: [p('workforceShare', () => WORKFORCE_RATIO, 'pct'), p('dependantConsumption', () => DEPENDENT_CONSUMPTION, 'x'), p('unitsPerPerson', () => CONSUMPTION_PER_CAPITA)],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: POP_CLASSES.map((c) => bar(classLabel(c), Math.round(w.pops.reduce((a, x) => a + (x.regionId === r.id && x.prof === c ? x.size : 0), 0)), 'people')) };
      },
    },
    related: ['classes', 'needs'], seenIn: ['pops', 'region'], source: ['pops.ts', 'data.ts'], design: ['3', '3.1'],
  },
  {
    id: 'classes', category: 'people',
    params: SKILLS.map((s) => p(label('baseWage', t(SKILL_DEFS[s].name, SKILL_DEFS[s].nameEn)), () => SKILL_DEFS[s].baseWage, 'florin')),
    related: ['pops', 'qualifications', 'owner-buildings', 'manor-shares'], seenIn: ['pops', 'workforce'], source: ['data.ts SKILL_DEFS', 'ownership.ts paysDividend'], design: ['3.2'],
  },
  {
    id: 'qualifications', category: 'people',
    params: [p('baseRate', () => QUAL_RATE), tune('qualRate', 'x'), p('decay', () => QUAL_DECAY, 'pct')],
    example: () => {
      const W = 15, f = QUAL_FACTOR.capitalist!(W), from = QUAL_FROM.capitalist?.expert ?? 1, wf = 1000;
      return {
        inputs: [row('expertWorkforce', wf, 'people'), row('wealth', W)],
        steps: [row('capitalistFactor', r2(f)), row('originMultipleExpert', from, 'x')],
        result: [row('newCapitalistQualificationsPerDay', r4(wf * QUAL_RATE * TUNE.qualRate * f * from), 'people')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), q: Partial<Record<PopClass, number>> = {};
        for (const x of w.pops) if (x.regionId === r.id) for (const [k, v] of Object.entries(x.quals)) q[k as PopClass] = (q[k as PopClass] ?? 0) + (v ?? 0);
        return { bars: (Object.keys(q) as PopClass[]).map((c) => bar(classLabel(c), Math.round(q[c] ?? 0), 'people')) };
      },
    },
    related: ['education', 'best-seat', 'schools'], seenIn: ['pops', 'workforce'], source: ['pops.ts updateQualifications', 'pops.ts updateSchooling'], design: ['3.3'],
  },
  {
    id: 'education', category: 'people',
    params: [p('basicCourseShare', () => BASIC_SEAT_SHARE, 'pct'), p('basicYears', () => BASIC_YEARS), p('higherYears', () => HIGHER_YEARS), p('generationLoss', () => GENERATION_LOSS, 'pct')],
    live: {
      pick: [], run: (w) => {
        const all = schooling(w);
        return { bars: w.regions.flatMap((r) => {
          const s = all.get(r.id)!, n = Math.max(1, s.workforce);
          return [bar(label('basic', regionLabel(r)), r4(s.basic / n), 'pct', 1), bar(label('higher', regionLabel(r)), r4(s.higher / n), 'pct', 1)];
        }) };
      },
    },
    related: ['schools', 'qualifications', 'ai-schools', 'research'], seenIn: ['region', 'pops'], source: ['pops.ts schooling', 'pops.ts updateSchooling'], design: ['3.3'],
  },
  {
    id: 'needs', category: 'people',
    params: [tune('luxuryLinear'), tune('luxuryQuad'), tune('meatLinear'), tune('meatQuad'), tune('intoxLinear'), p('foodBase', () => needsAt(0).nourishment), p('foodPerWealth', () => r2(needsAt(1).nourishment - needsAt(0).nourishment)), p('standardGoodsFromWealth', () => NEED_STANDARD_FROM), p('meatAndLuxuriesFromWealth', () => NEED_LUXURY_FROM), tune('travelLinear'), tune('instrumentShare'), p('techGatedDemand', () => GATED_GOODS.map((g) => `${GOODS[g].name} ← ${goodTechs(g).map((x) => TECH_BY_ID[x].name).join(' / ')}`).join(', '))],
    example: () => {
      const n = needsAt(5), units = 4 * CONSUMPTION_PER_CAPITA;
      const total = Object.values(n).reduce((a, x) => a + x, 0);
      return {
        inputs: [row('wealth', 5), row('unitsFor4People', units)],
        steps: NEEDS.filter((d) => n[d.id] > 0).map((d) => row(t(d.name, d.nameEn ?? d.id), r2(n[d.id]), 'florin')),
        result: [row('needsat5Units', r2(total * units), 'florin')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: [1, 3, 5, 10, 15, 20].map((L) => bar(label('wealthLevel', t(String(L), String(L))), r2(basketCostAt(r, 1, L)), 'florin')) };
      },
    },
    related: ['substitution', 'wealth', 'orders'], seenIn: ['pops'], source: ['data.ts needsAt'], design: ['5'],
  },
  {
    id: 'substitution', category: 'people',
    params: [p('substitutionExponent', () => SUBSTITUTION_EXP), tune('rawFullWealth'), tune('rawCapWealth')],
    example: () => {
      const s = needSharesAt('nourishment', [1.1, 4], 5);
      return {
        inputs: [row('grainPrice', 1.1, 'florin'), row('groceriesPrice', 4, 'florin')],
        steps: [row('grainUnitCost', r2(1.1 * NEEDS[0].options[0].units), 'x'), row('groceriesUnitCost', r2(4 / GOODS.food.basePrice), 'x')],
        result: [row('grainShare', r4(s[0]), 'pct'), row('groceriesShare', r4(s[1]), 'pct'), row('rawmax0575', rawMax(0.5, 7.5), 'pct')],
      };
    },
    related: ['needs', 'ai-outlook'], seenIn: ['pops', 'resource'], source: ['needs.ts needSplit', 'data.ts rawMax'], design: ['5'],
  },
  {
    id: 'orders', category: 'people',
    params: [p('savingsDraw', () => SAVINGS_DRAW, 'pct')],
    related: ['needs', 'cash-surplus', 'wealth'], seenIn: ['pops'], source: ['market.ts collectOrders'], design: ['5'],
  },
  {
    id: 'surplus-food', category: 'people',
    params: [tune('grainSurplusCap', 'pct')],
    example: () => {
      const price = 0.8, s0 = Math.min(TUNE.grainSurplusCap, GOODS.grain.basePrice / price - 1);
      const units = 4 * CONSUMPTION_PER_CAPITA, needFood = needsAt(5).nourishment * units, grainBase = needFood * NEEDS[0].options[0].units;
      return {
        inputs: [row('grainPrice', price, 'florin'), row('wealth', 5), row('unitsFor4People', units)],
        steps: [row('extraShare', r4(s0), 'pct'), row('foodNeedInGrain', r2(grainBase))],
        result: [row('extraGrain', r2(grainBase * s0))],
      };
    },
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => {
          const ps = w.pops.filter((x) => x.regionId === r.id), n = ps.reduce((a, x) => a + x.size, 0);
          return bar(regionLabel(r), r2(n > 0 ? ps.reduce((a, x) => a + (x.foodSurplus ?? 0) * x.size, 0) / n : 0), 'pct', 1);
        }),
      }),
    },
    related: ['orders', 'food', 'needs'], seenIn: ['pops'], source: ['market.ts collectOrders', 'market.ts clearMarkets'], design: ['5'],
  },
  {
    id: 'wealth', category: 'people',
    params: [tune('wealthSavWeeks', 'week'), tune('wealthSavBuffer', 'week')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: w.pops.filter((x) => x.regionId === r.id && x.size > 1000).sort((a, b) => b.size - a.size).slice(0, 12).map((x) => bar(x.work ? classLabel(x.prof) : label('unemployed', classLabel(x.prof)), r2(popSol(x)), '', 20)) };
      },
    },
    related: ['needs', 'growth', 'orders'], seenIn: ['pops'], source: ['needs.ts updateWealth', 'economy.ts popSol'], design: ['5', '3.4'],
  },
  {
    id: 'growth', category: 'people',
    params: [p('base', () => GROWTH_BASE, 'pct'), p('fullLivingAdds', () => GROWTH_LIVING, 'pct'), p('noFoodTakesAway', () => GROWTH_HUNGER, 'pct')],
    example: () => {
      const food = 0.9, living = 0.4;
      return {
        inputs: [row('foodFulfilment', food, 'pct'), row('livingFulfilment', living, 'pct')],
        steps: [row('livingPart', r4(GROWTH_LIVING * living), 'pct'), row('foodShortagePart', r4(-GROWTH_HUNGER * (1 - food)), 'pct')],
        result: [row('yearlyGrowth', r4(yearlyGrowth(food, living)), 'pct')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: w.pops.filter((x) => x.regionId === r.id && x.size > 1000).sort((a, b) => b.size - a.size).slice(0, 12).map((x) => bar(classLabel(x.prof), r2(x.growth / 100), 'pct')) };
      },
    },
    related: ['needs', 'food'], seenIn: ['pops', 'charts'], source: ['pops.ts updateGrowth', 'household.ts yearlyGrowth', 'household.ts livingOf'], design: ['3.4'],
  },
  {
    id: 'food', category: 'people',
    params: [p('weightOfFoodShortage', () => GROWTH_HUNGER, 'pct'), p('lossWithNoFood', () => -yearlyGrowth(0, 0), 'pct')],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => {
          const ps = w.pops.filter((x) => x.regionId === r.id), n = ps.reduce((a, x) => a + x.size, 0);
          return bar(regionLabel(r), r2(n > 0 ? ps.reduce((a, x) => a + x.food * x.size, 0) / n : 0), 'pct', 1);
        }),
      }),
    },
    related: ['growth', 'migration'], seenIn: ['pops', 'alerts'], source: ['household.ts yearlyGrowth'], design: ['3.4'],
  },
  {
    id: 'cash-surplus', category: 'people',
    params: [tune('cashBufferDays', 'day'), p('dailyInvestmentRate', () => INVEST_RATE, 'pct'), tune('peasantKeepWeeks', 'week'), tune('manorShares')],
    related: ['owner-treasury', 'orders', 'manor-take', 'manor-shares'], seenIn: ['finance'], source: ['invest.ts investSurplus', 'invest.ts nobleInvest'], design: ['5', '9.3'],
  },

  // ================================================================ 소작
  {
    id: 'tenant-farms', category: 'tenants',
    params: [p('tenantsPerCell', () => SUBSISTENCE.workersPerCell, 'people')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const b = tenantBuilding(w, regionOf(w, ctx).id);
        return { rows: [row('tenantCells', b?.level ?? 0, 'level'), row('tenantWorkers', Math.round(w.pops.filter((x) => b && x.work === b.id).reduce((a, x) => a + workforce(x), 0)), 'people')] };
      },
    },
    related: ['tenant-output', 'land', 'start-state', 'tenant-disaster'], seenIn: ['region'], source: ['production.ts updateSubsistence'], design: ['4', '1'],
  },
  {
    id: 'tenant-disaster', category: 'tenants',
    params: [tune('quakeChance', 'pct'), tune('quakeLoss', 'pct'), tune('quakeYears')],
    example: () => {
      const free = 12, lost = quakeLostCells(free, { kind: 'quake', regionId: 0, loss: TUNE.quakeLoss, start: 0, end: 1 });
      return {
        inputs: [row('freeFarmlandCells', free, 'level'), row('shareLost', TUNE.quakeLoss, 'pct')],
        steps: [row('cellsLost', lost, 'level')],
        result: [row('tenantCells', free - lost, 'level'), row('tenantSeats', (free - lost) * SUBSISTENCE.workersPerCell, 'people')],
      };
    },
    live: { pick: [], run: (w) => ({ rows: w.regions.map((r) => ({ label: regionLabel(r), value: quakeLabel(w, r.id) ?? '-' })) }) },
    related: ['tenant-farms', 'harvest-conditions', 'best-seat', 'migration'], seenIn: ['region', 'alerts'], source: ['land.ts quakeAt', 'production.ts updateSubsistence'], design: ['4'],
  },
  {
    id: 'tenant-slack', category: 'tenants',
    params: [tune('tenantSlack', 'x')],
    example: () => {
      const f0 = 0.8, f = 0.4, k = 1 + TUNE.tenantSlack * Math.min(1, Math.max(0, 1 - f / f0));
      return {
        inputs: [row('startingFill', f0, 'pct'), row('currentFill', f, 'pct')],
        steps: [row('shareEmptied', 1 - f / f0, 'pct')],
        result: [row('harvestMultiple', r2(k), 'x')],
      };
    },
    live: { pick: [], run: (w) => ({ rows: w.regions.map((r) => ({ label: regionLabel(r), value: r2(tenantSlackMult(w, r)) })) }) },
    related: ['tenant-output', 'tenant-income', 'tenant-farms'], seenIn: ['region'], source: ['harvest.ts tenantSlackMult', 'harvest.ts harvest'], design: ['4'],
  },
  {
    id: 'manor-take', category: 'tenants',
    params: [tune('peasantKeepWeeks', 'week'), tune('manorTargetMult', 'x'), tune('manorGentrySeats', 'people'), tune('manorShares')],
    live: {
      pick: [], run: (w) => ({
        rows: w.buildings.filter((b) => b.typeId === 'manor').map((b) => row(t(w.regions.find((r) => r.id === b.regionId)?.name ?? '-', regionNameEn(b.regionId)), TUNE.manorTargetMult > 0 ? r2(manorNeed(w, b)) : '-', 'florin')),
      }),
    },
    related: ['cash-surplus', 'owner-buildings', 'owner-treasury'], seenIn: ['finance'], source: ['invest.ts investSurplus', 'invest.ts manorNeed', 'economy.ts manorGentrySeats'], design: ['4', '5', '9.3'],
  },
  {
    id: 'tenant-output', category: 'tenants',
    params: [p('grain', () => tenantYield('grain'), 'good'), p('clothing', () => tenantYield('cloth'), 'good'), p('timber', () => tenantYield('timber'), 'good'), p('liquor', () => tenantYield('liquor'), 'good')],
    example: () => {
      const farm = getMethod('farm', 'farm_basic'), perWorker = (farm.outputs.grain ?? 0) / (farm.workers.farmer ?? 1);
      return {
        inputs: [row('grainPerTenant', tenantYield('grain'), 'good'), row('grainPerFarmWorker', perWorker, 'good')],
        steps: [],
        result: [row('farmTenant', r2(perWorker / (tenantYield('grain') || 1)), 'x')],
      };
    },
    related: ['keep-what-they-use', 'tenant-farms', 'harvest-conditions'], seenIn: ['region', 'resource'], source: ['data.ts SUBSISTENCE', 'harvest.ts harvest'], design: ['4'],
  },
  {
    id: 'keep-what-they-use', category: 'tenants',
    params: [],
    example: () => {
      const out = GOOD_IDS.map((g) => tenantYield(g));
      const size = 1 / WORKFORCE_RATIO, wealth = 3;
      const { own, sell } = splitHarvest(size, wealth, out);
      const gi = GOOD_IDS.indexOf('grain');
      return {
        inputs: [row('oneWorkerHousehold', size, 'people'), row('wealth', wealth), row('grainOutput', out[gi], 'good')],
        steps: [row('grainEaten', r2(own[gi]), 'good')],
        result: [row('grainSold', r2(sell[gi]), 'good')],
      };
    },
    related: ['tenant-output', 'rent-landtax', 'tenant-income'], seenIn: ['resource', 'region'], source: ['harvest.ts splitHarvest'], design: ['4'],
  },
  {
    id: 'rent-landtax', category: 'tenants',
    params: [tune('rentShare', 'pct'), tune('patronWealth'), tune('patronShare', 'pct'), tune('landTax', 'florin')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const sh = harvestShares(w, regionOf(w, ctx));
        return { bars: [bar('rent', r4(sh.rent), 'pct', 1), bar('tenantShare', r4(Math.max(0, 1 - sh.rent)), 'pct', 1)], rows: [row('landTaxPerWorkerPer', r2(sh.tax), 'florin')] };
      },
    },
    related: ['keep-what-they-use', 'tax-laws', 'owner-buildings'], seenIn: ['region', 'finance'], source: ['harvest.ts harvestShares'], design: ['4'],
  },
  {
    id: 'tenant-income', category: 'tenants',
    params: [],
    example: () => {
      const w = exampleWorld(), r = w.regions[0];
      return {
        inputs: [row('region', r.name), row('grainPrice', r.market.grain.price, 'florin'), row('sellThrough', r4(sellThrough(r.market.grain)), 'pct')],
        steps: [row('wealth3', r2(tenantIncomePerWorker(w, r, 3)), 'florin'), row('wealth5', r2(tenantIncomePerWorker(w, r, 5)), 'florin')],
        result: [row('subsistencewageSeed1Day0', r2(subsistenceWage(w, r)), 'florin')],
      };
    },
    live: { pick: [], run: (w) => ({ bars: w.regions.map((r) => bar(regionLabel(r), r2(subsistenceWage(w, r)), 'florin')) }) },
    related: ['best-seat', 'market-wage', 'migration', 'start-wealth'], seenIn: ['workforce', 'region'], source: ['harvest.ts tenantIncomePerWorker', 'labor.ts subsistenceWage'], design: ['4'],
  },
  {
    id: 'start-wealth', category: 'tenants',
    params: [],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => {
          const ps = w.pops.filter((x) => x.regionId === r.id && x.prof === 'peasant'), n = ps.reduce((a, x) => a + x.size, 0);
          return bar(regionLabel(r), r2(n > 0 ? ps.reduce((a, x) => a + wealthOf(x) * x.size, 0) / n : 0), '', 10);
        }),
      }),
    },
    related: ['tenant-income', 'wealth'], seenIn: ['pops'], source: ['harvest.ts affordableTenantWealth'], design: ['4'],
  },

  // ================================================================ 소유·금융
  {
    id: 'owner-buildings', category: 'ownership',
    params: [p('seatsPerLevel', () => OWNERSHIP_SEATS, 'people'), tune('nobleEconPer', 'florin'), tune('nobleAdjust', 'pct'), tune('financeStaff', 'people'), tune('aristStart', 'x')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), out: EncRow<EncLabel>[] = [];
        for (const typeId of ['manor', 'finance']) {
          const o = w.buildings.find((b) => b.regionId === r.id && b.typeId === typeId);
          if (!o) continue;
          for (const h of holdingsOf(w, o)) out.push({ label: t(`${BUILDING_BY_ID[typeId].name} ← ${BUILDING_BY_ID[h.building.typeId].name}`, `${BUILDING_BY_ID[typeId].nameEn} ← ${BUILDING_BY_ID[h.building.typeId].nameEn}`), value: `${h.kind} ${Math.round(h.share * 100)}%` });
        }
        return { rows: out };
      },
    },
    related: ['shares', 'dividends', 'privatize', 'owner-treasury', 'rent-landtax'], seenIn: ['region', 'company'], source: ['ownership.ts holdingsOf', 'production.ts updateOwnership'], design: ['3.2', '9.3'],
  },
  {
    id: 'shares', category: 'ownership',
    params: [tune('gentryShare'), tune('manorShares')],
    related: ['owner-buildings', 'best-seat', 'manor-shares'], seenIn: ['region'], source: ['ownership.ts shareWage', 'owners.ts payOwners'], design: ['3.2'],
  },
  {
    id: 'manor-shares', category: 'ownership',
    params: [tune('manorShares'), tune('manorBuyScope'), tune('manorInvestSplit'), tune('absenteeShare', 'pct'),
      tune('nobleChoice'), tune('manorSellCap', 'x'), p('rentAsAssetWeeks', () => TUNE.manorNavRentWeeks || RENT_ASSET_WEEKS, 'week'), tune('manorNavRentWeeks', 'week')],
    live: {
      pick: [], run: (w) => ({
        rows: w.buildings.filter((b) => b.typeId === 'manor').map((b) => {
          let u = 0;
          for (const p of w.pops) for (let i = 0; i < (p.fund?.id.length ?? 0); i++) if (p.fund!.id[i] === b.id) u += p.fund!.u[i];
          return row(label('units', regionLabel(regionById(w, b.regionId))), `${Math.round(u).toLocaleString()} / ${r2(b.nav ?? 1)}`);
        }),
      }),
    },
    related: ['shares', 'owner-buildings', 'owner-treasury', 'cash-surplus', 'dividends'], seenIn: ['finance', 'region'], source: ['owners.ts payHolders', 'owners.ts updateManorShares', 'owners.ts sellManorUnits', 'owners.ts unitYield', 'owners.ts ownerViews', 'owners.ts choiceYield', 'invest.ts nobleInvest', 'invest.ts manorRanks', 'owners.ts payDividends'], design: ['9.3'],
  },
  {
    id: 'reserves', category: 'ownership',
    params: [p('reserveShare', () => RESERVE_SHARE, 'pct'), tune('reserveWeeks', 'week')],
    example: () => {
      const v = weeklyOutputValue('farm', 'farm_basic');
      return {
        inputs: [row('grainFarmWeeklyOutputValue', v, 'florin'), row('levels', 3, 'level')],
        steps: [row('weeks', TUNE.reserveWeeks, 'week')],
        result: [row('reservecap', reserveCap({ level: 3, typeId: 'farm', methodId: 'farm_basic' } as Building), 'florin')],
      };
    },
    related: ['dividends', 'profit', 'ai-utilization'], seenIn: ['company'], source: ['owners.ts settleReserve', 'owners.ts reserveCap'], design: ['9.3'],
  },
  {
    id: 'dividends', category: 'ownership',
    params: [p('districtKeeps', () => KEEP_SHARE.finance, 'pct'), p('manorKeeps', () => KEEP_SHARE.manor, 'pct'), tune('firmBufferWeeks', 'week')],
    related: ['reserves', 'owner-treasury', 'owner-buildings'], seenIn: ['company', 'finance'], source: ['owners.ts payDividends', 'owners.ts opsDay', 'owners.ts callCapital', 'owners.ts payOwners'], design: ['9.3'],
  },
  {
    id: 'owner-treasury', category: 'ownership',
    params: [tune('localBias', 'pct'), tune('ownerTilt', 'pct'), p('privateHouseStartCash', () => START_FIRM_CASH, 'florin'), tune('treasuryKeepWeeks', 'week'), p('excessPaidOutWeekly', () => TREASURY_RELEASE, 'pct'), tune('settleCap'), tune('nobleChoice')],
    live: { pick: [], run: (w) => ({ bars: w.kingdoms.map((k) => bar(t(k.name, k.nameEn), r2(k.investmentPool), 'florin')), rows: w.buildings.filter((b) => b.cash !== undefined && isOwnerBuilding(b.typeId)).map((b) => row(t(`${regionById(w, b.regionId).name} ${BUILDING_BY_ID[b.typeId].name}`, `${regionNameEn(b.regionId)} ${BUILDING_BY_ID[b.typeId].nameEn}`), r2(b.cash ?? 0), 'florin')) }) },
    related: ['cash-surplus', 'dividends', 'privatize', 'ai-construction'], seenIn: ['finance'], source: ['owners.ts chooseFunders', 'production.ts giveLevels', 'kingdoms.ts toFinance'], design: ['9.3'],
  },
  {
    id: 'banking', category: 'ownership',
    params: [p('dailyInterest', () => DAILY_INTEREST, 'pct'), p('baseCredit', () => BASE_CREDIT, 'florin'), p('bondLimitShareOfGdp', () => STATE_CREDIT_GDP, 'pct')],
    live: {
      pick: [], run: (w) => ({
        rows: w.companies.filter((c) => c.state).map((c) => ({ label: t(c.name, c.name), value: `${Math.round(c.cash).toLocaleString()} / −${Math.round(c.debt).toLocaleString()} / ${Math.round(creditLimit(w, c)).toLocaleString()}` })),
      }),
    },
    related: ['mint', 'money-conservation'], seenIn: ['finance', 'company'], source: ['money.ts creditLimit', 'finance.ts chargeInterest'], design: ['9.4'],
  },
  {
    id: 'mint', category: 'ownership',
    params: [p('baseMint', () => MINT_BASE, 'florin'), p('gdpShare', () => MINT_RATE, 'pct')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gdp = kingdomGdp(w, k.id);
        return { rows: [row('yearlyGdp', Math.round(gdp), 'florin'), row('thisWeeksMint', Math.round(MINT_BASE + gdp * TICKS_PER_WEEK / 360 * MINT_RATE), 'florin')] };
      },
    },
    related: ['money-conservation', 'banking', 'budget-steps'], seenIn: ['finance'], source: ['finance.ts mintMoney'], design: ['9.4'],
  },

  // ================================================================ 국가 재정
  {
    id: 'tax-laws', category: 'state',
    params: [tune('landTax', 'florin'), tune('pollTax', 'florin'), tune('incomeTax', 'pct'), tune('taxLaw'), tune('lawDays', 'day'), tune('lawPoll', 'pct'), tune('lawIncome', 'pct'), p('pollTaxTech', () => lawTech('poll')), p('incomeTaxTech', () => lawTech('income'))],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), r = taxRates(k);
        return { rows: [row('law', k.taxLaw), row('landTax2', r.land, 'florin'), row('pollTax2', r.poll, 'florin'), row('incomeTax2', r.income, 'pct')] };
      },
    },
    related: ['tax-levels', 'collection', 'ai-tax-law', 'invest-law'], seenIn: ['finance'], source: ['finance.ts taxRates', 'finance.ts collectIncomeTax', 'policy.ts startLawChange'], design: ['9.1'],
  },
  {
    id: 'invest-law', category: 'state',
    params: [tune('investUpper', 'pct'), tune('investMiddle', 'pct'), tune('investLower', 'pct'), tune('financeStaff'), tune('financeWage', 'florin'), tune('financeBonus', 'pct'), p('expertsTech', () => lawTech('upper')), p('skilledTech', () => lawTech('middle')), p('labourersTech', () => lawTech('lower'))],
    live: { pick: [], run: (w) => ({ bars: ownershipAssets(w).kingdoms.map((x) => bar(t(String(x.kingdomId), String(x.kingdomId)), x.ratio, 'pct', 1)), rows: w.kingdoms.map((k) => row(t(k.name, k.nameEn), `${k.taxLaw} / ${k.investLaw}`)) }) },
    related: ['tax-laws', 'owner-treasury', 'dividends'], seenIn: ['finance'], source: ['policy.ts ownershipAssets', 'invest.ts investSurplus', 'owners.ts payFinance', 'owners.ts updateFunds'], design: ['9.1', '9.3'],
  },
  {
    id: 'tax-levels', category: 'state',
    params: [tune('taxLevels', 'x')],
    related: ['tax-laws', 'budget-steps'], seenIn: ['finance'], source: ['finance.ts taxRates'], design: ['9.1', '9.2'],
  },
  {
    id: 'collection', category: 'state',
    params: [],
    example: () => ({
      inputs: [row('population', 2_000_000, 'people'), row('capacity', 3_000_000, 'people')],
      steps: [row('x', 1.5)],
      result: [row('collectionratio3m2m', r4(collectionRatio(3_000_000, 2_000_000)), 'pct')],
    }),
    live: {
      pick: [], run: (w) => ({
        bars: w.kingdoms.map((k) => bar(t(k.name, k.nameEn), r4(collectionRatio(taxCapacity(w, k.id), kingdomPeople(w, k.id))), 'pct', 1)),
      }),
    },
    related: ['admin-capacity', 'tax-laws'], seenIn: ['finance'], source: ['economy.ts collectionRatio'], design: ['9.1'],
  },
  {
    id: 'admin-capacity', category: 'state',
    params: [p('peoplePerLevel', () => TAX_PEOPLE_PER_LEVEL, 'people'), tune('adminScale'), tune('adminStart'),
      p('gentryPerHereditaryLevel', () => getMethod('admin', 'admin_hereditary').workers.gentry ?? 0, 'people'),
      p('skilledPerProfessionalLevel', () => getMethod('admin', 'admin_professional').workers.skilled ?? 0, 'people'),
      p('paperPerProfessionalLevelDay', () => getMethod('admin', 'admin_professional').inputs.paper ?? 0, 'good')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx);
        const admins = w.buildings.filter((b) => b.typeId === 'admin' && regionById(w, b.regionId).kingdomId === k.id);
        return {
          rows: [row('capacity', Math.round(taxCapacity(w, k.id)), 'people'), row('population', Math.round(kingdomPeople(w, k.id)), 'people')],
          bars: admins.map((b) => bar(t(`${regionById(w, b.regionId).name} ${b.level}`, `${regionNameEn(b.regionId)} ${b.level}`), Math.round(adminCapacityOf(b)), 'people')),
        };
      },
    },
    related: ['collection', 'input-fill', 'ai-gov-inputs', 'ai-methods'], seenIn: ['finance', 'region'], source: ['finance.ts adminCapacityOf', 'data.ts admin'], design: ['9.1'],
  },
  {
    id: 'budget-steps', category: 'state',
    params: [tune('taxLevels', 'x'), tune('govWageLevels', 'x'), tune('welfareLevels')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), bp = budgetPreview(w, k.id);
        return {
          rows: [row('taxWagesWelfare', `${k.budget.tax} · ${k.budget.wages} · ${k.budget.welfare}`), row('weeklyNet', bp.net, 'florin')],
          bars: bp.lines.map((l) => bar(l.key, l.weekly, 'florin')),
        };
      },
    },
    related: ['tax-levels', 'state-wages', 'research', 'treasury', 'ai-budget'], seenIn: ['finance'], source: ['finance.ts spendBudget', 'budget.ts budgetPreview'], design: ['9.2'],
  },
  {
    id: 'research', category: 'state',
    params: [tune('researchBase', 'pt'), tune('researchPerHigher', 'pt')],
    example: () => {
      const w = exampleWorld(), k = w.kingdoms[0], higher = kingdomSchooled(w, k.id).higher, pts = researchPoints(w, k.id);
      return {
        inputs: [row('startingHigherSchooled', r4(higher), 'pct'), row('tier1Tech', TECH_COST[1], 'pt')],
        steps: [row('pointsPerWeek', r2(pts), 'pt')],
        result: [row('weeksToATier1', Math.ceil(TECH_COST[1] / pts), 'week')],
      };
    },
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k), cur = gov?.research.current, pts = researchPoints(w, k.id);
        const left = cur ? Math.max(0, (TECHS.find((x) => x.id === cur)?.cost ?? 0) - (gov!.research.progress[cur] ?? 0)) : 0;
        return { rows: [row('higherSchooled', r4(kingdomSchooled(w, k.id).higher), 'pct'), row('pointsPerWeek', r2(pts), 'pt'), row('weeksLeft', cur ? Math.ceil(left / pts) : '-', 'week')] };
      },
    },
    related: ['tech', 'education', 'schools', 'ai-research'], seenIn: ['finance'], source: ['finance.ts researchPoints', 'finance.ts advanceResearch'], design: ['3.3', '9.2'],
  },
  {
    id: 'treasury', category: 'state',
    params: [tune('startTreasuryWeeks', 'week')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k), exp = k.expenseEma ?? 0;
        return { rows: [row('treasury', Math.round(gov?.cash ?? 0), 'florin'), row('debt', Math.round(gov?.debt ?? 0), 'florin'), row('weeklySpendingEma', Math.round(exp), 'florin'), row('weeksCovered', exp > 0 ? r2((gov?.cash ?? 0) / exp) : '-', 'week'), row('lastWeeksStateEnterprises', Math.round(k.lastBudget?.firms ?? 0), 'florin'), row('ofWhichConstructionOffice', Math.round(k.lastBudget?.office ?? 0), 'florin'), row('lastWeeksCrownConstruction', Math.round(k.lastBudget?.build ?? 0), 'florin'), row('lastWeeksPrivateConstructionFees', Math.round(k.lastBudget?.fees ?? 0), 'florin')] };
      },
    },
    related: ['budget-steps', 'ai-budget', 'mint'], seenIn: ['finance'], source: ['finance.ts spendBudget', 'budget.ts budgetPreview', 'budget.ts budgetDrill'], design: ['9', '9.2'],
  },
  {
    id: 'welfare', category: 'state',
    params: [tune('welfareLevels'), tune('lawDays', 'day'), tune('welfareCap', 'x'), p('welfareSteps', () => BUDGET_STEPS), p('revenueSharePerStep', () => `${Math.round(TUNE.welfareCap / BUDGET_STEPS * 100)}%`)],
    live: {
      pick: ['kingdom', 'region'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), reg = w.regions.find((x) => x.id === ctx.regionId) ?? w.regions.find((x) => x.kingdomId === k.id)!;
        const T = welfareTarget(k.budget.welfare);
        return {
          rows: [row('welfareLaw', `${k.welfareLaw}${k.lawChange?.welfare ? ' → ' + k.lawChange.welfare.to : ''}`), row('targetSol', T),
            row('targetIncomePerHeadThis', r2(welfareIncome(reg, T)), 'florin'),
            row('lastWeeksWelfare', Math.round(k.lastBudget?.welfare ?? 0), 'florin'), row('welfareCapThisWeek', Math.round(welfareCapDaily(k) * 7), 'florin')],
          bars: (['poor', 'wage', 'universal'] as const).map((l) => bar(t(l, l), -Math.round(welfareWeekly(k, l, k.budget.welfare)), 'florin')),
        };
      },
    },
    related: ['budget-steps', 'wealth', 'ai-welfare', 'treasury'], seenIn: ['finance'], source: ['welfare.ts payWelfare', 'policy.ts startLawChange'], design: ['9.5'],
  },
  {
    id: 'interest-groups', category: 'state',
    params: [p('intelligentsiaPerSchooledShare', () => IG_SCHOOLED_WEIGHT), p('intelligentsiaSchooledFloor', () => IG_SCHOOLED_MIN, 'pct'), p('votingLaw', () => VOTING_NAMES[DEFAULT_VOTING_LAW].ko),
      p('stanceCap', () => IG_STANCE_CAP), p('lawChangeShock', () => IG_CHANGE_STEPS.join(' / ')), p('shockFadesOver', () => IG_CHANGE_DAYS, 'day'), p('shockCap', () => IG_CHANGE_CAP),
      p('livingStandardFactor', () => IG_SOL_PER, 'x'), p('livingStandardCap', () => IG_SOL_CAP), p('approvalCap', () => IG_APPROVAL_CAP),
      p('powerful', () => IG_POWERFUL, 'pct'), p('marginalised', () => IG_MARGINAL, 'pct'),
      p('angry', () => IG_MOOD_AT.angry), p('unhappy', () => IG_MOOD_AT.unhappy), p('happy', () => IG_MOOD_AT.happy), p('loyal', () => IG_MOOD_AT.loyal),
      p('industrialistsPerYearOfLiving', () => IG_FUND_WEIGHT), p('industrialistsShareAttractionCap', () => IG_FUND_MAX),
      p('crownSupportPerStep', () => LAW_CROWN_PER_STEP, 'pct'), p('oppositionLoyalHappyNeutral', () => LAW_OPPOSE_MULT.neutral, 'x'), p('oppositionUnhappy', () => LAW_OPPOSE_MULT.unhappy, 'x'), p('oppositionAngry', () => LAW_OPPOSE_MULT.angry, 'x')],
    example: () => {
      const m = VOTE_MOD[DEFAULT_VOTING_LAW];
      return {
        inputs: VOTING_LAWS.map((v) => row(t(VOTING_NAMES[v].ko, VOTING_NAMES[v].en), `${VOTE_MOD[v].peasant} / ${VOTE_MOD[v].unskilled} / ${VOTE_MOD[v].skilled} / ${VOTE_MOD[v].gentry} / ${VOTE_MOD[v].aristocrat}${v === 'census' ? ' (+ 기초 졸업자 비율)' : ''}`)),
        steps: [row('votingModifierTenantLabourerSkilled', '-')],
        result: [row('highNobleLabourerUnderThe', r2(m.aristocrat / m.unskilled), 'x')],
      };
    },
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), st = interestGroups(w, k.id);
        const wl = ['none', 'poor', 'wage', 'universal'] as const, i = wl.indexOf(k.welfareLaw);
        const c = lawChance(w, k.id, 'welfare', wl[i === 0 ? 1 : i - 1]);
        return {
          bars: st.groups.map((g) => bar(t(g.name, g.nameEn), r2(g.clout), 'pct', 1)),
          rows: [...st.groups.map((g) => row(t(g.name, g.nameEn), `${r2(g.approval)} (${g.mood})`)), row('chanceOfAOneStep', r2(c.chance), 'pct')],
        };
      },
    },
    related: ['tax-laws', 'invest-law', 'welfare'], seenIn: [], source: ['interestGroups.ts interestGroups', 'interestGroups.ts lawChance'], design: ['9.6'],
  },
  {
    id: 'schools', category: 'state',
    params: [p('tutorSeats', () => getMethod('school', 'school_tutor').seats ?? 0, 'people'), p('publicSeats', () => getMethod('school', 'school_basic').seats ?? 0, 'people'), p('startingSchool', () => START_SCHOOL_LEVELS, 'level')],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => {
          return bar(regionLabel(r), Math.round(schooling(w).get(r.id)!.seats), 'people');
        }),
      }),
    },
    related: ['education', 'ai-schools', 'research'], seenIn: ['region', 'finance'], source: ['pops.ts schooling', 'data.ts school'], design: ['3.3', '7.1'],
  },

  // ================================================================ AI
  {
    id: 'ai-overview', category: 'ai',
    params: [],
    related: ['ai-tax-law', 'ai-budget', 'ai-methods', 'ai-construction'], seenIn: [], source: ['ai.ts runAi'], design: ['10'],
  },
  {
    id: 'ai-tax-law', category: 'ai',
    params: [p('switchRatio', () => LAW_SWITCH, 'x'), p('cooldown', () => LAW_COOLDOWN, 'day'), tune('pollTaxIncomeCap', 'pct'), tune('lawSteer')],
    related: ['tax-laws', 'invest-law', 'owner-treasury'], seenIn: ['finance'], source: ['aiPolicy.ts chooseTaxLaw', 'finance.ts lawRevenue', 'policy.ts lawSteer', 'owners.ts chooseFunders'], design: ['10'],
  },
  {
    id: 'ai-budget', category: 'ai',
    params: [tune('treasuryLowWeeks', 'week'), tune('treasuryHighWeeks', 'week'), tune('doneWageMax'),
      p('administrationStaffedAt', () => ADMIN_STAFFED, 'pct')],
    related: ['budget-steps', 'treasury', 'ai-schools', 'ai-welfare'], seenIn: ['finance'], source: ['aiPolicy.ts adjustBudget'], design: ['10'],
  },
  {
    id: 'ai-welfare', category: 'ai',
    params: [tune('welfareWeeks', 'week'), p('switchFactor', () => WELFARE_SWITCH, 'x'), p('cooldown', () => WELFARE_COOLDOWN, 'day')],
    related: ['welfare', 'ai-budget'], seenIn: ['finance'], source: ['aiPolicy.ts adjustBudget', 'aiPolicy.ts raiseWelfare', 'aiPolicy.ts cutWelfare'], design: ['10', '9.5'],
  },
  {
    id: 'ai-methods', category: 'ai',
    params: [p('cooldown', () => SWITCH_COOLDOWN, 'day'), tune('adminFillRetry', 'pct'), tune('minStaffing', 'pct'),
      p('supplyThreshold', () => INPUT_SUPPLY_MIN, 'pct'),
      p('switchGain', () => SWITCH_GAIN, 'pct'), p('switchFloor', () => SWITCH_FLOOR), p('administrationSwitchGain', () => ADMIN_SWITCH_GAIN, 'pct'), p('rampUp', () => RAMP_WEEKS, 'week')],
    related: ['input-fill', 'admin-capacity', 'methods-rule'], seenIn: ['company'], source: ['ai.ts manageBuildings'], design: ['10'],
  },
  {
    id: 'ai-utilization', category: 'production',
    params: [tune('outputWeeks', 'week'), tune('outputStep', 'pct'), tune('outputBand', 'pct'), p('fillNeededToRaise', () => RAISE_FILL, 'pct'), p('utilisationFloor', () => MIN_UTILIZATION, 'pct'), p('restartMargin', () => RESTART_MARGIN, 'pct'), p('restartUtilisation', () => RESTART_UTILIZATION, 'pct')],
    related: ['reserves', 'profit', 'ai-reserve'], seenIn: ['company'], source: ['production.ts adjustOutput', 'ai.ts manageBuildings'], design: ['7.1'],
  },
  {
    id: 'ai-research', category: 'ai',
    params: [p('randomSpread', () => AI_JITTER, 'pct')],
    related: ['tech', 'research'], seenIn: ['finance'], source: ['aiPolicy.ts planResearch', 'outlook.ts techValue'], design: ['10'],
  },
  {
    id: 'ai-office', category: 'ai',
    params: [tune('officeUseFull', 'pct'), tune('officeTargetDays', 'day'), p('minBlock', () => OFFICE_BLOCK, 'level'), p('growthShare', () => OFFICE_GROWTH, 'pct'), tune('officeShrinkWeeks', 'week')],
    related: ['build-points', 'ai-demolition'], seenIn: ['company'], source: ['aiBuild.ts planConstruction', 'aiPolicy.ts reviewLevels'], design: ['10'],
  },
  {
    id: 'ai-construction', category: 'ai',
    params: [tune('startsPerWeek'), tune('minRoi', 'pct'), tune('minStaffing', 'pct'), p('staffingHorizon', () => STAFFING_HORIZON, 'day'), p('chunks', () => CHUNKS.join(' / ')), tune('localBias', 'pct'),
      tune('schoolTaxMax'),
      tune('aiMixedMethods'), p('alongsideLevelCap', () => MIXED_LEVELS, 'level')],
    related: ['ai-outlook', 'owner-treasury', 'land'], seenIn: ['company'], source: ['aiBuild.ts planConstruction', 'aiBuild.ts pickProject'], design: ['10'],
  },
  {
    id: 'ai-outlook', category: 'ai',
    params: [tune('investWage', 'x')],
    related: ['price-formula', 'ai-construction', 'substitution'], seenIn: [], source: ['outlook.ts valueMethod', 'outlook.ts marketOutlook'], design: ['10'],
  },
  {
    id: 'ai-demolition', category: 'ai',
    params: [tune('shrinkWeeks', 'week'), tune('aiAdminValue'), tune('tradeShrinkWeeks', 'week')],
    related: ['demolition', 'ai-swap', 'reserves'], seenIn: ['company'], source: ['aiPolicy.ts reviewLevels', 'aiPolicy.ts adminAverage'], design: ['10'],
  },
  {
    id: 'ai-reserve', category: 'ai',
    params: [p('weeksInARow', () => RESERVE_STREAK, 'week'), tune('shrinkWeeks'), tune('reserveGrowMax'), tune('reserveGrowFrom'),
      p('trialPriceMultiple', () => TRIAL_PRICE, 'x'), p('starvingFill', () => STARVE_FILL, 'pct'), tune('aiGlutSD', 'x'), tune('aiRebuildWait', 'week'), tune('aiLatentInput'), tune('starveWeeks', 'week')],
    related: ['reserves', 'ai-construction', 'ai-demolition'], seenIn: ['company'], source: ['aiBuild.ts reserveLevels', 'aiBuild.ts planTrials', 'economy.ts methodSD', 'economy.ts projectedSD', 'aiBuild.ts keepLast', 'aiBuild.ts latentWants', 'aiPolicy.ts crownPioneerPremium', 'aiBuild.ts growRegion', 'aiBuild.ts fundFromReserve', 'aiBuild.ts rebuildBlocked'], design: ['10'],
  },
  {
    id: 'ai-swap', category: 'ai',
    params: [tune('swapMult', 'x')],
    related: ['land', 'ai-demolition'], seenIn: ['company'], source: ['aiBuild.ts swapLand'], design: ['10'],
  },
  {
    id: 'ai-schools', category: 'ai',
    params: [tune('schoolTarget'), tune('schoolValue', 'florin'), tune('schoolTaxMax')],
    related: ['schools', 'education', 'ai-budget'], seenIn: ['finance'], source: ['aiPolicy.ts schoolValuation', 'aiPolicy.ts schoolWanted'], design: ['10'],
  },
  {
    id: 'ai-gov-inputs', category: 'ai',
    params: [],
    related: ['admin-capacity', 'ai-construction'], seenIn: ['company'], source: ['aiBuild.ts secureGovInputs'], design: ['10'],
  },
  {
    id: 'tuning', category: 'basics',
    params: [p('tuningValues', () => Object.keys(TUNE).length - TUNE_EXPERIMENTAL.length)],
    related: ['price-formula', 'tax-laws'], seenIn: [], source: ['data.ts TUNE'], design: ['11'],
  },
];

/** id → 항목 */
export const ENCYCLOPEDIA_BY_ID: Record<string, EncRule> = Object.fromEntries(ENCYCLOPEDIA.map((e) => [e.id, e]));

/**
 * 셈과 한 언어의 글을 합친 사전. 화면은 이것만 쓴다: 사전을 열 때 그 언어의 글 파일만 읽어 넘긴다.
 * 글이나 이름표가 빠져 있으면 키를 그대로 보인다 (시험이 막는다)
 */
export function encyclopediaBook(text: EncText, lang: EncLang): EncBook {
  const entries = ENCYCLOPEDIA.map((e): EncEntry => {
    const words = text.entries[e.id] ?? { title: e.id, rule: '' };
    const say = (l: EncLabel): string => {
      if (typeof l === 'string') return words.labels?.[l] ?? l;
      if (!('key' in l)) return l[lang];
      return (words.labels?.[l.key] ?? l.key).replace(/\{(\d+)\}/g, (m, i) => { const n = l.names[Number(i)]; return n === undefined ? m : say(n); });
    };
    const named = <T extends { label: EncLabel }>(list: T[]) => list.map((x) => ({ ...x, label: say(x.label) }));
    const { example, live } = e;
    return {
      ...e, title: words.title, rule: words.rule, formula: words.formula, params: named(e.params),
      example: example && (() => { const x = example(); return { inputs: named(x.inputs), steps: named(x.steps), result: named(x.result) }; }),
      live: live && { pick: live.pick, run: (w, ctx) => { const v = live.run(w, ctx); return { rows: v.rows && named(v.rows), bars: v.bars && named(v.bars) }; } },
    };
  });
  return {
    categories: ENC_CATEGORIES.map((id) => ({ id, title: text.categories[id] ?? id })), seenIn: text.seenIn,
    entries, byId: Object.fromEntries(entries.map((e) => [e.id, e])),
  };
}

/** 규칙·공식의 {n} 을 params[n] 의 값으로 채운다 (format 은 화면이 숫자를 쓰는 법) */
export function fillText(text: string, e: Pick<EncEntry, 'params'>, format: (v: number | string, unit: EncUnit) => string): string {
  return text.replace(/\{(\d+)\}/g, (_, i) => {
    const prm = e.params[Number(i)];
    return prm ? format(prm.value(), prm.unit ?? '') : `{${i}}`;
  });
}

/** live 의 기본 고르기 값 */
export function defaultCtx(w: World): EncCtx {
  const k = w.kingdoms[0];
  const r = w.regions.find((x) => x.kingdomId === k.id) ?? w.regions[0];
  return { regionId: r.id, good: 'grain', kingdomId: k.id, building: 'farm' };
}

/** 고를 수 있는 건물 (live 의 building 고르기용) */
export const ENC_BUILDINGS = BUILDING_TYPES.filter((b) => !b.auto).map((b) => b.id);
