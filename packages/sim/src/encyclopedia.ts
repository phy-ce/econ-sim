// 백과사전: 게임 규칙 전부를 짧은 항목으로 정리한다. 화면(packages/encyclopedia, 나중에 client)이 이 데이터만 그린다.
//
// 지키는 것:
// - 숫자는 옮겨 적지 않는다. params 는 코드의 상수(TUNE, data.ts 상수, 각 파일의 export const)를 읽는 함수다.
//   규칙 문장(rule)과 공식(formula)의 {0}, {1} … 은 params 값으로 채운다.
// - 예시(example)는 실제 sim 함수를 불러 계산한다 (priceFormula, collectionRatio, switchShare …).
// - live 는 돌고 있는 World 에서 지금 값을 읽는다. 세계를 바꾸지 않는다.
// - test/core/encyclopedia.test.ts 가 모든 함수가 도는지, id·related 가 맞는지, DESIGN.md 의 모든 절이 이어져 있는지,
//   TUNE 의 모든 키가 어느 항목에 실렸는지 확인한다. 규칙을 바꾸면 여기 항목도 같이 고친다.

import {
  BUILDING_BY_ID, BUILDING_TYPES, CLASS_DEFS, CONSUMPTION_PER_CAPITA, DEPENDENT_CONSUMPTION, GOODS, GOOD_IDS,
  HARVEST_KINDS, HARVEST_MAX_SEASONS, HARVEST_SEASON_DAYS, HARVEST_SPREAD, HARVEST_STEP, LAW_TECH, MAX_POINTS_PER_LEVEL_DAY, NEEDS, OWNERSHIP_SEATS,
OWNER_SEATS_PER_LEVEL, REGIONS, ATLAS_REGIONS, EXPANDED_REGIONS, STEP_PROFIT_MULT, BUILD_POINT_FACTOR, INDUSTRIES, INDUSTRY_SKILL_TOL, INDUSTRY_UPPER_INPUT_TOL, industryOf, SKILL_DEFS, SUBSISTENCE, tenantIncomeAtBase, tenantYield, TAX_PEOPLE_PER_LEVEL, TECHS, TECH_BY_ID, TECH_COST, TICKS_PER_WEEK, TICKS_PER_YEAR,
  GATED_GOODS, NEED_LUXURY_FROM, NEED_STANDARD_FROM, PLOT_JITTER, TIER_JITTER, TUNE, WORKFORCE_RATIO, getMethod, goodTechs, needsAt, rawMax, regionPerk, scaleBonus,
  buildPointsOf, TRADING_POST, TRADE_STEP_MULT, TRADE_ESCROW_SHARE, tradeReserveOf,
} from './data';
import {
  BASE_CREDIT, CARTAGE_RATE, RAIL_RATE, STATE_CREDIT_GDP, collectionRatio, companyById, constructionEstimate, creditLimit, efficiencyParts,
  harvestCondition, harvestFactor, holdingsOf, quakeLabel, quakeLostCells, kingdomGdp, levelOwnersOf, knownVeins, landFree, landUsed, moneyIdentity, netMinted, popSol,
  FLOW_ZERO, isOwnerBuilding, officeMargin, priceFormula, regionById, sellThrough, shareWage, shippingRate, staffing, totalMoney, wagesAt,
} from './economy';
import { borderCost, kingdomById, DEFAULT_TARIFF } from './kingdoms';
import {
  CARGO_DECAY, CARGO_MIN, FLOW_EMA, INVEST_RATE, PRICE_MAX, PRICE_MIN, PRICE_SPEED, SAVINGS_DRAW, SHIP_RATE, STALE_SIGNAL, SUBSTITUTION_EXP,
  basketCostAt, harvestShares, manorNeed, needSharesAt, splitHarvest, tenantIncomePerWorker, tenantSlackMult,
} from './market';
import {
  BASIC_SEAT_SHARE, BASIC_YEARS, GENERATION_LOSS, HIGHER_YEARS, basicOf, schooling, QUAL_DECAY, QUAL_FACTOR, QUAL_FROM, QUAL_RATE, SEVERE_STARVATION, STARVATION_LINE,
  birthRateAt, mortalityAt, workforce,
} from './pops';
import { HIRE_RATE, MARKET_WAGE_RANGE, MIGRATE_FULL, MIGRATE_MAX, MIGRATE_START, UNPAID_QUIT, WAGE_AVG_DAYS, subsistenceWage, switchShare } from './labor';
import { CREW_RATE, EXP_GAIN, MIN_UTILIZATION, RAISE_FILL, officeLoad } from './production';
import {
  DAILY_INTEREST, KEEP_SHARE, TREASURY_RELEASE, MINT_BASE, MINT_RATE, RESERVE_SHARE, kingdomSchooled, researchPoints, adminCapacityOf, reserveCap, taxCapacity, taxRates,
  weeklyOutputValue, RENT_ASSET_WEEKS,
} from './finance';
import { AI_JITTER, CHUNKS, INPUT_SUPPLY_MIN, MIXED_LEVELS, RESERVE_STREAK, STARVE_FILL, TRIAL_PRICE, LAW_COOLDOWN, LAW_SWITCH, WELFARE_COOLDOWN, WELFARE_SWITCH, OFFICE_BLOCK, OFFICE_GROWTH, STAFFING_HORIZON, SWITCH_COOLDOWN, SWITCH_GAIN, SWITCH_FLOOR, ADMIN_SWITCH_GAIN, ADMIN_STAFFED, PREMIUM_MAX, PREMIUM_STEP, RAMP_WEEKS, RESTART_MARGIN, RESTART_UTILIZATION, STATE_HIRE_PULL, TRIM_WAIT_WEEKS } from './ai';
import { budgetPreview } from './budget';
import { ownershipAssets } from './policy';
import { welfareCapDaily, welfareIncome, welfareTarget, welfareWeekly } from './welfare';
import {
  DEFAULT_VOTING_LAW, IG_APPROVAL_CAP, IG_CHANGE_CAP, IG_CHANGE_DAYS, IG_CHANGE_STEPS, IG_FUND_MAX, IG_FUND_WEIGHT, IG_SCHOOLED_MIN, IG_SCHOOLED_WEIGHT, IG_MARGINAL,
  IG_MOOD_AT, IG_POWERFUL, IG_SOL_CAP, IG_SOL_PER, IG_STANCE_CAP, LAW_CROWN_PER_STEP, LAW_OPPOSE_MULT, VOTE_MOD, VOTING_LAWS, VOTING_NAMES, interestGroups, lawChance,
} from './interestGroups';
import type { BudgetLineKey } from './budget';
import { MAX_CONCURRENT_CONSTRUCTIONS, MAX_LEVELS_PER_PROJECT } from './commands';
import { START_CASH, START_FIRM_CASH, START_OFFICE_LEVELS, START_SCHOOL_LEVELS, START_TECHS, START_TRADE_LEVELS, createWorld } from './world';
import { warmUp } from './tick';
import { regionNameEn } from './i18n';
import { bidFactor, clearAuction } from './allocation';
import { BUDGET_STEPS, DEFAULT_ALLOCATION, DEFAULT_PRICE_BAND, POP_CLASSES, SKILLS, wealthOf } from './types';
import type { Building, Company, GoodId, Kingdom, PopClass, Region, Skill, World } from './types';

// ---------------------------------------------------------------- 타입

export interface L10n { ko: string; en: string }
/** 화면이 숫자를 쓰는 법: florin 플로린, pct 비율(×100 %), x 배율, day 일, week 주, people 명, pt 포인트, level 레벨, good 개 */
export type EncUnit = 'florin' | 'pct' | 'x' | 'day' | 'week' | 'people' | 'pt' | 'level' | 'good' | '';
export interface EncRow { label: L10n; value: number | string; unit?: EncUnit }
export interface EncParam { label: L10n; value: () => number | string; unit?: EncUnit }
export interface EncExample { inputs: EncRow[]; steps: EncRow[]; result: EncRow[] }
export interface EncBar { label: L10n; value: number; max?: number; unit?: EncUnit }
export interface EncLiveView { rows?: EncRow[]; bars?: EncBar[] }
/** live 가 독자에게 고르게 하는 것 */
export type EncPick = 'region' | 'good' | 'kingdom' | 'building';
export interface EncCtx { regionId: number; good: GoodId; kingdomId: number; building: string }
export interface EncLive { pick: EncPick[]; run: (w: World, ctx: EncCtx) => EncLiveView }

export interface EncEntry {
  id: string;
  category: string;
  title: L10n;
  /** 한 줄 규칙. {n} 은 params[n] 값 */
  rule: L10n;
  /** 짧은 공식 (같은 {n} 치환) */
  formula?: string;
  params: EncParam[];
  example?: () => EncExample;
  live?: EncLive;
  related: string[];
  /** 게임에서 이 규칙이 보이는 창 (SEEN_IN 키) */
  seenIn: string[];
  /** 규칙이 있는 sim 파일 (관리자용) */
  source: string[];
  /** docs/DESIGN.md 의 절 번호 (DESIGN_SECTIONS 키) */
  design: string[];
}

export interface EncCategory { id: string; title: L10n }

// ---------------------------------------------------------------- 도우미

const t = (ko: string, en: string): L10n => ({ ko, en });
const p = (ko: string, en: string, value: () => number | string, unit: EncUnit = ''): EncParam => ({ label: t(ko, en), value, unit });
const row = (ko: string, en: string, value: number | string, unit: EncUnit = ''): EncRow => ({ label: t(ko, en), value, unit });
/** 법을 여는 기술 이름 (LAW_TECH) */
const lawTech = (law: keyof typeof LAW_TECH): string => { const id = LAW_TECH[law]; return id ? TECH_BY_ID[id]?.name ?? id : '-'; };
const bar = (label: L10n, value: number, unit: EncUnit = '', max?: number): EncBar => ({ label, value, unit, max });
const r2 = (x: number) => Math.round(x * 100) / 100;
const r4 = (x: number) => Math.round(x * 10000) / 10000;

type TuneKey = keyof typeof TUNE;
/** 항목에 실린 TUNE 키 (시험이 모든 키가 실렸는지 본다) */
export const TUNE_DOCUMENTED = new Set<TuneKey>();
/** 비교 실행용 손잡이: 기본값이 기능을 끄고 있어 규칙이 아니다 */
export const TUNE_EXPERIMENTAL: TuneKey[] = ['needMul',
  // 저택 지분 값에 짓는 공사 넣기의 비교 스위치 (2026-11-05, 기본 0, DESIGN 11)
  'manorNavBuilds',
  // 저택 상급 귀족 자리 규칙의 다른 후보 (DECISIONS 7-17, 기본 'econ' = 지금 규칙, 그 값들은 owner-buildings 항목에 있다)
  'nobleSeats', 'nobleSeatsPerLevel', 'nobleSeatsPerCell', 'nobleIncome', 'nobleSeatsLand', 'noblePerMille',
  // AI 수정 비교 (2026-10-22, 기본 0 = 지금 동작)
  'crownGdpReserve',
  // 곡물 S/D 세계 규칙 후보 (이슈 #11, DECISIONS 7-51, 기본 0 = 끔)
  'wageFloorWeeks', 'tenantSellRef', 'grainEatElast', 'tenantKindSigma'];

function showTune(v: unknown): number | string {
  if (typeof v === 'number') return Number.isFinite(v) ? v : '∞';
  if (Array.isArray(v)) return v.join(' / ');
  if (v && typeof v === 'object') return Object.entries(v as Record<string, number>).map(([k, x]) => `${k} ${x}`).join(' / ');
  return String(v);
}
/** TUNE 값을 읽는 조정값 줄 */
function tune(key: TuneKey, ko: string, en: string, unit: EncUnit = ''): EncParam {
  TUNE_DOCUMENTED.add(key);
  return { label: t(`${ko} (${key})`, `${en} (${key})`), value: () => showTune(TUNE[key]), unit };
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

/** 예산 미리보기 줄 이름 */
const BUDGET_LINE_LABELS: Record<BudgetLineKey, L10n> = {
  tax: t('세금', 'Taxes'), tariffs: t('관세', 'Tariffs'), mint: t('주조', 'Minting'), build: t('왕실 공사', 'Crown construction'),
  wages: t('정부 건물 임금', 'Government wages'), stateFirms: t('국영 사업 손익', 'State enterprises'), goods: t('정부 건물 원료', 'Government inputs'), interest: t('국채 이자', 'Bond interest'), welfare: t('복지', 'Welfare'),
};

// ---------------------------------------------------------------- 분류·창·DESIGN 절

export const ENC_CATEGORIES: EncCategory[] = [
  { id: 'basics', title: t('기본', 'Basics') },
  { id: 'market', title: t('시장과 교역', 'Markets and trade') },
  { id: 'production', title: t('생산과 건물', 'Production and buildings') },
  { id: 'construction', title: t('건설과 철거', 'Construction') },
  { id: 'labour', title: t('노동과 임금', 'Labour and wages') },
  { id: 'people', title: t('인구와 생활', 'Population and living') },
  { id: 'tenants', title: t('소작과 땅', 'Tenant farms') },
  { id: 'ownership', title: t('소유·배당·국채', 'Ownership and money') },
  { id: 'state', title: t('국가 재정', 'State finance') },
  { id: 'ai', title: t('AI 판단', 'AI decisions') },
];

/** 게임 창 (seenIn 키) */
export const SEEN_IN: Record<string, L10n> = {
  map: t('지도', 'Map'),
  region: t('지역', 'Region'),
  market: t('시장', 'Market'),
  resource: t('자원 상세', 'Resource inspector'),
  pops: t('인구', 'Population'),
  workforce: t('일자리', 'Workforce'),
  company: t('회사', 'Company'),
  finance: t('재정', 'Finance'),
  alerts: t('알림', 'Notifications'),
  charts: t('그래프', 'Charts'),
};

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

export const ENCYCLOPEDIA: EncEntry[] = [
  // ================================================================ 기본
  {
    id: 'time-money', category: 'basics', title: t('시간과 화폐', 'Time and money'),
    rule: t('1틱은 하루, 1주는 {0}일, 1년은 {1}일이다. 화폐는 플로린(ƒ) 하나다.', 'One tick is a day, a week is {0} days, a year is {1} days. The only currency is the florin (ƒ).'),
    params: [p('1주', 'Week', () => TICKS_PER_WEEK, 'day'), p('1년', 'Year', () => TICKS_PER_YEAR, 'day')],
    live: { pick: [], run: (w) => ({ rows: [row('지금 날짜', 'Day', w.tick, 'day'), row('지금 해', 'Year', Math.floor(w.tick / TICKS_PER_YEAR) + 1), row('대륙 화폐', 'Money on the continent', r2(totalMoney(w)), 'florin')] }) },
    related: ['day-order', 'money-conservation'], seenIn: ['map'], source: ['data.ts', 'tick.ts'], design: ['1'],
  },
  {
    id: 'regions-kingdoms', category: 'basics', title: t('지역과 왕국', 'Regions and kingdoms'),
    rule: t('기존 지도는 {0}개, 확장 지도는 {2}개 지역을 {1}개 왕국이 나눠 갖는다. 지역마다 시장이 하나다. 왕국 분할은 시드로 정한다.', '{1} kingdoms share {0} regions on the classic map or {2} on the expanded map. Each region has one market. The split depends on the seed.'),
    params: [p('기존 지역 수', 'Classic regions', () => REGIONS.length), p('왕국 수', 'Kingdoms', () => exampleWorld().kingdoms.length), p('확장 지역 수', 'Expanded regions', () => EXPANDED_REGIONS.length)],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => bar(t(`${r.name} · ${kingdomById(w, r.kingdomId).name}`, `${regionNameEn(r.id)} · ${kingdomById(w, r.kingdomId).nameEn}`), Math.round(regionPeople(w, r.id)), 'people')),
      }),
    },
    related: ['start-state', 'pops'], seenIn: ['map', 'region'], source: ['world.ts', 'data.ts'], design: ['1'],
  },
  {
    id: 'start-state', category: 'basics', title: t('시작 상태', 'Starting state'),
    rule: t('지역 티어가 인구·계층·교육·농지를 정하고 ±{0} 흔든다. 공장 부지는 지역마다 정해져 있고 ±{3}만 흔든다. 민간 상회는 {1}으로 시작한다. 왕국마다 인구가 가장 많은 지역이 수도다. 건축사무소·행정청·학교와 금고를 채운 민간 무역회사 {2}가 그곳에 있다. 은행은 없다. 게임이 시작되기 전에 {4}일 동안 시장·임금·세금·배당·왕실 예산(주조·이자·복지 포함)을 돌린다. 그동안 인구·건물·기술은 그대로이고 AI와 기상 조건은 없다. 시작 돈은 돌리기 전 값이고, 첫날 금고는 그 뒤의 값이다.', 'Region tiers set population, classes, education and farmland, jittered by ±{0}. Building plots are fixed per region, jittered by only ±{3}. Private houses start with {1}. Each kingdom\'s most populous region is its capital, with the construction office, administration, school and a private trading post of {2} with a full vault. There is no bank. Before the game starts, markets, wages, taxes, dividends and the crown budget (minting, interest and welfare included) run for {4} days. Population, buildings and technology stay as they are, with no AI and no harvest conditions. Starting money is the value before this run; day-one balances are what remains after it.'),
    params: [
      p('티어 흔들림', 'Tier jitter', () => TIER_JITTER, 'pct'), p('민간 상회 시작 현금', 'Private start cash', () => START_CASH, 'florin'),
      p('시작 무역회사 (왕국마다)', 'Starting trading post (per kingdom)', () => START_TRADE_LEVELS, 'level'),
      p('부지 흔들림', 'Plot jitter', () => PLOT_JITTER, 'pct'),
      tune('warmupDays', '시작 전 일수', 'Days before the start', 'day'),
      tune('startTreasuryWeeks', '시작 국고 (정부 건물 운영비 주 수)', 'Start treasury (weeks of government upkeep)', 'week'),
      p('시작 건축사무소', 'Starting construction office', () => START_OFFICE_LEVELS, 'level'),
      p('시작 학교 (왕실마다, 수도)', 'Starting school (per crown, capital)', () => START_SCHOOL_LEVELS, 'level'),
      p('시작 기술', 'Starting techs', () => START_TECHS.join(', ')),
      tune('startLumber', '시작 벌목장 (10만 명당)', 'Start lumber camps (per 100k)', 'level'), tune('startFiber', '시작 섬유 농장 (10만 명당)', 'Start fibre farms (per 100k)', 'level'),
      tune('startWorkshop', '시작 목공구 공방 (왕국마다, 수도)', 'Start wooden-tool workshop (per kingdom, capital)', 'level'),
      tune('startPopScale', '시작 인구 배율 (비교용, 건물·부지·돈은 그대로)', 'Starting population multiple (comparison; buildings, plots, money unchanged)', 'x'),
      tune('startPopLand', '농지는 원래 인구로 (1) / 줄인 인구로 (0)', 'Farmland from original (1) / scaled (0) population'),
    ],
    example: () => {
      const def = REGIONS[3], plots = (s: number) => Math.round((def.plot * (1 + s * PLOT_JITTER)) / 10) * 10;
      return {
        inputs: [row(`${def.name} 부지`, `${def.nameEn} plots`, def.plot, 'level'), row('부지 흔들림', 'Plot jitter', PLOT_JITTER, 'pct')],
        steps: [row('가장 적을 때', 'Lowest', plots(-1), 'level'), row('가장 많을 때', 'Highest', plots(1), 'level')],
        result: [row('시드와 상관없는 범위', 'Range across seeds', `${plots(-1)}–${plots(1)}`, 'level')],
      };
    },
    live: { pick: [], run: (w) => ({ rows: w.regions.map((r) => ({ label: regionLabel(r), value: `T${r.tier ?? '-'} · ${Math.round(regionPeople(w, r.id)).toLocaleString()}` })) }) },
    related: ['regions-kingdoms', 'tenant-farms', 'treasury', 'start-wealth'], seenIn: ['map', 'region'], source: ['world.ts', 'data.ts', 'tick.ts warmUp'], design: ['1'],
  },
  {
    id: 'day-order', category: 'basics', title: t('하루 순서', 'Order of a day'),
    rule: t('임금과 세금은 시장 전에 오간다. 그래서 그날 받은 임금으로 그날 산다. 오늘 만든 산출은 내일 팔린다. {0}일마다 주간 일(배당·AI·예산)을 한다.', 'Wages and taxes move before the market, so people spend today what they earned today. Today\'s output sells tomorrow. Every {0} days the weekly steps (dividends, AI, budget) run.'),
    formula: '명령 → 고용 → 임금 → 세금 → 수확 → 주문 → 체결 → 생산 → 완공 → 가격 → 자격 → 인구·이주 → 복지 → 교육 → (주간)',
    params: [p('주간 단계 간격', 'Weekly step interval', () => TICKS_PER_WEEK, 'day')],
    related: ['time-money', 'rounding', 'clearing'], seenIn: [], source: ['tick.ts'], design: ['2'],
  },
  {
    id: 'rounding', category: 'basics', title: t('보이는 소수 자리', 'Shown decimals'),
    rule: t('세계는 숫자를 반올림하지 않고 계산하고 저장한다. 화면과 기록(그래프·월간 지표·지난주 국정 수지)은 소수 둘째 자리까지 보인다. 임금은 센트 단위로 정한다.', 'The world computes and saves numbers without rounding. The screen and records (charts, monthly metrics, the state budget of last week) show two decimals. Wages are set in whole cents.'),
    params: [p('보이는 최소 단위', 'Smallest shown unit', () => 0.01)],
    related: ['money-conservation', 'idle-market'], seenIn: [], source: ['round.ts', 'economy.ts'], design: ['2'],
  },
  {
    id: 'money-conservation', category: 'basics', title: t('화폐 보존', 'Money conservation'),
    rule: t('대륙 총화폐 − (주조 + 국채 발행 − 상환 − 국채 이자)는 언제나 같다. 돈은 정해진 곳에서만 생기고 사라진다.', 'Total money − (minted + bonds issued − repaid − bond interest) never changes. Money is only created or destroyed in named places.'),
    formula: 'M_total − (mint + issued − retired − interest) = const',
    params: [],
    live: {
      pick: [], run: (w) => ({
        rows: [row('대륙 화폐', 'Money on the continent', r2(totalMoney(w)), 'florin'), row('국가가 만든 돈 (순)', 'Net created by states', r2(netMinted(w)), 'florin'),
          row('보존량', 'Conserved quantity', r2(moneyIdentity(w)), 'florin'), row('주인 없는 돈', 'Ownerless fund', r2(w.fund), 'florin')],
      }),
    },
    related: ['mint', 'banking', 'rounding'], seenIn: ['finance'], source: ['economy.ts moneyIdentity', 'round.ts'], design: ['9.4', '2'],
  },

  // ================================================================ 시장
  {
    id: 'goods', category: 'market', title: t('상품과 기본가', 'Goods and base prices'),
    rule: t('상품은 {0}가지다. 상품 1개는 자기 기본가만큼 필요를 채운다. 운송은 서비스라 저장·이동이 안 된다.', 'There are {0} goods. One unit fills need worth its base price. Transport is a service: it cannot be stored or shipped.'),
    params: [p('상품 수', 'Goods', () => GOOD_IDS.length), ...GOOD_IDS.map((g) => p(GOODS[g].name, GOODS[g].nameEn ?? g, () => GOODS[g].basePrice, 'florin'))],
    live: { pick: ['region'], run: (w, ctx) => { const r = regionOf(w, ctx); return { bars: GOOD_IDS.map((g) => bar(goodLabel(g), r2(r.market[g].price / GOODS[g].basePrice), 'x', PRICE_MAX)) }; } },
    related: ['price-formula', 'needs'], seenIn: ['market', 'resource'], source: ['data.ts GOODS'], design: ['6'],
  },
  {
    id: 'clearing', category: 'market', title: t('체결', 'Market clearing'),
    rule: t('지역 시장마다 그날 가격 하나로 체결한다. 체결량 = min(수요, 공급). 파는 쪽은 같은 비율로 팔고, 사는 쪽은 같은 비율로 받는다. 건물 산출은 그날 못 팔면 사라진다. 단, 싼 곡물을 필요 밖으로 더 사는 주문은 필요 주문이 다 찬 뒤 남는 물건만 받는다.', 'Each regional market clears at one daily price. Volume = min(demand, supply). Sellers sell, and buyers receive, the same fraction. Unsold building output is lost. Extra grain bought beyond need only gets what is left after need orders are filled.'),
    formula: 'sold = min(D, S);  seller share = sold / S;  buyer share = sold / D',
    params: [],
    example: () => ({
      inputs: [row('수요', 'Demand', 120, 'good'), row('공급', 'Supply', 100, 'good')],
      steps: [row('체결량', 'Volume', 100, 'good'), row('파는 쪽 판매율', 'Seller fill', 1, 'pct'), row('사는 쪽 충족', 'Buyer fill', r4(100 / 120), 'pct')],
      result: [row('남은 수요', 'Unmet demand', 20, 'good')],
    }),
    live: {
      pick: ['region', 'good'], run: (w, ctx) => {
        const mg = regionOf(w, ctx).market[ctx.good];
        return { rows: [row('오늘 수요', 'Demand today', r2(mg.demand), 'good'), row('오늘 공급', 'Supply today', r2(mg.supply), 'good'), row('체결', 'Sold', r2(mg.sold), 'good'), row('가격', 'Price', mg.price, 'florin')] };
      },
    },
    related: ['price-formula', 'trade', 'day-order', 'surplus-food'], seenIn: ['market', 'resource'], source: ['market.ts clearMarkets'], design: ['6'],
  },
  {
    id: 'bidding', category: 'market', title: t('입찰과 가격 변동폭', 'Bidding and the price band'),
    rule: t('생필품 배분법이 있는 왕국은 하루 두 번 입찰한다. 먼저 가계끼리 물건의 {0}까지, 그다음 모두가 남은 물건을 비싸게 부른 순서로 산다. 산 쪽은 부른 값을 내고, 그 평균이 시장 가격이며 판 쪽이 받는 값이다. 어제 못 산 비율만큼 올려 부르고, 다 샀으면 시장에 남은 비율만큼 내려 부른다. 하루 폭은 가격 변동폭법(±{1})이다.', 'Kingdoms with a distribution law hold two rounds a day. Households bid among themselves for up to {0} of the goods, then everyone bids for the rest, highest price first. Winners pay their bid; the average is the market price and what sellers receive. Buyers bid higher by the share they missed yesterday, or lower by the share left unsold if they got everything, within the price band law (±{1}).'),
    formula: 'bid = price × (1 + band × missed)  or  price × (1 − band × unsold)',
    params: [p('기본 배분율', 'Default household share', () => DEFAULT_ALLOCATION.share / 100, 'pct'), p('기본 변동폭', 'Default price band', () => DEFAULT_PRICE_BAND / 100, 'pct')],
    example: () => {
      const home = { qty: 60, price: 2 * bidFactor(0.5, 0, DEFAULT_PRICE_BAND), household: true, filled: 0 };
      const mill = { qty: 60, price: 2, household: false, filled: 0 };
      const result = clearAuction([home, mill], 100, DEFAULT_ALLOCATION.share);
      return {
        inputs: [row('공급', 'Supply', 100, 'good'), row('어제 가격', 'Yesterday price', 2, 'florin'), row('가계가 어제 못 산 비율', 'Household miss yesterday', 0.5, 'pct')],
        steps: [row('가계 주문가', 'Household bid', r2(home.price), 'florin'), row('가계 구매', 'Households buy', home.filled, 'good'), row('공장 구매', 'Factory buys', mill.filled, 'good')],
        result: [row('오늘 가격', 'Price today', r2(result.price), 'florin')],
      };
    },
    related: ['clearing', 'price-formula', 'surplus-food'], seenIn: ['market'], source: ['allocation.ts clearAuction', 'market.ts askPrice'], design: ['6'],
  },
  {
    id: 'price-formula', category: 'market', title: t('가격 공식', 'Price formula'),
    rule: t('목표가 = 기본가 × (1 + {0} × 쏠림). 쏠림 = (수요 − 공급) ÷ 작은 쪽, ±1로 자른다. 가격은 하루에 차이의 {1}씩 다가가고 기본가의 {2}~{3} 안에 있다.', 'Target = base × (1 + {0} × tilt), tilt = (demand − supply) ÷ the smaller one, clamped to ±1. Price moves {1} of the gap a day and stays within {2}–{3}× base.'),
    formula: 'target = base × (1 + {0} × clamp((D − S) / min(D, S), −1, 1))',
    params: [
      p('쏠림 계수', 'Tilt factor', () => r2(priceFormula('grain', 2, 1) / GOODS.grain.basePrice - 1)),
      p('하루 접근', 'Daily approach', () => PRICE_SPEED, 'pct'), p('하한', 'Floor', () => PRICE_MIN, 'x'), p('상한', 'Ceiling', () => PRICE_MAX, 'x'),
      p('수요·공급 이동평균 (하루)', 'Demand/supply EMA (daily)', () => FLOW_EMA, 'pct'),
    ],
    example: () => {
      const D = 120, S = 100, base = GOODS.grain.basePrice, target = priceFormula('grain', D, S);
      return {
        inputs: [row('상품', 'Good', GOODS.grain.name), row('기본가', 'Base price', base, 'florin'), row('수요 이동평균', 'Demand EMA', D, 'good'), row('공급 이동평균', 'Supply EMA', S, 'good')],
        steps: [row('쏠림 (120 − 100) ÷ 100', 'Tilt (120 − 100) ÷ 100', 0.2), row('목표가', 'Target', r2(target), 'florin'), row('어제 가격이 기본가면 하루 움직임', 'One day\'s move from base', r2((target - base) * PRICE_SPEED), 'florin')],
        result: [row('priceFormula(grain, 120, 100)', 'priceFormula(grain, 120, 100)', r2(target), 'florin')],
      };
    },
    live: {
      pick: ['region', 'good'], run: (w, ctx) => {
        const mg = regionOf(w, ctx).market[ctx.good], base = GOODS[ctx.good].basePrice;
        const target = priceFormula(ctx.good, mg.demandEma, mg.supplyEma);
        return {
          rows: [row('수요 이동평균', 'Demand EMA', mg.demandEma, 'good'), row('공급 이동평균', 'Supply EMA', mg.supplyEma, 'good'), row('목표가', 'Target', r2(target), 'florin'), row('가격', 'Price', mg.price, 'florin')],
          bars: [bar(t('하한', 'Floor'), r2(base * PRICE_MIN), 'florin', base * PRICE_MAX), bar(t('기본가', 'Base'), base, 'florin', base * PRICE_MAX), bar(t('가격', 'Price'), mg.price, 'florin', base * PRICE_MAX), bar(t('목표가', 'Target'), r2(target), 'florin', base * PRICE_MAX)],
        };
      },
    },
    related: ['clearing', 'idle-market', 'ai-outlook'], seenIn: ['market', 'resource'], source: ['economy.ts priceFormula', 'market.ts updatePrices'], design: ['6'],
  },
  {
    id: 'idle-market', category: 'market', title: t('거래 없는 시장', 'Markets with no trade'),
    rule: t('사고파는 사람이 없어지면 수요·공급 이동평균이 둘 다 하루 {0}씩 같은 비율로 줄어, 가격은 마지막 수급 비율의 가격에 머문다. 작은 쪽이 {1} 아래로 줄면 쏠린 쪽 끝으로 간다: 수요가 더 컸으면 상한, 공급이 더 컸으면 하한. 처음부터 거래가 없던 시장은 기본가 그대로다.', 'When nobody trades, the demand and supply EMAs both shrink {0} a day at the same rate, so price stays at the last supply-demand ratio. Once the smaller one falls below {1}, price drifts to the end it leaned to: ceiling if demand was larger, floor if supply was larger. A market that never traded stays at base.'),
    params: [p('이동평균 하루 비율', 'EMA daily weight', () => FLOW_EMA, 'pct'), p('거의 0', 'Near zero', () => FLOW_ZERO.toExponential(), 'good')],
    related: ['price-formula', 'rounding'], seenIn: ['market'], source: ['market.ts updatePrices'], design: ['6', '2'],
  },
  {
    id: 'trade', category: 'market', title: t('무역회사 교역', 'Trading posts'),
    rule: t('이웃 가격 × (1 − 운임률)이 현지 가격보다 높으면 그 지역 무역회사가 사서 다음 날 이웃에 판다. 그날 한 지역에서 사는 돈은 그 지역 무역회사 금고 × 가동률 × 작업 인원의 합까지이고, 모자라면 주문을 같은 비율로 줄인다. 무역회사가 없는 지역은 내보내지 못하지만 들여올 수는 있다. 판매 대금은 화물을 산 무역회사 금고로 간다. 남은 화물은 하루 {1} 상하고 {3} 아래로 줄면 없어지며, 가격 신호에는 {2}만 공급으로 센다.', 'If neighbour price × (1 − freight rate) beats the local price, the region\'s trading posts buy and sell next door the next day. A region buys at most the sum of its posts\' vault × utilisation × crew; orders shrink pro rata beyond that. Regions without a post cannot export but can import. Sale proceeds go to the vault of the post that bought the cargo. Unsold cargo spoils {1} a day and is gone below {3}; it counts only {2} as supply for prices.'),
    formula: 'q = min({0} × gap × flow, unmet × 1.2 + flow × 5%, local supply × 90%)',
    params: [p('가격차 1%당 유통량 배수', 'Flow multiple per 1% gap', () => SHIP_RATE), p('화물 부패 (하루)', 'Cargo spoilage (daily)', () => CARGO_DECAY, 'pct'), p('묵은 화물 신호', 'Stale cargo signal', () => STALE_SIGNAL, 'pct'), p('남는 화물 최소', 'Smallest kept cargo', () => CARGO_MIN, 'good')],
    live: {
      pick: ['good'], run: (w, ctx) => ({ bars: w.regions.map((r) => bar(regionLabel(r), r.market[ctx.good].price, 'florin', GOODS[ctx.good].basePrice * PRICE_MAX)), rows: w.regions.map((r) => row(r.name, regionNameEn(r.id), `+${r2(r.market[ctx.good].shippedIn)} / −${r2(r.market[ctx.good].shippedOut)}`)) }),
    },
    related: ['trading-post', 'freight', 'tariff', 'clearing'], seenIn: ['market', 'resource'], source: ['market.ts addTraderOrders'], design: ['6'],
  },
  {
    id: 'trading-post', category: 'market', title: t('무역회사 금고', 'Trading post vault'),
    rule: t('무역회사 1레벨의 유보액은 {0}이고 방식이 한 단계 오를 때마다 {1}배다. 금고가 레벨 × 유보액을 넘으면 넘는 돈은 그날 건물 매출로 회사에 가서 임금·배당에 쓰인다. 지을 때 공사비와 따로 레벨당 유보액의 {2}를 내서 공사에 묶고, 완공되면 금고 시작 돈이 된다. 공사를 취소하면 낸 곳으로 돌아가고, 헐리는 레벨 몫의 금고는 그 레벨 주인에게 간다. 무역회사는 민영화하지 않는다.', 'A trading post level holds a reserve of {0}, ×{1} per method step. Vault money above level × reserve goes to the company that day as building revenue, for wages and dividends. Building one also locks {2} of the base reserve per level, which becomes the starting vault; it is refunded if the project is cancelled, and each demolished level returns its share of the vault to that level\'s owner. Trading posts are not privatised.'),
    params: [tune('tradeReserve', '레벨당 유보액 (기본 방식)', 'Reserve per level (base method)', 'florin'), p('방식 단계 배율', 'Per-step multiple', () => TRADE_STEP_MULT, 'x'), p('공사에 묶는 돈 (유보액 대비)', 'Locked at construction (of reserve)', () => TRADE_ESCROW_SHARE, 'pct'), p('공사 포인트 (레벨당)', 'Construction points (per level)', () => buildPointsOf(TRADING_POST), 'pt')],
    example: () => ({
      inputs: [row('레벨', 'Levels', 2, 'level'), row('방식 단계 (장부 상회)', 'Method step (ledger firm)', 1)],
      steps: [row('레벨당 유보액', 'Reserve per level', r2(tradeReserveOf('trade_ledger')), 'florin')],
      result: [row('금고 상한', 'Vault cap', r2(2 * tradeReserveOf('trade_ledger')), 'florin')],
    }),
    live: { pick: [], run: (w) => ({ rows: w.buildings.filter((b) => b.typeId === TRADING_POST).map((b) => row(`${regionById(w, b.regionId).name} ${BUILDING_BY_ID[b.typeId].name}`, `${regionNameEn(b.regionId)} ${BUILDING_BY_ID[b.typeId].nameEn}`, `${r2(b.cash ?? 0)} / ${r2(b.level * tradeReserveOf(b.methodId))}`)) }) },
    related: ['trade', 'dividends', 'ai-construction'], seenIn: ['market', 'company'], source: ['data.ts tradeReserveOf', 'market.ts settlePosts', 'commands.ts startConstruction', 'production.ts progressDemolition'], design: ['6', '8'],
  },
  {
    id: 'freight', category: 'market', title: t('운송비', 'Freight cost'),
    rule: t('운송 서비스로 채운 몫은 화물가 {0} × (운송 가격 ÷ 기본가), 못 채운 몫은 짐꾼 운임 {1}이다. 짐꾼 운임은 그 지역 노동자 소득이 된다.', 'The share carried by transport service costs {0} × (transport price ÷ base) of cargo value; the rest goes by porters at {1}, paid to local labourers.'),
    formula: 'rate = rail × {0} × P_tr / base + (1 − rail) × {1}',
    params: [p('운송 조합 운임', 'Carters\' rate', () => RAIL_RATE, 'pct'), p('짐꾼 운임', 'Porter rate', () => CARTAGE_RATE, 'pct')],
    example: () => ({
      inputs: [row('운송 공급 ÷ 수요', 'Transport supply ÷ demand', 0.5, 'pct'), row('운송 가격 ÷ 기본가', 'Transport price ÷ base', 1, 'x')],
      steps: [row('운송 몫', 'Rail share', r2(0.5 * RAIL_RATE), 'pct'), row('짐꾼 몫', 'Porter share', r2(0.5 * CARTAGE_RATE), 'pct')],
      result: [row('운임률', 'Freight rate', r4(0.5 * RAIL_RATE + 0.5 * CARTAGE_RATE), 'pct')],
    }),
    live: { pick: [], run: (w) => ({ bars: w.regions.map((r) => bar(regionLabel(r), r4(shippingRate(w, r.id)), 'pct', CARTAGE_RATE)) }) },
    related: ['trade', 'tariff'], seenIn: ['market'], source: ['economy.ts shippingRate'], design: ['6'],
  },
  {
    id: 'tariff', category: 'market', title: t('관세', 'Tariffs'),
    rule: t('국경을 넘는 화물에는 도착 왕국의 수입 관세(기본 {0})와 출발 왕국의 수출 관세(기본 없음)가 같은 화물가에 붙고, 각자 자기 국고의 세입이 된다. 왕실은 상품과 상대국마다 세율을 정하거나 거래를 금지할 수 있다. 어느 한쪽이라도 금지하면 거래하지 못한다.', 'Cargo crossing a border pays the destination kingdom\'s import duty (default {0}) and the origin kingdom\'s export duty (none by default) on the same cargo value, each to its own treasury. The Crown can set the rate or ban trade per good and partner. A ban by either side stops the trade.'),
    params: [p('기본 관세', 'Default tariff', () => DEFAULT_TARIFF, 'pct')],
    live: {
      pick: ['region', 'good'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { rows: r.neighbors.map((n) => row(`${r.name} → ${regionById(w, n).name}`, `${regionNameEn(r.id)} → ${regionNameEn(n)}`, borderCost(w, r.id, n, ctx.good), 'pct')) };
      },
    },
    related: ['trade', 'freight', 'tax-laws'], seenIn: ['finance', 'market'], source: ['kingdoms.ts borderDuties'], design: ['6'],
  },

  // ================================================================ 생산
  {
    id: 'production', category: 'production', title: t('생산', 'Production'),
    rule: t('산출 = 방식 산출 × 레벨 × 가동률 × 작업 인원 × 투입 충족 × 효율 × 기상 배율. 작업 인원은 충원율을 하루 {0}씩 따라간다. 투입재는 2일분을 목표로 산다 (건축사무소는 그날 가동 비율의 2일분).', 'Output = method output × level × utilisation × crew × input fill × efficiency × weather. Crew follows staffing by {0} a day. Inputs are bought toward two days\' stock (construction offices: two days at today\'s load).'),
    formula: 'out = m.out × lvl × util × crew × fill × eff × harvest',
    params: [p('작업 인원 추종 (하루)', 'Crew catch-up (daily)', () => CREW_RATE, 'pct')],
    live: {
      pick: ['region'], run: (w, ctx) => ({
        bars: buildingsIn(w, regionOf(w, ctx).id).filter((b) => !BUILDING_BY_ID[b.typeId].auto).map((b) => bar(t(`${BUILDING_BY_ID[b.typeId].name} ${b.level}`, `${BUILDING_BY_ID[b.typeId].nameEn} ${b.level}`), r2(staffing(b)), 'pct', 1)),
      }),
    },
    related: ['input-fill', 'efficiency', 'methods-rule', 'harvest-conditions'], seenIn: ['region', 'company'], source: ['production.ts produce'], design: ['7', '7.1'],
  },
  {
    id: 'input-fill', category: 'production', title: t('투입 충족', 'Input fill'),
    rule: t('모든 건물의 산출과 역량은 가장 덜 채워진 원료 비율을 따른다: 생산품, 공사 포인트, 행정청 징세 한도, 학교 자리.', 'Every building\'s output and capacity follows its least-filled input: goods, construction points, tax capacity, school seats.'),
    formula: 'fill = min_g (bought_g ÷ needed_g)',
    params: [],
    example: () => ({
      inputs: [row('필요 목재', 'Timber needed', 3000, 'good'), row('산 목재', 'Timber bought', 2400, 'good'), row('필요 섬유', 'Fibre needed', 500, 'good'), row('산 섬유', 'Fibre bought', 500, 'good')],
      steps: [row('목재 비율', 'Timber ratio', 0.8, 'pct'), row('섬유 비율', 'Fibre ratio', 1, 'pct')],
      result: [row('투입 충족', 'Input fill', 0.8, 'pct')],
    }),
    live: {
      pick: ['region'], run: (w, ctx) => ({
        bars: buildingsIn(w, regionOf(w, ctx).id).filter((b) => Object.keys(getMethod(b.typeId, b.methodId).inputs).length > 0).map((b) => bar(buildingLabel(b.typeId), r2(b.last.inputFill), 'pct', 1)),
      }),
    },
    related: ['production', 'admin-capacity', 'schools', 'build-points'], seenIn: ['region', 'company'], source: ['production.ts produce'], design: ['7.1'],
  },
  {
    id: 'efficiency', category: 'production', title: t('효율', 'Efficiency'),
    rule: t('효율 = (0.4 + 0.6 × 숙련도) × 규모 × (1 + 지역 특산). 숙련도는 하루 {0}씩 오르고, 방식을 바꾸면 절반이 된다. 규모는 레벨당 +1%, 최대 {1}.', 'Efficiency = (0.4 + 0.6 × experience) × scale × (1 + regional perk). Experience rises {0} a day and halves on a method change. Scale is +1% per level, up to {1}.'),
    formula: 'eff = (0.4 + 0.6 × exp) × min(1.2, 1 + 0.01 × lvl) × (1 + perk)',
    params: [p('숙련도 하루 증가', 'Experience gain (daily)', () => EXP_GAIN, 'pct'), p('규모 최대', 'Scale cap', () => r2(scaleBonus(1000)), 'x')],
    example: () => {
      const exp = 0.5, lvl = 5, perk = regionPerk(2, 'farm');
      const e = (0.4 + 0.6 * exp) * scaleBonus(lvl) * (1 + perk);
      return {
        inputs: [row('숙련도', 'Experience', exp, 'pct'), row('레벨', 'Level', lvl, 'level'), row('강변 평야 농장 특산', 'River Plain farm perk', perk, 'pct')],
        steps: [row('숙련 부분', 'Experience part', r2(0.4 + 0.6 * exp), 'x'), row('규모 scaleBonus(5)', 'Scale scaleBonus(5)', scaleBonus(lvl), 'x')],
        result: [row('효율', 'Efficiency', r4(e), 'x')],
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
    id: 'profit', category: 'production', title: t('건물 손익', 'Building profit'),
    rule: t('손익 = 매출 − 원료 − 임금. 하루 5% 이동평균(profitEma)이 배당과 AI 판단의 기준이다.', 'Profit = revenue − inputs − wages. Its 5%-a-day moving average (profitEma) drives dividends and AI decisions.'),
    formula: 'profitEma = 0.95 × profitEma + 0.05 × profit',
    params: [],
    live: {
      pick: ['region'], run: (w, ctx) => ({
        rows: buildingsIn(w, regionOf(w, ctx).id).filter((b) => !BUILDING_BY_ID[b.typeId].auto).map((b) => ({ label: buildingLabel(b.typeId), value: r2(b.profitEma), unit: 'florin' as EncUnit })),
      }),
    },
    related: ['reserves', 'dividends', 'ai-utilization'], seenIn: ['company'], source: ['production.ts produce'], design: ['7.1'],
  },
  {
    id: 'methods-rule', category: 'production', title: t('건물 숫자 규칙', 'Building numbers rule'),
    rule: t('기본 임금(노동자 {0})은 모든 상품이 기본가일 때 소작농 1인 하루 소득 {23} × 바깥 소득 배율 {22}를 0.5 단위로 둥글게 한 값이다 (기술자·전문가는 그 1.5·4배). 기본가와 기본 임금에서 기본 방식은 이익률 {3}, 한 단계 오를 때마다 레벨당 이익이 {4}다. 일꾼 수와 원료 비중은 산업 유형마다 다르다: 1차는 {5}명에 원료 {9} 이하, 가공은 {6}명에 원료 {10}, 중공업은 {7}명(기술자 {13})에 원료 {11}, 숙련(사치품)은 {8}명(기술자 {14})에 원료 {12}, 운송은 {20}명에 원료 {21}. 단계가 오르면 일꾼은 줄고 기술자·전문가 비율과 공구·석탄·철·정밀 기기 사용이 는다. 농사와 벌목의 1단계는 맨손이고 2단계부터 공구를 쓴다. 공사 포인트는 기본 방식 하루 이익 × {15}. 사치품 방식은 혼합 방식이다: 일반품과 사치품을 함께 내고 (첫 단계 일반품이 사치품의 {24}배, 윗단계 {25}배), 이익률 {3}·단계 {4} 대신 기본가 이익을 같은 기술의 일반 방식 근처에 두며, 원료는 숙련 {12}와 가공 {10}을 사치품 값 비중으로 섞은 범위다.',
      'The labourer base wage ({0}) is the daily income of one tenant farmer at base prices for every good ({23}) × the outside income multiple {22}, rounded to 0.5 (skilled and experts get 1.5× and 4×). At base prices and wages the basic method has a {3} margin, and each step up multiplies profit per level by {4}. Headcount and input share depend on the industry type: primary {5} workers with inputs at most {9} of revenue, processing {6} workers with inputs {10}, heavy industry {7} workers ({13} skilled) with inputs {11}, skilled crafts (luxuries) {8} workers ({14} skilled) with inputs {12}, transport {20} workers with inputs {21}. Higher steps employ fewer people, a larger share of skilled workers and experts, and more tools, coal, iron and precision instruments. First-step farming and logging use bare hands; tools start at the second step. Construction points = basic daily profit × {15}. Luxury methods are mixed: they make normal and luxury goods together ({24}× as many normal goods as luxuries at the first step, {25}× at the upper step). Instead of the {3} margin and {4} step, their profit at base prices sits near the normal method of the same technology, and their input share is {12} and {10} blended by the luxury share of value.'),
    formula: 'margin = (Σ out × base − Σ in × base − Σ jobs × baseWage) ÷ revenue; input share = Σ in × base ÷ revenue',
    params: [
      p('노동자 기본 임금', 'Labourer base wage', () => SKILL_DEFS.unskilled.baseWage, 'florin'), p('기술자 기본 임금', 'Skilled base wage', () => SKILL_DEFS.skilled.baseWage, 'florin'),
      p('전문가 기본 임금', 'Expert base wage', () => SKILL_DEFS.expert.baseWage, 'florin'),
      p('기본 방식 이익률', 'Basic method margin', () => r4(methodMarginAtBase('farm', 'farm_basic').margin), 'pct'),
      p('단계당 이익 배율', 'Profit multiplier per step', () => STEP_PROFIT_MULT, 'x'),
      p('1차 기본 일꾼', 'Primary basic workers', () => INDUSTRIES.primary.workers, 'people'),
      p('가공 기본 일꾼', 'Processing basic workers', () => INDUSTRIES.processing.workers, 'people'),
      p('중공업 기본 일꾼', 'Heavy basic workers', () => INDUSTRIES.heavy.workers, 'people'),
      p('숙련 기본 일꾼', 'Skilled crafts basic workers', () => INDUSTRIES.luxury.workers, 'people'),
      p('1차 원료/매출 상한', 'Primary input share max', () => INDUSTRIES.primary.inputShare[1], 'pct'),
      p('가공 원료/매출', 'Processing input share', () => shareRange('processing')),
      p('중공업 원료/매출', 'Heavy input share', () => shareRange('heavy')),
      p('숙련 원료/매출', 'Skilled crafts input share', () => shareRange('luxury')),
      p('중공업 숙련 비율', 'Heavy skilled share', () => INDUSTRIES.heavy.skillShare, 'pct'),
      p('숙련 숙련 비율', 'Skilled crafts skilled share', () => INDUSTRIES.luxury.skillShare, 'pct'),
      p('공사 포인트 계수', 'Construction points factor', () => BUILD_POINT_FACTOR, 'x'),
      p('1차 숙련 비율', 'Primary skilled share', () => INDUSTRIES.primary.skillShare, 'pct'),
      p('가공 숙련 비율', 'Processing skilled share', () => INDUSTRIES.processing.skillShare, 'pct'),
      p('숙련 비율 허용 폭', 'Skilled share tolerance', () => INDUSTRY_SKILL_TOL, 'pct'),
      p('윗단계 원료 비중 허용 폭', 'Upper-step input share tolerance', () => INDUSTRY_UPPER_INPUT_TOL, 'pct'),
      p('운송 기본 일꾼', 'Transport basic workers', () => INDUSTRIES.transport.workers, 'people'),
      p('운송 원료/매출', 'Transport input share', () => shareRange('transport')),
      tune('wageOutside', '바깥 소득 배율', 'Outside income multiple', 'x'),
      p('기본가 소작 소득', 'Tenant income at base prices', () => r2(tenantIncomeAtBase()), 'florin'),
      p('혼합 첫 단계 일반품 ÷ 사치품', 'Mixed first step normal per luxury', () => getMethod('tailor', 'textile_tailor').outputs.cloth! / getMethod('tailor', 'textile_tailor').outputs.luxury_cloth!),
      p('혼합 윗단계 일반품 ÷ 사치품', 'Mixed upper step normal per luxury', () => getMethod('tailor', 'textile_tailor_steam').outputs.cloth! / getMethod('tailor', 'textile_tailor_steam').outputs.luxury_cloth!),
    ],
    example: () => {
      const farm = methodMarginAtBase('farm', 'farm_basic'), food = methodMarginAtBase('foodplant', 'food_manual');
      return {
        inputs: [row('곡물 농장 · 곡물 재배 (1차)', 'Grain farm · grain farming (primary)', getMethod('farm', 'farm_basic').workers.farmer + ' 농부 → 곡물 ' + getMethod('farm', 'farm_basic').outputs.grain),
          row('식료품 공장 · 수작업 가공 (가공)', 'Grocery plant · manual processing (processing)', `${getMethod('foodplant', 'food_manual').workers.unskilled}+${getMethod('foodplant', 'food_manual').workers.skilled} → 식료품 ${getMethod('foodplant', 'food_manual').outputs.food}`)],
        steps: [row('농장 매출', 'Farm revenue', farm.revenue, 'florin'), row('농장 임금', 'Farm wages', farm.wage, 'florin'), row('농장 원료', 'Farm inputs', farm.input, 'florin'),
          row('식료품 매출', 'Grocery revenue', food.revenue, 'florin'), row('식료품 임금', 'Grocery wages', food.wage, 'florin'), row('식료품 원료', 'Grocery inputs', food.input, 'florin')],
        result: [row('농장 이익률', 'Farm margin', r4(farm.margin), 'pct'), row('농장 원료/매출', 'Farm input share', r4(farm.input / farm.revenue), 'pct'),
          row('식료품 이익률', 'Grocery margin', r4(food.margin), 'pct'), row('식료품 원료/매출', 'Grocery input share', r4(food.input / food.revenue), 'pct')],
      };
    },
    live: {
      pick: ['building'], run: (_w, ctx) => {
        const def = BUILDING_BY_ID[ctx.building];
        const ms = def.methods.filter((m) => Object.keys(m.outputs).length > 0);
        return {
          rows: ms.map((m) => { const ind = industryOf(def.id, m.id), x = methodMarginAtBase(def.id, m.id); return row(m.name, m.nameEn ?? m.id, `${ind ? INDUSTRIES[ind].name : '-'} · 원료 ${Math.round((x.input / Math.max(1, x.revenue)) * 100)}%`); }),
          bars: ms.map((m) => bar(t(m.name, m.nameEn ?? m.id), r4(methodMarginAtBase(def.id, m.id).margin), 'pct', 0.6)),
        };
      },
    },
    related: ['buildings', 'production', 'tech', 'market-wage', 'classes'], seenIn: ['company'], source: ['data.ts BUILDING_TYPES', 'data.ts INDUSTRIES', 'data.ts ruleBaseWage', 'cli/methods_audit.ts', 'cli/rebasewage.ts'], design: ['7.1'],
  },
  {
    id: 'buildings', category: 'production', title: t('건물과 방식', 'Buildings and methods'),
    rule: t('건물은 {0}종이다. 방식마다 레벨당 일자리·원료·산출이 있다. 기술이 새 방식을 연다.', 'There are {0} building types. Each method sets jobs, inputs and outputs per level. Technologies unlock methods.'),
    params: [p('건물 종류', 'Building types', () => BUILDING_TYPES.length)],
    live: {
      pick: ['building'], run: (_w, ctx) => {
        const def = BUILDING_BY_ID[ctx.building];
        const fmt = (bag: Record<string, number | undefined>) => Object.entries(bag).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ') || '-';
        return {
          rows: [row('땅', 'Land', def.land ?? '-'), row('포인트', 'Points', buildPointsOf(def.id), 'pt'),
            ...def.methods.map((m) => ({ label: t(m.name, m.nameEn ?? m.id), value: `${fmt(m.workers)} | ${fmt(m.inputs)} → ${fmt(m.outputs)}${m.construction ? ` · ${m.construction}pt` : ''}${m.seats ? ` · ${m.seats} seats` : ''}${m.taxCapacity ? ` · ${m.taxCapacity}` : ''}${m.tech ? ` [${m.tech}]` : ''}` }))],
        };
      },
    },
    related: ['methods-rule', 'tech', 'land'], seenIn: ['company', 'region'], source: ['data.ts BUILDING_TYPES'], design: ['7.1'],
  },
  {
    id: 'tech', category: 'production', title: t('기술', 'Technology'),
    rule: t('기술은 {0}개, 4단계다. 단계별 연구 포인트 {1} / {2} / {3} / {4}. 기술은 왕국 단위이고 민간 상회는 왕실 기술을 그대로 쓴다. 기술은 생산 방식과 함께 세법·투자법 선택지와 주민 수요(운송·종이·정밀 기기)도 연다.', '{0} technologies in 4 tiers costing {1} / {2} / {3} / {4} research points. Technology is per kingdom; private houses use the crown\'s. Technologies also unlock tax and investment law options and resident demand for transport, paper and precision instruments.'),
    params: [p('기술 수', 'Techs', () => TECHS.length), p('1단계', 'Tier 1', () => TECH_COST[1], 'pt'), p('2단계', 'Tier 2', () => TECH_COST[2], 'pt'), p('3단계', 'Tier 3', () => TECH_COST[3], 'pt'), p('4단계', 'Tier 4', () => TECH_COST[4], 'pt')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const gov = govOf(w, kingdomOfCtx(w, ctx));
        if (!gov) return {};
        const cur = gov.research.current;
        return {
          rows: [row('아는 기술', 'Known', gov.research.known.length), row('연구 중', 'Researching', cur ?? '-')],
          bars: cur ? [bar(t('진행', 'Progress'), r2((gov.research.progress[cur] ?? 0) / (TECHS.find((x) => x.id === cur)?.cost ?? 1)), 'pct', 1)] : [],
        };
      },
    },
    related: ['research', 'ai-research', 'buildings', 'needs'], seenIn: ['finance'], source: ['data.ts TECHS', 'finance.ts advanceResearch'], design: ['7.1'],
  },
  {
    id: 'harvest-conditions', category: 'production', title: t('기상 조건', 'Harvest conditions'),
    rule: t('계절({0}일)마다 지역마다 {1} 확률로 가뭄·홍수·산불이 시작한다. 강도 1당 그 땅 산출 −{2}, 길이 1~{3}계절, 이웃에 {4} 확률로 번진다.', 'Each season ({0} days) each region has a {1} chance of drought, flood or wildfire. Each intensity point cuts that land\'s output by {2}; it lasts 1–{3} seasons and spreads to each neighbour with {4} chance.'),
    formula: 'factor = 1 − intensity × {2}',
    params: [
      p('계절', 'Season', () => HARVEST_SEASON_DAYS, 'day'), tune('harvestChance', '시작 확률', 'Start chance', 'pct'), p('강도 1당', 'Per intensity', () => HARVEST_STEP, 'pct'),
      p('최대 계절', 'Max seasons', () => HARVEST_MAX_SEASONS), p('번짐', 'Spread', () => HARVEST_SPREAD, 'pct'), tune('harvestIntensity', '강도 범위', 'Intensity range'),
      p('종류', 'Kinds', () => HARVEST_KINDS.map((k) => `${k.name}: ${k.lands.join('·')}`).join(' / ')),
    ],
    example: () => {
      const [lo, hi] = TUNE.harvestIntensity;
      return {
        inputs: [row('강도', 'Intensity', 4), row('강도 1당', 'Per intensity', HARVEST_STEP, 'pct')],
        steps: [row('범위', 'Range', `${lo}–${hi}`)],
        result: [row('산출 배율', 'Output factor', r2(1 - 4 * HARVEST_STEP), 'x')],
      };
    },
    live: {
      pick: [], run: (w) => ({
        rows: w.regions.map((r) => { const c = harvestCondition(w, r.id); return { label: regionLabel(r), value: c ? `${c.kind} −${Math.round(c.cut * 100)}% · ${c.end - w.tick}` : '-' }; }),
        bars: w.regions.map((r) => bar(regionLabel(r), r2(harvestFactor(w, r.id, 'arable')), 'x', 1)),
      }),
    },
    related: ['production', 'tenant-income', 'ai-construction'], seenIn: ['map', 'region', 'alerts'], source: ['economy.ts harvestCondition', 'data.ts HARVEST_*'], design: ['7.4'],
  },
  {
    id: 'forests-veins', category: 'production', title: t('산림·광맥과 탐광', 'Forests, veins and prospecting'),
    rule: t('산림과 광맥 잠재량은 지역 지형으로 고정이다. 시작에는 잠재량의 {0}만 안다. 계절마다 지역·자원마다 {1} 확률로 잠재량의 {2}를 더 찾는다. 광산은 찾은 광맥 안에서만 짓는다.', 'Forests and vein potential are fixed by terrain. At start {0} of the potential is known. Each season, each region and resource has a {1} chance to find {2} more. Mines are built only on found veins.'),
    params: [tune('prospectStart', '시작 탐광 비율', 'Known at start', 'pct'), tune('prospectChance', '탐광 확률', 'Prospect chance', 'pct'), tune('prospectFind', '한 번에 찾는 몫', 'Find size', 'pct')],
    example: () => {
      const def = REGIONS.find((r) => r.id === 6)!;
      return {
        inputs: [row('북부 광산지대 철 잠재량', 'Northern Mining iron potential', def.veins.iron, 'level')],
        steps: [row('시작 비율', 'Start share', TUNE.prospectStart, 'pct')],
        result: [row('시작 광맥 (10 단위)', 'Known at start (10s)', knownVeins(def.veins).iron, 'level')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), def = ATLAS_REGIONS.find((d) => d.id === r.id)!;
        return { bars: [bar(t('철 찾음', 'Iron found'), r.deposits.iron, 'level', Math.max(1, def.veins.iron)), bar(t('석탄 찾음', 'Coal found'), r.deposits.coal, 'level', Math.max(1, def.veins.coal)), bar(t('산림', 'Forest'), r.land.forest, 'level')] };
      },
    },
    related: ['land', 'buildings'], seenIn: ['region', 'alerts'], source: ['economy.ts prospect', 'data.ts REGIONS'], design: ['7.5'],
  },

  // ================================================================ 건설
  {
    id: 'build-points', category: 'construction', title: t('건설 포인트', 'Construction points'),
    rule: t('모든 공사는 왕실 건축사무소의 포인트로 짓는다. 포인트의 절반은 왕실 공사, 절반은 민간 공사에 순서대로 준다. 한 공사는 레벨당 하루 {0}점까지 받는다. 사무소는 그날 맡은 공사에 필요한 포인트만 만들고, 그만큼의 자재만 쓰고 산다 (일자리·임금은 그대로). 사무소가 {1}일 넘게 쉬면 인부를 해산한다.', 'All construction uses the crown\'s construction-office points: half to crown projects, half to private ones, in queue order. A project takes at most {0} points per level per day. Offices make only the points their projects can take that day, and use and buy only those materials (jobs and wages stay). An office idle for more than {1} days disbands its crew.'),
    formula: 'points = method pts × level × util × crew × eff × fill × load; load = min(1, Σ projects min(level × max, left) ÷ capacity)',
    params: [p('레벨당 하루 최대', 'Max per level per day', () => MAX_POINTS_PER_LEVEL_DAY, 'pt'), tune('officeIdleDays', '쉬는 유예', 'Idle grace', 'day'), tune('buildCostMult', '공사 포인트 배율', 'Build points multiplier')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k);
        if (!gov) return {};
        const est = constructionEstimate(w, gov, 'farm');
        return { rows: [row('하루 능력', 'Capacity per day', r2(est.pointsPerDay), 'pt'), row('오늘 가동 비율', "Today's load", r2(officeLoad(w, gov)), 'pct'), row('다 가동할 때 하루 비용', 'Cost per day at full load', r2(est.costPerDay), 'florin'), row('대기 공사', 'Queued projects', w.constructions.filter((c) => kingdomById(w, regionById(w, c.regionId).kingdomId) === k).length)] };
      },
    },
    related: ['build-cost', 'ai-office', 'input-fill'], seenIn: ['company', 'finance'], source: ['production.ts allocateConstruction', 'production.ts officeLoad', 'economy.ts builderOf'], design: ['8'],
  },
  {
    id: 'build-cost', category: 'construction', title: t('공사비', 'Construction cost'),
    rule: t('건축사무소의 매출은 지은 포인트 × 포인트당 값이다. 포인트당 값은 왕국마다 하나이고, 사무소가 일꾼과 자재를 다 받고 다 돌 때의 하루 비용(임금 + 자재) ÷ (1 − 이익률) ÷ 그때의 포인트다. 놀거나 자재가 모자라도 값은 오르지 않고 그 손해는 사무소가 진다. 왕실 것이든 민간 것이든 그 왕국 공사를 함께 짓고, 왕실 공사도 같은 값을 내며, 매출은 지은 만큼 나눠 받는다. 이익률은 방식 단계에 따라 {0} / {1} / {2}다 (목조 / 목재 비계 / 철골). 사무소는 다른 왕실 건물처럼 이익을 유보 자산에 쌓고 나머지를 국고에 남긴다. 민간은 낼 현금만큼만 포인트를 받는다. 왕실 공사는 국고가 자기 사무소에 내므로 국고의 실제 공사비는 사무소 운영비다.', 'A construction office earns points built × price per point. Each kingdom has one price: the offices\' daily cost (wages + materials) with every worker and all materials ÷ (1 − margin) ÷ the points made then. Idle time or missing materials never raise the price; the office bears that loss. Crown and private offices work on the kingdom\'s projects together, crown projects pay the same price, and the revenue is shared by points built. The margin depends on the method stage: {0} / {1} / {2} (timber / scaffolding / iron frames). Like other crown buildings, the office puts part of its profit into a reserve and leaves the rest in the treasury. Private builders only get as many points as they can pay for. Crown projects pay the crown\'s own office, so the treasury\'s real cost is the office\'s upkeep.'),
    formula: 'price per point = Σ office (full wages + full materials) ÷ (1 − margin) ÷ Σ full points; office revenue = points built × price',
    params: BUILDING_BY_ID.builder.methods.map((m) => p(`${m.name} 이익률`, `${m.nameEn ?? m.id} margin`, () => officeMargin(m.id), 'pct')),
    example: () => {
      const w = exampleWorld(), k = w.kingdoms[0], gov = govOf(w, k)!;
      const firm = companyById(w, k.privateIds[0]) ?? gov;
      const est = constructionEstimate(w, gov, 'farm'), priv = constructionEstimate(w, firm, 'farm');
      return {
        inputs: [row('곡물 농장 포인트', 'Grain farm points', est.required, 'pt'), row('사무소 하루 능력', 'Office capacity/day', r2(est.pointsPerDay), 'pt'), row('다 가동할 때 사무소 하루 비용', 'Office cost/day at full load', r2(est.costPerDay), 'florin'), row('오늘 가동 비율', "Today's load", r2(officeLoad(w, gov)), 'pct')],
        steps: [row('포인트당 비용 (다 가동할 때)', 'Cost per point (at full load)', r2(est.costPerPoint), 'florin'), row('포인트당 값 (÷ (1 − 이익률))', 'Price per point (÷ (1 − margin))', r2(priv.feePerPoint), 'florin'), row('공사 일수', 'Days', r2(est.days), 'day')],
        result: [row('1레벨 수수료 (민간, 시드 1 첫날)', 'Fee for one level (private, seed 1, day 0)', Math.round(priv.cost), 'florin'), row('1레벨 사무소 운영비 (왕실 실제 비용)', 'Office upkeep for one level (crown\'s real cost)', Math.round(est.cost), 'florin')],
      };
    },
    related: ['build-points', 'privatize', 'reserves', 'treasury'], seenIn: ['company', 'finance', 'region'], source: ['economy.ts constructionEstimate', 'economy.ts officePrice', 'economy.ts officeFeeMult', 'production.ts allocateConstruction'], design: ['8'],
  },
  {
    id: 'land', category: 'construction', title: t('땅', 'Land'),
    rule: t('1레벨 = 1칸. 농지·산림·광맥·공장 부지가 있다. 공사 중인 칸도 쓰인 것으로 센다. 행정청·학교는 땅을 쓰지 않는다. 동시 공사 {0}건. 한 명령은 1~{1}레벨이고, 플레이어의 여러 레벨은 1레벨 공사로 나뉘어 들어가며 막히면 들어간 만큼만 남는다.', 'One level = one cell of farmland, forest, veins or building plots. Cells under construction count as used. Administration and schools use no land. Up to {0} concurrent projects. One order covers 1–{1} levels; a player order is split into one-level projects, and if blocked only those already placed remain.'),
    params: [p('동시 공사', 'Concurrent projects', () => MAX_CONCURRENT_CONSTRUCTIONS), p('한 명령 최대 레벨', 'Max levels per order', () => MAX_LEVELS_PER_PROJECT, 'level')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: (['arable', 'forest', 'ore', 'plot'] as const).map((l) => bar(t(l, l), landUsed(w, r.id, l), 'level', Math.max(1, landUsed(w, r.id, l) + landFree(w, r.id, l)))) };
      },
    },
    related: ['forests-veins', 'tenant-farms', 'ai-swap'], seenIn: ['region'], source: ['economy.ts landFree', 'commands.ts startProjects'], design: ['8'],
  },
  {
    id: 'privatize', category: 'construction', title: t('레벨 주인과 민영화', 'Level owners and privatisation'),
    rule: t('레벨마다 주인이 하나다: 국가, 또는 공사비를 낸 저택·금융가. 왕실이 지은 레벨은 국가 것이다. 왕실 건물(행정청·학교·무역회사 제외)에 민영화를 켜 두면 저택·금융가가 매주 건물마다 1레벨까지 산다. 공사나 철거가 걸린 건물은 끝날 때까지 팔리지 않는다. 값 = max(공사비 × 0.5, 공사비 + 그 레벨의 1년 이익). 금고가 값의 {0}배 이상이고 값 ÷ 1년 이익이 {1}년 이하일 때 산다. 산 레벨은 같은 지역 민간 건물로 옮긴다. 건축사무소를 다 팔아도 왕실 공사는 민간 사무소가 짓고 국고가 값을 낸다.', 'Every level has one owner: the state, or the manor or financial district that paid for it. Crown-built levels belong to the state. With privatisation on (not for administrations, schools or trading companies), manors and districts buy up to one level per building a week, but none while work or demolition is pending on it, at max(cost × 0.5, cost + one year of that level\'s profit), when their treasury is at least {0}× the price and the price is at most {1} years of profit. Bought levels move to the private building in the same region. With every construction office sold, private offices build the crown\'s projects and the treasury pays them.'),
    formula: 'price = max(cost × 0.5, cost + profitEma × 360 ÷ level)',
    params: [tune('privatizeMargin', '금고 배수', 'Treasury margin'), tune('privatizePayback', '회수 연수', 'Payback years'), tune('ownerTilt', '좋아하지 않는 종류 배율', 'Unfavoured kind weight', 'pct')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), rows: EncRow[] = [];
        for (const b of w.buildings) {
          if (b.regionId !== r.id) continue;
          for (const x of levelOwnersOf(w, b)) {
            const who = x.owner === 'state' ? t('국가', 'State') : t(`${regionById(w, x.regionId!).name} ${BUILDING_BY_ID[x.owner].name}`, `${regionNameEn(x.regionId!)} ${BUILDING_BY_ID[x.owner].nameEn}`);
            rows.push(row(`${BUILDING_BY_ID[b.typeId].name} ← ${who.ko}`, `${BUILDING_BY_ID[b.typeId].nameEn} ← ${who.en}`, x.levels, 'level'));
          }
        }
        return { rows };
      },
    },
    related: ['owner-buildings', 'owner-treasury', 'dividends'], seenIn: ['company'], source: ['economy.ts levelOwnersOf', 'ai.ts buyLevels', 'production.ts privatizeLevel'], design: ['8', '9.3'],
  },
  {
    id: 'tier-buildings', category: 'construction', title: t('티어와 승급', 'Tiers and upgrades'),
    rule: t('3D 지도에서는 티어가 다르면 언제나 다른 건물이다. 승급하면 그 레벨이 아래 티어 건물에서 빠져 윗 티어 건물에 더해지고, 윗 티어 건물이 일꾼을 새로 뽑는다. 공사 중에도 승급과 증설을 걸 수 있고, 증설은 주문한 티어로 완공된다. 한 건물에 건 승급과 철거를 합쳐 지금 레벨까지다. 승급은 새로 짓는 건설 포인트의 절반이 든다.', 'On the 3D map, each tier is always a separate building. Upgraded levels leave the lower-tier building and join the higher-tier one, which hires its own workers. Upgrades and expansions can be ordered while work is under way, and an expansion always finishes at the tier ordered. Upgrades and demolitions on a building cannot add up to more than its current levels. An upgrade takes half the construction points of a new level.'),
    params: [],
    related: ['build-points', 'demolition', 'ai-methods'], seenIn: ['company', 'region'], source: ['production.ts moveTierLevels', 'economy.ts freeLevels', 'commands.ts startConstruction', 'tradingPosts.ts growTradingPosts'], design: ['8'],
  },
  {
    id: 'demolition', category: 'construction', title: t('철거', 'Demolition'),
    rule: t('철거 대기 건물은 주마다 1레벨씩 헐린다 (민간 건물은 레벨을 가장 많이 가진 주인의 것부터). 자재의 {0}를 {1}일에 나눠 판다. 대금은 헐린 레벨의 주인이 받는다 (저택·금융가 금고 또는 국고).', 'Buildings marked for demolition lose one level a week (in private buildings, from the owner holding the most levels). {0} of their materials is sold over {1} days; proceeds go to the owner of that level (a manor or district treasury, or the crown).'),
    params: [tune('salvageShare', '회수 비율', 'Salvage share', 'pct'), tune('salvageDays', '파는 날 수', 'Sale days', 'day')],
    related: ['ai-demolition', 'ai-swap'], seenIn: ['company'], source: ['production.ts progressDemolition'], design: ['8'],
  },

  // ================================================================ 노동
  {
    id: 'best-seat', category: 'labour', title: t('가장 나은 자리로', 'Best-paying seat'),
    rule: t('사람은 자격이 되는 자리 중 1인당 소득이 가장 높은 곳으로 옮긴다. 자리마다 하루 max(3명, 자리의 {0})까지 뽑고 (3D 지도에서는 주마다 7일치를 한 번에), 좋은 자리부터 실업자 → 소득이 낮은 재직자 순으로 채운다.', 'People move to the best-paying seat they qualify for. Each seat hires up to max(3, {0} of seats) a day (on the 3D map, one week of hiring at a time), best seats first, unemployed first, then the lowest-paid employed.'),
    params: [p('하루 채용', 'Daily hiring', () => HIRE_RATE, 'pct')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), bars: EncBar[] = [];
        const sub = subsistenceWage(w, r);
        bars.push(bar(t('소작지', 'Tenant farm'), r2(sub), 'florin'));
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
    id: 'switching', category: 'labour', title: t('옮기는 마찰', 'Switching friction'),
    rule: t('실업자는 바로 옮긴다. 재직자는 새 소득이 지금의 {0}를 넘을 때만, 하루 {1} × (배율 − 1) ÷ 0.1, 최대 {2}씩 옮긴다.', 'The unemployed move at once. Employed people move only if the new income exceeds {0}× the current one, at {1} × (ratio − 1) ÷ 0.1 a day, up to {2}.'),
    formula: 'share = min({2}, {1} × (v/cur − 1) ÷ ({0} − 1))',
    params: [tune('switchPremium', '문턱', 'Threshold', 'x'), tune('switchRate', '기본 속도', 'Base rate', 'pct'), tune('switchMax', '최대 속도', 'Max rate', 'pct')],
    example: () => ({
      inputs: [row('지금 소득', 'Current income', 10, 'florin'), row('새 자리', 'New seat', 15, 'florin')],
      steps: [row('배율', 'Ratio', 1.5, 'x')],
      result: [row('switchShare(10, 15) 하루', 'switchShare(10, 15) per day', r4(switchShare(10, 15)), 'pct')],
    }),
    related: ['best-seat', 'migration'], seenIn: ['workforce'], source: ['labor.ts switchShare'], design: ['7.2'],
  },
  {
    id: 'layoffs', category: 'labour', title: t('해고와 이탈', 'Layoffs and quitting'),
    rule: t('건물이 없어지거나 자리가 줄면 넘치는 만큼 실업이 된다. 임금을 다 못 받은 건물은 하루 {0}가 떠난다. 노동자·농부 자리는 기술자·전문가 충원율 ÷ {1}까지만 채운다 ({1} = 0이면 끈다).', 'When a building or its seats disappear, the excess becomes unemployed. Unpaid buildings lose {0} of workers a day. Labourer and farmer seats fill only up to skilled/expert staffing ÷ {1} ({1} = 0 turns it off).'),
    params: [p('미지급 이탈', 'Unpaid quit', () => UNPAID_QUIT, 'pct'), tune('ratioGate', '충원 비율 문턱', 'Ratio gate')],
    related: ['best-seat', 'production'], seenIn: ['workforce'], source: ['labor.ts laborMarket'], design: ['7.2'],
  },
  {
    id: 'market-wage', category: 'labour', title: t('지역 시장 임금', 'Regional market wage'),
    rule: t('지역마다 직종마다 시장 임금이 하나 있고, 그 지역의 모든 임금 건물(왕실 생산 건물 포함)이 그것을 준다. AI 민간 상회와 잠재 수요 체인을 여는 AI 왕실 생산 건물은 그 지역 웃돈을 얹어 줄 수 있다 (상회 웃돈, 유보 자산으로 늘리고 줄이기). 임금은 맞는 임금 쪽으로 날마다 그 차이의 {3}만큼 움직인다: 맞는 임금은 오려는 사람이 자리 수와 같아지는 가장 낮은 임금이다 (아래 끝은 시작 임금 규칙, 위 끝은 바깥 소득 × {4}. 사람이 남으면 아래 끝, 임금을 더 올려도 더 올 사람이 없으면 다 오는 가장 낮은 임금). 오려는 사람 = 재직자 + 자격 있는 실업자 + 다른 자리에서 일하는 자격자 × 옮기는 비율(지금 소득, 시장 임금) ÷ 최대 비율. 손해 보는 생산 건물의 빈자리는 자리로 세지 않는다. 자리가 없으면 한 칸 아래 직종 임금 × 옮기는 문턱(노동자·농부는 소작 1인 소득 × 문턱)이고 시작 임금도 같다. 자격자가 없으면 움직이지 않는다. 기본 임금의 {0}~{1}배 안. 정부 건물은 그 지역 시장 임금 × 국영 임금 단계. AI 투자 판단은 지금 임금과 {2}일 이동평균 중 큰 값. 바깥 소득 = 시작 임금 규칙과 그 지역 배당 자리 1인 몫 × 옮기는 문턱 중 큰 값.', 'Each region has one market wage per job, paid by every wage building there (crown producers included). AI private firms, and AI crown producers opening a latent-demand chain, may add a regional premium on top (firm wage premium, growing and shrinking by reserves). The wage moves {3} of the gap to the clearing wage each day: the lowest wage at which willing equals seats (floor = the starting-wage rule, cap = outside income × {4}; with surplus people it is the floor, and if raising it brings no one more it is the lowest wage at which all who would come do). Willing = incumbents + qualified unemployed + qualified people working elsewhere × switch share(current income, market wage) ÷ max share. Vacancies of loss-making producers do not count as seats. With no seats it is the job below × the switch threshold (labourers and farmers: tenant income × threshold), as is the starting wage. With no qualified people it does not move. Kept within {0}–{1}× base wage. Government buildings pay the regional market wage × state-wage step. AI investment uses the larger of the current wage and its {2}-day moving average. Outside income = the larger of the starting-wage rule and one share of a regional dividend seat × switch threshold.'),
    formula: 'w ← w + f × (w* − w),  S(w*) = D,  w* ∈ [startWage, outside × span]',
    params: [p('안전 범위 최소', 'Safety floor', () => MARKET_WAGE_RANGE[0], 'x'), p('안전 범위 최대', 'Safety cap', () => MARKET_WAGE_RANGE[1], 'x'), p('투자 판단 이동평균', 'Investment moving average', () => WAGE_AVG_DAYS, 'day'), tune('wageTargetSpeed', '목표까지 하루 비율', 'Daily share of the gap', 'pct'), tune('wageTargetSpan', '목표 위 끝 배율', 'Target cap multiple', 'x')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx);
        const r = w.regions.find((x) => x.kingdomId === k.id && x.wages);
        if (!r) return {};
        return { rows: [row('지역', 'Region', r.id), row('노동자 시장 임금', 'Labourer market wage', r.wages!.unskilled, 'florin'), row('기술자 시장 임금', 'Skilled market wage', r.wages!.skilled, 'florin'), row('전문가 시장 임금', 'Expert market wage', r.wages!.expert, 'florin'), row('소작 1인 소득', 'Tenant income', subsistenceWage(w, r), 'florin')] };
      },
    },
    related: ['state-wages', 'best-seat', 'tenant-income', 'ai-wage-premium'], seenIn: ['workforce'], source: ['labor.ts updateMarketWages', 'labor.ts labourTable', 'economy.ts wagesAt'], design: ['7.3'],
  },
  {
    id: 'ai-wage-premium', category: 'ai', title: t('상회 웃돈', 'Firm wage premium'),
    rule: t('AI 민간 상회는 매주 지역마다 직종마다 웃돈을 정한다. 목표 = 바깥 소득 × 옮기는 문턱 ÷ 시장 임금 − 1 (0~{0}). 바깥 소득은 노동자·농부가 그 지역 소작 1인 소득, 위 직종은 한 칸 아래 직종이 그 상회에서 받는 임금이다. 그 지역 상회 건물 이익이 0 이하면 {1}씩 내리고, 웃돈이 목표보다 크면 목표까지 {1}씩 내리고, 빈자리가 있는데 고용이 줄거나 빈자리가 늘면 목표까지 {1}씩 올린다. 그 지역 상회 임금 = 시장 임금 × (1 + 웃돈).', 'Each AI private firm sets a premium per region and job every week. Target = outside income × switch threshold ÷ market wage − 1 (0–{0}). Outside income is the regional tenant income for labourers and farmers, and for higher jobs the wage the firm pays the job below. If its buildings there make no profit the premium falls by {1}; above target it falls by {1} toward the target; with vacancies and falling employment or rising vacancies it rises by {1} toward the target. Its wage there = market wage × (1 + premium).'),
    formula: 'target = clamp(outside × premium_switch / w_market − 1, 0, max)',
    params: [p('웃돈 상한', 'Premium cap', () => PREMIUM_MAX, 'pct'), p('한 주 폭', 'Weekly step', () => PREMIUM_STEP, 'pct')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), c = companyById(w, k.privateIds[0]);
        if (!c?.aiPremium) return {};
        return { bars: Object.entries(c.aiPremium).map(([rid, x]) => bar(regionLabel(w.regions.find((r) => r.id === Number(rid))!), r2(x.off.unskilled), 'pct', PREMIUM_MAX)) };
      },
    },
    related: ['market-wage', 'tenant-income', 'best-seat'], seenIn: [], source: ['ai.ts adjustPremium', 'economy.ts wagesAt'], design: ['7.3', '10'],
  },
  {
    id: 'ai-state-premium', category: 'ai', title: t('국영 웃돈', 'State wage premium'),
    rule: t('{0}가 0보다 크면 AI 왕실은 매주 지역마다 그 지역 정부 건물(행정청·건축사무소·학교)의 직종마다 웃돈을 정한다. 바깥 소득 = 그 지역 시장 임금과 다음 중 큰 쪽: 노동자·농부는 소작 1인 소득, 하급 귀족은 그 지역 저택의 하급 귀족 1인 몫 (저택 지분을 켜면(기본) 0 이라 시장 임금). 충원율이 {1} 아래면 웃돈을 바로 바깥 소득 × {2} ÷ 웃돈 전 국영 임금 − 1로 올리고, 차 있으면 바깥 소득 ÷ 웃돈 전 국영 임금 − 1까지 {3}씩 내린다. 웃돈은 0~{0}. 그 지역 국영 임금 = 시장 임금 × 단계 배율 × (1 + 웃돈). 플레이어 왕실은 이 웃돈이 없다.', 'With {0} above 0 the AI crown sets a premium every week for each job of its government buildings (administration, construction office, school) in each region. Outside income = the larger of the regional market wage and: the regional tenant income for labourers and farmers, one gentry share of the regional manor for gentry (0 with manor shares on, the default, so the market wage). If staffing is below {1} the premium jumps to outside income × {2} ÷ pre-premium state wage − 1; when staffed it falls by {3} toward outside income ÷ pre-premium state wage − 1. The premium stays within 0–{0}. State wage there = market wage × step multiplier × (1 + premium). The player crown has no such premium.'),
    formula: 'hire = clamp(outside × pull / (w_market × step) − 1, 0, max)',
    params: [tune('aiStatePremium', '국영 웃돈 상한', 'State premium cap', 'pct'), p('충원 기준', 'Staffed at', () => ADMIN_STAFFED, 'pct'), p('데려오는 배율', 'Hiring pull', () => STATE_HIRE_PULL, 'x'), p('한 주 내림 폭', 'Weekly cut', () => PREMIUM_STEP, 'pct')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), c = companyById(w, k.governmentId);
        if (!c?.statePremium) return {};
        return { bars: Object.entries(c.statePremium).map(([rid, x]) => bar(regionLabel(w.regions.find((r) => r.id === Number(rid))!), r2(Math.max(...SKILLS.map((s) => x[s]))), 'pct', Math.max(1, TUNE.aiStatePremium))) };
      },
    },
    related: ['state-wages', 'ai-budget', 'ai-wage-premium', 'shares'], seenIn: [], source: ['ai.ts adjustStatePremium', 'finance.ts applyStateWages'], design: ['7.3', '10'],
  },
  {
    id: 'state-wages', category: 'labour', title: t('국영 임금과 임금 지수', 'State wages and the wage index'),
    rule: t('왕실의 정부 건물(행정청·건축사무소·학교)은 국영 임금을 준다: 그 직종의 시장 임금 × 국영 임금 단계 배율({0}). 시장 임금은 그 지역 시장 임금이다. 왕실 생산 건물도 시장 임금이다 (AI 왕실은 잠재 수요 체인을 여는 지역에서 웃돈을 얹을 수 있다, 유보 자산으로 늘리고 줄이기 항목). AI 왕실은 그 지역 국영 웃돈만큼 더 준다: × (1 + 웃돈) (국영 웃돈 항목). 임금 지수(민간 노동자·농부 평균 임금 ÷ (그 지역 소작 1인 소득 × 옮기는 문턱))는 AI 왕실이 국영 임금 단계를 고르는 데만 쓴다.', 'Crown government buildings (administration, construction office, school) pay the state wage: the market wage of the job × state-wage step ({0}). The market wage is that region’s market wage. Crown producers pay market wages too (an AI crown may add a premium in regions where it opens a latent-demand chain, see Growing and shrinking by reserves). An AI crown also multiplies by (1 + its regional state premium) (see State wage premium). The wage index (private labourer and farmer wages ÷ (regional tenant income × switch threshold)) is only used by the AI crown to pick the state-wage step.'),
    formula: 'wage_s = marketWage_s × level × (1 + premium_s, AI crown only)',
    params: [tune('govWageLevels', '국영 임금 단계', 'State wage steps', 'x')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k);
        return { rows: [row('임금 지수', 'Wage index', k.wageIndex ?? 1, 'x'), row('국영 임금 단계', 'State wage step', k.budget.wages), row('국영 노동자 임금', 'State labourer wage', gov?.stateWages?.unskilled ?? 0, 'florin'), row('국영 기술자 임금', 'State skilled wage', gov?.stateWages?.skilled ?? 0, 'florin'), row('왕실 생산 노동자 임금', 'Crown producer labourer wage', gov?.wages.unskilled ?? 0, 'florin')] };
      },
    },
    related: ['budget-steps', 'market-wage', 'ai-state-premium'], seenIn: ['finance'], source: ['finance.ts updateWageIndex', 'finance.ts applyStateWages', 'economy.ts wagesAt'], design: ['9.2', '7.3'],
  },
  {
    id: 'migration', category: 'labour', title: t('이주', 'Migration'),
    rule: t('이웃 지역의 같은 직종이 1인당 자산과 생활 충족률(둘의 평균)에서 여기의 {0}를 넘으면 옮기기 시작하고 {1}에서 하루 {2}로 가장 빠르다. 일하는 pop은 그 {3} 속도다. 한 주에 한 번 7일치를 옮긴다. 옮긴 사람은 실업으로 시작한다. 상급 귀족은 옮기지 않는다.', 'If the same class next door is better off by {0} in assets per person and living needs met (averaged), people start moving, fastest at {1} with {2} a day. Employed pops move at {3} that speed. People move once a week, covering seven days at a time. Everyone arrives unemployed. High nobles never move.'),
    formula: 'score = (assets there ÷ here + needs met there ÷ here) ÷ 2',
    params: [p('시작 배율', 'Start ratio', () => MIGRATE_START, 'x'), p('최대 배율', 'Full ratio', () => MIGRATE_FULL, 'x'), p('하루 최대', 'Max daily', () => MIGRATE_MAX, 'pct'), tune('employedMigrate', '재직자 속도', 'Employed speed', 'x')],
    related: ['best-seat', 'food'], seenIn: ['pops', 'map'], source: ['labor.ts migrate'], design: ['3.5'],
  },

  // ================================================================ 인구
  {
    id: 'pops', category: 'people', title: t('pop과 노동 인구', 'Pops and workforce'),
    rule: t('pop은 (지역, 직종, 일터) 묶음이다. 노동 인구는 인구의 {0}이고, 부양가족은 노동 인구의 {1}만큼 소비한다. 그래서 1인당 소비 단위는 {2}다.', 'A pop is a (region, profession, workplace) group. The workforce is {0} of people; dependants consume {1}, so one person is {2} consumption units.'),
    params: [p('노동 인구 비율', 'Workforce share', () => WORKFORCE_RATIO, 'pct'), p('부양가족 소비', 'Dependant consumption', () => DEPENDENT_CONSUMPTION, 'x'), p('1인당 소비 단위', 'Units per person', () => CONSUMPTION_PER_CAPITA)],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: POP_CLASSES.map((c) => bar(classLabel(c), Math.round(w.pops.reduce((a, x) => a + (x.regionId === r.id && x.prof === c ? x.size : 0), 0)), 'people')) };
      },
    },
    related: ['classes', 'needs'], seenIn: ['pops', 'region'], source: ['pops.ts', 'data.ts'], design: ['3', '3.1'],
  },
  {
    id: 'classes', category: 'people', title: t('직종 8개', 'Eight professions'),
    rule: t('하층: 소작농·노동자·농부. 중층: 기술자·전문가·하급 귀족. 상층: 자본가·상급 귀족. 민간 건물의 귀족 자리는 임금이 없다. 상급·하급 귀족은 저택 지분 배당을 받는다 (저택 지분을 끄면 저택 자리 몫).', 'Lower: tenant farmers, labourers, farmers. Middle: skilled, experts, gentry. Upper: capitalists, high nobility. Noble seats in private buildings pay no wage; high nobles and gentry earn dividends on manor units (seat shares when manor shares are off).'),
    params: SKILLS.map((s) => p(`${SKILL_DEFS[s].name} 기본 임금`, `${SKILL_DEFS[s].nameEn} base wage`, () => SKILL_DEFS[s].baseWage, 'florin')),
    related: ['pops', 'qualifications', 'owner-buildings', 'manor-shares'], seenIn: ['pops', 'workforce'], source: ['data.ts SKILL_DEFS', 'economy.ts paysDividend'], design: ['3.2'],
  },
  {
    id: 'qualifications', category: 'people', title: t('자격', 'Qualifications'),
    rule: t('노동자·소작농 자리 위로는 그 직종 자격이 있어야 들어간다. 기술자 자격은 기초 과정, 전문가 자격은 고등 과정을 마치면 생긴다 (교육). 귀족과 자본가 자격은 재산만 본다: 하루 노동 인구 × {0} × {1} × 계수 × 출신 배율만큼 쌓이고, 계수가 0이면 하루 {2}씩 준다.', 'Above labourer and tenant seats, a qualification is needed. Finishing the basic course makes people skilled workers and the higher course makes them experts (Education). Noble and capitalist qualifications look only at wealth: they grow by workforce × {0} × {1} × factor × origin multiple a day, and decay {2} a day when the factor is 0.'),
    formula: 'gentry: W > 10 ? W/20 : 0;  capitalist: W > 10 ? (W − 10)/5 : 0',
    params: [p('기본 속도', 'Base rate', () => QUAL_RATE), tune('qualRate', '속도 배율', 'Rate multiple', 'x'), p('감소', 'Decay', () => QUAL_DECAY, 'pct')],
    example: () => {
      const W = 15, f = QUAL_FACTOR.capitalist!(W), from = QUAL_FROM.capitalist?.expert ?? 1, wf = 1000;
      return {
        inputs: [row('전문가 노동 인구', 'Expert workforce', wf, 'people'), row('부', 'Wealth', W)],
        steps: [row('자본가 계수', 'Capitalist factor', r2(f)), row('출신 배율 (전문가)', 'Origin multiple (expert)', from, 'x')],
        result: [row('하루 새 자본가 자격', 'New capitalist qualifications per day', r4(wf * QUAL_RATE * TUNE.qualRate * f * from), 'people')],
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
    id: 'education', category: 'people', title: t('교육', 'Education'),
    rule: t('학생은 일하지 않는 부양가족이라 일손이 줄지 않는다. 학교 정원의 {0}는 기초 과정({1}년), 나머지는 고등 과정({2}년)이다. 고등 과정은 기초를 마친 사람만 다닌다. 졸업자 가운데 일할 수 있는 사람은 기술자나 전문가 자격을 갖고 원래 일을 하다가 자리가 나면 옮긴다. 자격은 세대교체로 해마다 {3}씩 준다. 일하고 있는 기술자와 전문가의 자격은 줄지 않는다.', 'Pupils are dependants, so schooling takes nobody from work. {0} of school seats go to the basic course ({1} years) and the rest to the higher course ({2} years), which needs the basic one first. Graduates of working age hold a skilled or expert qualification, keep their old job, and move when a seat opens. Qualifications shrink {3} a year as generations change; people working as skilled or expert keep theirs.'),
    params: [p('기초 과정 몫', 'Basic course share', () => BASIC_SEAT_SHARE, 'pct'), p('기초 햇수', 'Basic years', () => BASIC_YEARS), p('고등 햇수', 'Higher years', () => HIGHER_YEARS), p('세대교체', 'Generation loss', () => GENERATION_LOSS, 'pct')],
    live: {
      pick: [], run: (w) => {
        const all = schooling(w);
        return { bars: w.regions.flatMap((r) => {
          const s = all.get(r.id)!, n = Math.max(1, s.workforce);
          return [bar(t(`${r.name} 기초`, `${regionNameEn(r.id)} basic`), r4(s.basic / n), 'pct', 1), bar(t(`${r.name} 고등`, `${regionNameEn(r.id)} higher`), r4(s.higher / n), 'pct', 1)];
        }) };
      },
    },
    related: ['schools', 'qualifications', 'ai-schools', 'research'], seenIn: ['region', 'pops'], source: ['pops.ts schooling', 'pops.ts updateSchooling'], design: ['3.3'],
  },
  {
    id: 'needs', category: 'people', title: t('필요 묶음', 'Needs basket'),
    rule: t('필요는 소비 단위 1의 하루 금액(기본가)이다. 묶음 합계는 부마다 정해져 있다. 식량은 {5} + {6} × 부(30까지)이고, 나머지 필요가 합계의 남은 몫을 비율대로 나눈다: 기호품(술)은 {4} × 부(10까지), 난방·의복·생활용품은 부 10까지 늘고 (난방은 그 뒤에도 천천히 는다), 표준 의복·가정용품은 부 {7}부터, 고기·사치품은 부 {8}부터 생긴다. 이동은 {9} × (부 − {7}), 정밀 기기는 사치품 곡선의 {10}배다. 운송·종이·정밀 기기는 왕국이 그 상품을 만들 기술을 연 뒤에야 주민이 산다. 공구는 주민이 사지 않는다.', 'Needs are the daily value (at base prices) per consumption unit. The basket total is fixed for each wealth step. Food is {5} + {6} × W (to 30), and the other needs share the rest in proportion: intoxicants (liquor) {4} × W (to 10), heating, clothing and crude items grow to W 10 (heating keeps growing slowly after that), standard clothing and household items start at W {7}, meat and luxuries at W {8}. Travel is {9} × (W − {7}), precision instruments {10} × the luxury curve. Transport, paper and precision instruments are bought only once the kingdom has the tech to make them. Residents never buy tools.'),
    params: [tune('luxuryLinear', '사치품 1차', 'Luxury linear'), tune('luxuryQuad', '사치품 2차', 'Luxury quadratic'), tune('meatLinear', '고기 1차', 'Meat linear'), tune('meatQuad', '고기 2차', 'Meat quadratic'), tune('intoxLinear', '기호품 1차', 'Intoxicants linear'), p('식량 시작', 'Food base', () => needsAt(0).nourishment), p('식량 1차', 'Food per wealth', () => r2(needsAt(1).nourishment - needsAt(0).nourishment)), p('표준 의복 시작 부', 'Standard goods from wealth', () => NEED_STANDARD_FROM), p('고기·사치품 시작 부', 'Meat and luxuries from wealth', () => NEED_LUXURY_FROM), tune('travelLinear', '이동 1차', 'Travel linear'), tune('instrumentShare', '정밀 기기 몫', 'Instrument share'), p('기술로 열리는 수요', 'Tech-gated demand', () => GATED_GOODS.map((g) => `${GOODS[g].name} ← ${goodTechs(g).map((x) => TECH_BY_ID[x].name).join(' / ')}`).join(', '))],
    example: () => {
      const n = needsAt(5), units = 4 * CONSUMPTION_PER_CAPITA;
      const total = Object.values(n).reduce((a, x) => a + x, 0);
      return {
        inputs: [row('부', 'Wealth', 5), row('식구 4명 소비 단위', 'Units for 4 people', units)],
        steps: NEEDS.filter((d) => n[d.id] > 0).map((d) => row(d.name, d.nameEn ?? d.id, r2(n[d.id]), 'florin')),
        result: [row('needsAt(5) 합 × 소비 단위', 'Σ needsAt(5) × units', r2(total * units), 'florin')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: [1, 3, 5, 10, 15, 20].map((L) => bar(t(`부 ${L}`, `Wealth ${L}`), r2(basketCostAt(r, 1, L)), 'florin')) };
      },
    },
    related: ['substitution', 'wealth', 'orders'], seenIn: ['pops'], source: ['data.ts needsAt'], design: ['5'],
  },
  {
    id: 'substitution', category: 'people', title: t('대체와 원자재 상한', 'Substitution and raw caps'),
    rule: t('필요 하나를 여러 상품으로 채울 때 비중 ∝ (가장 싼 단위 비용 ÷ 그 상품 단위 비용)^{0}. 섬유·목재·종이는 부 {1} 이하면 다 쓸 수 있고, 부 {2} 이상이면 절반까지만 쓴다.', 'When several goods fill a need, shares ∝ (cheapest unit cost ÷ this unit cost)^{0}. Fibre, timber and paper can fill all of it up to wealth {1}, and only half from wealth {2}.'),
    formula: 'share_i ∝ (min c ÷ c_i)^{0}',
    params: [p('대체 지수', 'Substitution exponent', () => SUBSTITUTION_EXP), tune('rawFullWealth', '원자재로 다 채우는 부', 'Raw fills all up to'), tune('rawCapWealth', '상한이 max가 되는 부', 'Raw cap reached at')],
    example: () => {
      const s = needSharesAt('nourishment', [1.1, 4], 5);
      return {
        inputs: [row('곡물 가격', 'Grain price', 1.1, 'florin'), row('식료품 가격', 'Groceries price', 4, 'florin')],
        steps: [row('곡물 단위 비용', 'Grain unit cost', r2(1.1 * NEEDS[0].options[0].units), 'x'), row('식료품 단위 비용', 'Groceries unit cost', r2(4 / GOODS.food.basePrice), 'x')],
        result: [row('곡물 몫', 'Grain share', r4(s[0]), 'pct'), row('식료품 몫', 'Groceries share', r4(s[1]), 'pct'), row('rawMax(0.5, 7.5)', 'rawMax(0.5, 7.5)', rawMax(0.5, 7.5), 'pct')],
      };
    },
    related: ['needs', 'ai-outlook'], seenIn: ['pops', 'resource'], source: ['market.ts needSplit', 'data.ts rawMax'], design: ['5'],
  },
  {
    id: 'orders', category: 'people', title: t('장보기', 'Household buying'),
    rule: t('현물을 먼저 쓰고 나머지를 산다. 예산 = min(저축, 소득 이동평균 + 저축 × {0}). 돈이 모자라면 식량부터 산다.', 'Households use in-kind goods first, then buy. Budget = min(savings, income EMA + savings × {0}). When short, food is bought first.'),
    params: [p('저축 인출', 'Savings draw', () => SAVINGS_DRAW, 'pct')],
    related: ['needs', 'cash-surplus', 'wealth'], seenIn: ['pops'], source: ['market.ts collectOrders'], design: ['5'],
  },
  {
    id: 'surplus-food', category: 'people', title: t('싼 곡물과 인구', 'Cheap grain and population'),
    rule: t('곡물이 기본가보다 싸면 가계는 묶음을 다 사고 남는 돈으로 곡물을 식량 필요를 곡물로 채울 양 × (기본가 ÷ 값 − 1) 만큼 더 사 먹는다 (최대 {0}). 필요량은 그대로이고, 더 사는 곡물은 필요 주문이 다 찬 뒤 남는 곡물만 받는다. 더 먹은 비율 × {1} 만큼 해마다 인구가 더 는다.', 'When grain is below its base price, households that have bought their whole basket spend leftover money on extra grain: the grain that would cover their food need × (base ÷ price − 1), at most {0}. Needs do not change, and the extra grain only gets what is left after all need orders are filled. Population grows faster each year by the extra share eaten × {1}.'),
    formula: 'extra = food need (in grain) × min({0}, base ÷ price − 1);  growth += {1} × extra eaten ÷ food need (per year)',
    params: [tune('grainSurplusCap', '더 사는 상한', 'Extra cap', 'pct'), tune('surplusGrowth', '더 먹은 비율당 연 증가', 'Yearly growth per extra share', 'pct')],
    example: () => {
      const price = 0.8, s0 = Math.min(TUNE.grainSurplusCap, GOODS.grain.basePrice / price - 1);
      const units = 4 * CONSUMPTION_PER_CAPITA, needFood = needsAt(5).nourishment * units, grainBase = needFood * NEEDS[0].options[0].units;
      return {
        inputs: [row('곡물 값', 'Grain price', price, 'florin'), row('부', 'Wealth', 5), row('식구 4명 소비 단위', 'Units for 4 people', units)],
        steps: [row('더 사는 비율', 'Extra share', r4(s0), 'pct'), row('식량 필요를 곡물로', 'Food need in grain', r2(grainBase)), row('더 사는 곡물', 'Extra grain', r2(grainBase * s0))],
        result: [row('연 인구 증가 더하기', 'Added yearly growth', r4(s0 * TUNE.surplusGrowth), 'pct')],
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
    related: ['orders', 'growth', 'food', 'needs'], seenIn: ['pops'], source: ['market.ts collectOrders', 'market.ts clearMarkets', 'pops.ts growthWith'], design: ['5', '3.4'],
  },
  {
    id: 'wealth', category: 'people', title: t('부와 생활수준', 'Wealth and standard of living'),
    rule: t('소득(현금 + 쓴 현물)이 다음 단계 묶음 비용의 102%를 넘으면 부가 하루 최대 +0.03, 지금 단계의 98%에 못 미치면 최대 −0.03 움직인다. 생활수준 = max(1, 부 × 충족률). {0}이 0보다 크면 생활비 {1}주치를 넘는 저축 ÷ {0}주도 하층의 이 소득에 더한다. {0}이 0이면 끈 것이다.', 'If income (cash + in-kind used) exceeds 102% of the next step\'s basket, wealth rises up to 0.03 a day; below 98% of the current basket it falls up to 0.03. SoL = max(1, wealth × fulfilment). If {0} is above 0, savings above {1} weeks of living costs ÷ {0} weeks also count as this income for the lower strata. At {0} = 0 it is off.'),
    formula: 'SoL = max(1, W × fulfilment); income += max(0, savings − cost × 7 × {1}) ÷ (7 × {0})',
    params: [tune('wealthSavWeeks', '저축을 나눌 주', 'Weeks to spread savings', 'week'), tune('wealthSavBuffer', '남겨 둘 생활비', 'Living costs kept', 'week')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: w.pops.filter((x) => x.regionId === r.id && x.size > 1000).sort((a, b) => b.size - a.size).slice(0, 12).map((x) => bar(t(`${CLASS_DEFS[x.prof].name}${x.work ? '' : ' (실업)'}`, `${CLASS_DEFS[x.prof].nameEn}${x.work ? '' : ' (unemployed)'}`), r2(popSol(x)), '', 20)) };
      },
    },
    related: ['needs', 'growth', 'orders'], seenIn: ['pops'], source: ['market.ts updateWealth', 'economy.ts popSol'], design: ['5', '3.4'],
  },
  {
    id: 'growth', category: 'people', title: t('인구 증감', 'Population growth'),
    rule: t('출생·사망은 생활수준 곡선(빅토리아3)이다. 출생 = 사망이 되는 생활수준이 계층마다 다르다 ({0}). 생활수준 × 5 ÷ 평형점을 곡선에 넣는다. 한 주에 한 번 7일치를 적용한다. 싼 곡물을 더 먹은 가계는 그 비율 × surplusGrowth 만큼 해마다 더 는다 (싼 곡물과 인구).', 'Births and deaths follow the Victoria 3 SoL curves. The SoL where births equal deaths differs by stratum ({0}); SoL × 5 ÷ equilibrium goes into the curve. It is applied once a week, covering seven days at a time. Households eating extra cheap grain grow faster each year by that share × surplusGrowth (Cheap grain and population).'),
    formula: 'daily growth = (birth(SoL′) − death(SoL′)) ÷ 30 + surplusGrowth × extra food share ÷ 360',
    params: [tune('growthEq', '평형 생활수준', 'Equilibrium SoL')],
    example: () => {
      const sol = 2, eq = TUNE.growthEq.lower, s = sol * 5 / eq;
      const b = birthRateAt(s), d = mortalityAt(s);
      return {
        inputs: [row('소작농 생활수준', 'Tenant SoL', sol), row('하층 평형점', 'Lower-stratum equilibrium', eq)],
        steps: [row('곡선 입력', 'Curve input', r2(s)), row('달 출생', 'Monthly births', r4(b), 'pct'), row('달 사망', 'Monthly deaths', r4(d), 'pct')],
        result: [row('연 증감', 'Yearly change', r4((1 + (b - d) / 30) ** 360 - 1), 'pct')],
      };
    },
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx);
        return { bars: w.pops.filter((x) => x.regionId === r.id && x.size > 1000).sort((a, b) => b.size - a.size).slice(0, 12).map((x) => bar(classLabel(x.prof), r2(x.growth / 100), 'pct')) };
      },
    },
    related: ['wealth', 'food', 'surplus-food'], seenIn: ['pops', 'charts'], source: ['pops.ts growthAt', 'pops.ts growthWith'], design: ['3.4'],
  },
  {
    id: 'food', category: 'people', title: t('굶주림', 'Starvation'),
    rule: t('식량 충족 {0} 아래부터 출생 최대 −35%, 사망 최대 +30%. {1} 아래로는 출생 최대 −90%, 사망 최대 +100%.', 'Below {0} food fulfilment births fall up to 35% and deaths rise up to 30%; below {1}, births fall up to 90% and deaths double.'),
    params: [p('기아선', 'Starvation line', () => STARVATION_LINE, 'pct'), p('심한 기아', 'Severe starvation', () => SEVERE_STARVATION, 'pct')],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => {
          const ps = w.pops.filter((x) => x.regionId === r.id), n = ps.reduce((a, x) => a + x.size, 0);
          return bar(regionLabel(r), r2(n > 0 ? ps.reduce((a, x) => a + x.food * x.size, 0) / n : 0), 'pct', 1);
        }),
      }),
    },
    related: ['growth', 'migration'], seenIn: ['pops', 'alerts'], source: ['pops.ts growthWith'], design: ['3.4'],
  },
  {
    id: 'cash-surplus', category: 'people', title: t('남는 현금', 'Surplus cash'),
    rule: t('투자법이 허용한 계층은 (생활비 + 세금) × {0}일을 넘는 현금의 {1}로 매일 그 지역 금융가 지분을 산다. 소작농은 (생활비 + 세금) × {2}주를 넘는 저축이 그 지역 저택 금고로 간다 (지분도 대가도 없다). 상급·하급 귀족은 {3} = 1(기본)이면 투자법과 상관없이 같은 몫으로 저택 지분을 사고 (투자법이 허용하면 금융가와 나눠), 현금이 {0}일치 아래면 저택 지분을 판다 (저택 지분 항목). 그 밖의 계층은 저축을 들고 있는다.', 'Classes allowed by the investment law spend {1} of cash above {0} days of (living costs + taxes) each day on units of the regional financial district. Peasant savings above {2} weeks of (living costs + taxes) go to the regional manor treasury (no units, nothing in return). With {3} = 1 (default) high nobles and gentry buy manor units with the same share whatever the investment law (split with the district when the law allows) and sell manor units when cash falls below {0} days (see Manor shares). Other classes keep their savings.'),
    params: [tune('cashBufferDays', '쥐는 일수', 'Buffer days', 'day'), p('하루 투자 비율', 'Daily investment rate', () => INVEST_RATE, 'pct'), tune('peasantKeepWeeks', '소작농 저축 상한', 'Peasant savings cap', 'week'), tune('manorShares', '저택 지분', 'Manor shares')],
    related: ['owner-treasury', 'orders', 'manor-take', 'manor-shares'], seenIn: ['finance'], source: ['market.ts investSurplus', 'market.ts nobleInvest'], design: ['5', '9.3'],
  },

  // ================================================================ 소작
  {
    id: 'tenant-farms', category: 'tenants', title: t('소작지', 'Tenant farms'),
    rule: t('지역의 빈 농지는 전부 소작지다. 1칸 = 소작농 노동 인구 {0}명. 농지 공사를 시작하면 그 칸은 바로 빠지고, 넘치는 소작농은 실업이 된다.', 'All free farmland in a region is tenant farmland. One cell = {0} tenant workers. Starting a farm project removes the cell at once; excess tenants become unemployed.'),
    params: [p('1칸 소작농', 'Tenants per cell', () => SUBSISTENCE.workersPerCell, 'people')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const b = tenantBuilding(w, regionOf(w, ctx).id);
        return { rows: [row('소작지 칸', 'Tenant cells', b?.level ?? 0, 'level'), row('일하는 소작농 (노동 인구)', 'Tenant workers', Math.round(w.pops.filter((x) => b && x.work === b.id).reduce((a, x) => a + workforce(x), 0)), 'people')] };
      },
    },
    related: ['tenant-output', 'land', 'start-state', 'tenant-disaster'], seenIn: ['region'], source: ['production.ts updateSubsistence'], design: ['4', '1'],
  },
  {
    id: 'tenant-disaster', category: 'tenants', title: t('소작지 재해 (시제품)', 'Tenant land disasters (prototype)'),
    rule: t('해마다 지역마다 {0} 확률로 지진·홍수가 나면 그 지역 소작지 칸의 {1}(반올림)가 {2}년 동안 소작농을 받지 못한다. 넘친 소작농은 실업이 되어 일자리를 찾거나 이주한다. 확률이 0이면 재해가 없다.', 'Each year each region has a {0} chance of an earthquake or flood; then {1} of its tenant cells (rounded) take no tenants for {2} years. Excess tenants become unemployed and look for jobs or migrate. At chance 0 there are no disasters.'),
    formula: 'cells = free − round(free × {1})',
    params: [tune('quakeChance', '해마다 확률', 'Yearly chance', 'pct'), tune('quakeLoss', '못 쓰는 칸', 'Cells lost', 'pct'), tune('quakeYears', '기간 (년)', 'Duration (years)')],
    example: () => {
      const free = 12, lost = quakeLostCells(free, { kind: 'quake', regionId: 0, loss: TUNE.quakeLoss, start: 0, end: 1 });
      return {
        inputs: [row('빈 농지 칸', 'Free farmland cells', free, 'level'), row('못 쓰는 칸 비율', 'Share lost', TUNE.quakeLoss, 'pct')],
        steps: [row('못 쓰는 칸', 'Cells lost', lost, 'level')],
        result: [row('소작지 칸', 'Tenant cells', free - lost, 'level'), row('소작농 자리', 'Tenant seats', (free - lost) * SUBSISTENCE.workersPerCell, 'people')],
      };
    },
    live: { pick: [], run: (w) => ({ rows: w.regions.map((r) => ({ label: regionLabel(r), value: quakeLabel(w, r.id) ?? '-' })) }) },
    related: ['tenant-farms', 'harvest-conditions', 'best-seat', 'migration'], seenIn: ['region', 'alerts'], source: ['economy.ts quakeAt', 'production.ts updateSubsistence'], design: ['4'],
  },
  {
    id: 'tenant-slack', category: 'tenants', title: t('소작지 여유 (시제품)', 'Tenant land slack (prototype)'),
    rule: t('{0}이 0보다 크면 소작지에서 일하는 사람이 시작 때 채움보다 줄어든 비율 × {0}만큼 1인 수확이 는다 (모두 떠나면 1 + {0}배, 시작 때보다 차면 그대로). 0이면 끈 것이다.', 'If {0} is above 0, each tenant’s harvest rises by {0} × the share by which tenant land has emptied since its starting fill (1 + {0} times when everyone has left, unchanged when fuller than at the start). At 0 it is off.'),
    formula: 'harvest per worker × (1 + {0} × clamp(1 − fill ÷ startFill, 0, 1))',
    params: [tune('tenantSlack', '여유 배율', 'Slack multiple', 'x')],
    example: () => {
      const f0 = 0.8, f = 0.4, k = 1 + TUNE.tenantSlack * Math.min(1, Math.max(0, 1 - f / f0));
      return {
        inputs: [row('시작 채움', 'Starting fill', f0, 'pct'), row('지금 채움', 'Current fill', f, 'pct')],
        steps: [row('줄어든 비율', 'Share emptied', 1 - f / f0, 'pct')],
        result: [row('1인 수확 배율', 'Harvest multiple', r2(k), 'x')],
      };
    },
    live: { pick: [], run: (w) => ({ rows: w.regions.map((r) => ({ label: regionLabel(r), value: r2(tenantSlackMult(w, r)) })) }) },
    related: ['tenant-output', 'tenant-income', 'tenant-farms'], seenIn: ['region'], source: ['market.ts tenantSlackMult', 'market.ts harvest'], design: ['4'],
  },
  {
    id: 'manor-take', category: 'tenants', title: t('저택 거둠', 'Manor skim'),
    rule: t('소작농 저축이 (생활비 + 세금) × {0}주를 넘으면 넘는 몫을 그 지역 저택이 가져간다. {1}이 0보다 크면 저택은 앉은 귀족 1몫의 하루 몫이 그 지역 전문가 임금 × {1}에 못 미치는 만큼만 가져가고 나머지는 소작농에게 남는다. {2}가 0보다 크면 저택의 하급 귀족 자리는 상급 귀족 자리 × {2} ÷ 100이다 ({3} = 1(기본)이면 하급 귀족은 저택에 앉지 않아 {2}는 쓰이지 않는다). 둘 다 0이면 끈 것이다.', 'Peasant savings above {0} weeks of (living costs + taxes) are taken by the regional manor. If {1} is above 0, the manor takes only what its seated nobles lack for one share to reach the regional expert wage × {1}; the rest stays with the peasants. If {2} is above 0, manor gentry seats = high-noble seats × {2} ÷ 100 (with {3} = 1, the default, gentry do not sit in manors and {2} has no effect). At 0 both are off.'),
    formula: 'take = min(savings − keep, max(0, expertWage × {1} × shares − manorIncome) × peasants ÷ manorPeasants)',
    params: [tune('peasantKeepWeeks', '소작농 저축 상한', 'Peasant savings cap', 'week'), tune('manorTargetMult', '저택 목표 배율', 'Manor target multiple', 'x'), tune('manorGentrySeats', '상급 귀족 100명당 하급 귀족 자리', 'Gentry seats per 100 high-noble seats', 'people'), tune('manorShares', '저택 지분', 'Manor shares')],
    live: {
      pick: [], run: (w) => ({
        rows: w.buildings.filter((b) => b.typeId === 'manor').map((b) => row(w.regions.find((r) => r.id === b.regionId)?.name ?? '-', regionNameEn(b.regionId), TUNE.manorTargetMult > 0 ? r2(manorNeed(w, b)) : '-', 'florin')),
      }),
    },
    related: ['cash-surplus', 'owner-buildings', 'owner-treasury'], seenIn: ['finance'], source: ['market.ts investSurplus', 'market.ts manorNeed', 'economy.ts manorGentrySeats'], design: ['4', '5', '9.3'],
  },
  {
    id: 'tenant-output', category: 'tenants', title: t('소작 산출', 'Tenant output'),
    rule: t('소작농 노동 인구 1명이 하루 곡물 {0}, 의복 {1}, 목재 {2}, 술 {3}를 낸다. 가구·공구·섬유는 내지 않는다. 기상 조건 배율을 곱한다.', 'Each tenant worker produces {0} grain, {1} clothing, {2} timber and {3} liquor a day. No furniture, tools or fibre. Harvest conditions multiply it.'),
    params: [p('곡물', 'Grain', () => tenantYield('grain'), 'good'), p('의복', 'Clothing', () => tenantYield('cloth'), 'good'), p('목재', 'Timber', () => tenantYield('timber'), 'good'), p('술', 'Liquor', () => tenantYield('liquor'), 'good')],
    example: () => {
      const farm = getMethod('farm', 'farm_basic'), perWorker = (farm.outputs.grain ?? 0) / (farm.workers.farmer ?? 1);
      return {
        inputs: [row('소작농 1명 곡물', 'Grain per tenant', tenantYield('grain'), 'good'), row('농장 1명 곡물', 'Grain per farm worker', perWorker, 'good')],
        steps: [],
        result: [row('농장 ÷ 소작', 'Farm ÷ tenant', r2(perWorker / (tenantYield('grain') || 1)), 'x')],
      };
    },
    related: ['keep-what-they-use', 'tenant-farms', 'harvest-conditions'], seenIn: ['region', 'resource'], source: ['data.ts SUBSISTENCE', 'market.ts harvest'], design: ['4'],
  },
  {
    id: 'keep-what-they-use', category: 'tenants', title: t('쓸 만큼 남기고 판다', 'Keep what they use'),
    rule: t('소작농은 산출에서 식구가 그날 쓸 만큼 남기고 나머지를 판다. 파는 양은 가격과 수요를 보지 않는다. 안 팔린 판매분은 사라진다.', 'Tenants keep what their household uses that day and sell the rest. The amount sold ignores price and demand; unsold produce is lost.'),
    params: [],
    example: () => {
      const out = GOOD_IDS.map((g) => tenantYield(g));
      const size = 1 / WORKFORCE_RATIO, wealth = 3;
      const { own, sell } = splitHarvest(size, wealth, out);
      const gi = GOOD_IDS.indexOf('grain');
      return {
        inputs: [row('노동 인구 1명 = 식구', 'One worker = household', size, 'people'), row('부', 'Wealth', wealth), row('곡물 산출', 'Grain output', out[gi], 'good')],
        steps: [row('식구가 먹는 곡물', 'Grain eaten', r2(own[gi]), 'good')],
        result: [row('파는 곡물', 'Grain sold', r2(sell[gi]), 'good')],
      };
    },
    related: ['tenant-output', 'rent-landtax', 'tenant-income'], seenIn: ['resource', 'region'], source: ['market.ts splitHarvest'], design: ['4'],
  },
  {
    id: 'rent-landtax', category: 'tenants', title: t('지대와 토지세', 'Rent and land tax'),
    rule: t('지대: 수확의 {0}를 먼저 떼어 바로 시장에 팔고 대금은 그 지역 저택으로 간다. 소작농 부가 {1} 아래면 {2}만큼 덜 뗀다. 남은 수확에서 쓰고 남는 것을 판 돈은 소작농 것이다. 토지세법이면 소작농 1인당 하루 {3} × 세금 수준 배율 × 징수율을 따로 낸다.', 'Rent: {0} of the harvest is taken first and sold straight away; proceeds go to the regional manor. Below wealth {1}, {2} less is taken. What tenants sell from the rest is theirs. Under the land-tax law each tenant separately pays {3} a day × tax-level multiplier × collection.'),
    formula: 'rent = harvest × {0}; tenant = sales of (harvest − rent − own use); landTax = {3} × tax level × collection per tenant',
    params: [tune('rentShare', '지대', 'Rent share', 'pct'), tune('patronWealth', '후원 부 문턱', 'Patronage wealth'), tune('patronShare', '돌려주는 지대', 'Returned rent', 'pct'), tune('landTax', '토지세', 'Land tax', 'florin')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const sh = harvestShares(w, regionOf(w, ctx));
        return { bars: [bar(t('지대', 'Rent'), r4(sh.rent), 'pct', 1), bar(t('소작농 몫', 'Tenant share'), r4(Math.max(0, 1 - sh.rent)), 'pct', 1)], rows: [row('토지세 (노동 인구 1명 하루)', 'Land tax (per worker, per day)', r2(sh.tax), 'florin')] };
      },
    },
    related: ['keep-what-they-use', 'tax-laws', 'owner-buildings'], seenIn: ['region', 'finance'], source: ['market.ts harvestShares'], design: ['4'],
  },
  {
    id: 'tenant-income', category: 'tenants', title: t('소작 수확 가치', 'Tenant income value'),
    rule: t('소작농 1명의 하루 소득 = 지대를 뗀 수확의 판매분 × 현지 가격 × 팔리는 비율 + 그날 쓴 현물의 시장가 − 1인당 토지세. 채용 순서, 시장 임금의 아래 끝과 AI 웃돈의 바깥 소득, 이주에서 소작농 소득으로 쓴다.', 'A tenant worker\'s daily income = produce sold from the harvest after rent × local price × sell-through + market value of goods used − land tax per head. It is the tenant income for hiring, the lower end of market wages and AI premiums, and migration.'),
    params: [],
    example: () => {
      const w = exampleWorld(), r = w.regions[0];
      return {
        inputs: [row('지역', 'Region', r.name), row('곡물 가격', 'Grain price', r.market.grain.price, 'florin'), row('팔리는 비율', 'Sell-through', r4(sellThrough(r.market.grain)), 'pct')],
        steps: [row('부 3', 'Wealth 3', r2(tenantIncomePerWorker(w, r, 3)), 'florin'), row('부 5', 'Wealth 5', r2(tenantIncomePerWorker(w, r, 5)), 'florin')],
        result: [row('subsistenceWage (시드 1 첫날)', 'subsistenceWage (seed 1, day 0)', r2(subsistenceWage(w, r)), 'florin')],
      };
    },
    live: { pick: [], run: (w) => ({ bars: w.regions.map((r) => bar(regionLabel(r), r2(subsistenceWage(w, r)), 'florin')) }) },
    related: ['best-seat', 'market-wage', 'migration', 'start-wealth'], seenIn: ['workforce', 'region'], source: ['market.ts tenantIncomePerWorker', 'labor.ts subsistenceWage'], design: ['4'],
  },
  {
    id: 'start-wealth', category: 'tenants', title: t('소작농 시작 부', 'Tenants\' starting wealth'),
    rule: t('소작농은 그 부 단계의 소작 수확 가치로 묶음을 살 수 있는 가장 높은 단계에서 시작한다.', 'Tenants start at the highest wealth step whose basket their tenant income can buy.'),
    params: [],
    live: {
      pick: [], run: (w) => ({
        bars: w.regions.map((r) => {
          const ps = w.pops.filter((x) => x.regionId === r.id && x.prof === 'peasant'), n = ps.reduce((a, x) => a + x.size, 0);
          return bar(regionLabel(r), r2(n > 0 ? ps.reduce((a, x) => a + wealthOf(x) * x.size, 0) / n : 0), '', 10);
        }),
      }),
    },
    related: ['tenant-income', 'wealth'], seenIn: ['pops'], source: ['market.ts affordableTenantWealth'], design: ['4'],
  },

  // ================================================================ 소유·금융
  {
    id: 'owner-buildings', category: 'ownership', title: t('저택과 금융가', 'Manors and financial districts'),
    rule: t('지역마다 저택(귀족)과 금융가(지분을 파는 펀드)가 저절로 생긴다. 둘 다 금고를 갖고 어떤 민간 건물의 레벨이든 짓거나 사서 갖는다. 소작 지대는 그 지역 저택이 받는다. 상급 귀족 자리 = 저택의 주간 경제 규모(가진 레벨 산출 + 소작지 수확, 기본가) ÷ {2}, 하루 {3}씩 다가간다. 자리를 넘는 귀족은 하급 귀족이 된다. 저택은 1레벨 자리 {0}, 가진 레벨마다 {1}자리. 금융가는 가진 레벨마다 전문가 {4}명이 일한다. 시작 상급 귀족은 지역 티어 값 × {5}.', 'Each region has a manor (nobles) and a financial district (a fund that sells units). Both keep a treasury and can build or buy levels of any private building. Tenant rent goes to the regional manor. High-noble seats = the manor\'s weekly economy (owned levels\' output + tenant harvest, base prices) ÷ {2}, approached {3} a day; nobles beyond the seats become gentry. Manors have {0} seats per level and {1} seats per owned level. Financial districts employ {4} experts per owned level. Starting high nobles = regional tier value × {5}.'),
    params: [p('1레벨 자리', 'Seats per level', () => OWNERSHIP_SEATS, 'people'), p('소유 레벨당 자리', 'Seats per owned level', () => OWNER_SEATS_PER_LEVEL, 'people'), tune('nobleEconPer', '귀족 자리 1당 경제 규모', 'Economy per noble seat', 'florin'), tune('nobleAdjust', '하루 조정 비율', 'Daily adjustment', 'pct'), tune('financeStaff', '금융가 레벨당 전문가', 'Experts per finance level', 'people'), tune('aristStart', '시작 귀족 배율', 'Starting noble multiple', 'x')],
    live: {
      pick: ['region'], run: (w, ctx) => {
        const r = regionOf(w, ctx), out: EncRow[] = [];
        for (const typeId of ['manor', 'finance']) {
          const o = w.buildings.find((b) => b.regionId === r.id && b.typeId === typeId);
          if (!o) continue;
          for (const h of holdingsOf(w, o)) out.push({ label: t(`${BUILDING_BY_ID[typeId].name} ← ${BUILDING_BY_ID[h.building.typeId].name}`, `${BUILDING_BY_ID[typeId].nameEn} ← ${BUILDING_BY_ID[h.building.typeId].nameEn}`), value: `${h.kind} ${Math.round(h.share * 100)}%` });
        }
        return { rows: out };
      },
    },
    related: ['shares', 'dividends', 'privatize', 'owner-treasury', 'rent-landtax'], seenIn: ['region', 'company'], source: ['economy.ts holdingsOf', 'production.ts updateOwnership'], design: ['3.2', '9.3'],
  },
  {
    id: 'shares', category: 'ownership', title: t('몫 나누기', 'Shares'),
    rule: t('저택 지분을 끄면({1} = 0) 소유 건물이 받은 돈은 앉은 사람에게 몫대로 나눈다: 귀족 1명 1몫, 하급 귀족 1명 {0}몫. 노동시장은 한 사람 몫을 임금처럼 비교한다. 켜면(기본) 저택은 지분 수대로 나눈다 (저택 지분 항목).', 'With manor shares off ({1} = 0), money an owner building receives is split by seat shares: one per noble, {0} per gentry, and the labour market compares one person\'s share like a wage. With them on (default) a manor splits by units (see Manor shares).'),
    formula: 'share wage = profitEma × weight ÷ Σ seated weights',
    params: [tune('gentryShare', '하급 귀족 몫', 'Gentry share'), tune('manorShares', '저택 지분', 'Manor shares')],
    related: ['owner-buildings', 'best-seat', 'manor-shares'], seenIn: ['region'], source: ['economy.ts shareWage', 'finance.ts payOwners'], design: ['3.2'],
  },
  {
    id: 'manor-shares', category: 'ownership', title: t('저택 지분', 'Manor shares'),
    rule: t('{0} = 1이면 저택은 금융가처럼 지분 회사다. 저택 지분은 상급·하급 귀족만 가진다. 저택이 받은 배당·지대는 금고 몫을 빼고 지분 수대로 나누고, 어디서 일하든 받는다. 저택 지분 값 = (금고 + 가진 레벨 값 + 주간 지대 × {7}) ÷ 지분 수다. 지대 몫은 값일 뿐 돈이 아니어서, 파는 돈은 금고까지다. 귀족은 남는 현금으로 지분 값에 지분을 사고 (새 지분이 생긴다), 현금이 생활비 며칠분 아래로 내려가면 지분 값에 저택에 판다. 어느 저택을 살지는 수익률로 고르고, 범위는 {1}. 저택과 자기 지역 금융가를 함께 살 수 있으면 {2} = 1일 때 수익률 비율로 나눠 산다. {4} = 1이면 수익률은 새 돈의 기대 수익률이다: 금고·짓고 있는 공사·1레벨 몫은 그 왕국에서 좋아하는 종류(저택은 땅 건물, 금융가는 그 밖) 새 레벨의 배당 수익률로 벌고, 저택 지대는 {6}치를 자산으로 센다 (가진 것이 없는 금융가도 새 레벨 수익률로 본다). 0이면 받은 배당 ÷ 지분 값. 저택 하나는 하루에 받은 배당·지대 하루치 × {5}까지만 새 지분을 판다 (0이면 금고 목표까지). 귀족이 아니게 된 사람의 저택 지분은 저택이 되산다. 하급 귀족은 저택에 앉지 않고 노동자·농부·소작 자리에 가지 않는다. 저택·금융가가 자기 지역 밖 건물에서 받는 배당의 {3}는 그 건물 지역의 저택으로 간다.', 'With {0} = 1 a manor is a share company like a financial district. Only high nobles and gentry hold manor units. Dividends and rent the manor receives, minus the kept share, are split by units, wherever the holder works. Manor unit value = (treasury + owned levels + weekly rent × {7}) ÷ units. The rent part is value, not cash, so sales are paid only up to the treasury. Nobles buy units at unit value with surplus cash (new units are issued) and sell them back to the manor at unit value when cash falls below a few days of living costs. Which manor to buy is picked by yield, within {1}. When a manor and the home district can both be bought, {2} = 1 splits the purchase by yield. With {4} = 1 the yield is the expected return on new money: treasury, construction in progress and one level\'s worth earn the dividend return of new levels of the favoured kinds in that kingdom (manors: land buildings, districts: the rest), and a manor\'s rent counts as an asset worth {6} (a district with nothing yet is valued at the new-level return). With 0 it is dividends received ÷ unit value. A manor sells at most {5} × one day of its dividend and rent income in new units a day (0: up to its treasury target). Manor units of someone who stops being noble are bought back by the manor. Gentry do not sit in manors and do not take labourer, farmer or tenant jobs. {3} of the dividends a manor or district receives from buildings outside its region go to the manor of the building\'s region.'),
    formula: 'unitValue = (treasury + owned levels × level cost + weekly rent × {7}) ÷ units; {4} = 0: yield = profitEma × 7 × (1 − keep) [district: × (1 − financeBonus)] ÷ (units × unitValue); {4} = 1: yield = (profitEma × 7 + r × (treasury + spent + L)) × (1 − keep) [district: × (1 − financeBonus)] ÷ (owned levels × level cost + treasury + spent + rent × 7 × {6} + L), r = Σ weekly dividend ÷ Σ (levels × level cost) of favoured kinds in the kingdom, L = their average level cost',
    params: [tune('manorShares', '저택 지분', 'Manor shares'), tune('manorBuyScope', '살 수 있는 저택', 'Manors open to buy'), tune('manorInvestSplit', '저택·금융가 나눠 사기', 'Split between manor and district'), tune('absenteeShare', '부재 지주 몫', 'Absentee share', 'pct'),
      tune('nobleChoice', '기대 수익률로 고르기', 'Pick by expected return'), tune('manorSellCap', '저택 하루 새 지분 (하루 수입 배수)', 'Manor daily new units (× daily income)', 'x'), p('지대 자산 (주)', 'Rent as asset (weeks)', () => TUNE.manorNavRentWeeks || RENT_ASSET_WEEKS, 'week'), tune('manorNavRentWeeks', '지분 값의 지대 (주)', 'Rent in unit value (weeks)', 'week')],
    live: {
      pick: [], run: (w) => ({
        rows: w.buildings.filter((b) => b.typeId === 'manor').map((b) => {
          let u = 0;
          for (const p of w.pops) for (let i = 0; i < (p.fund?.id.length ?? 0); i++) if (p.fund!.id[i] === b.id) u += p.fund!.u[i];
          return row(`${regionById(w, b.regionId).name} 지분 / 지분 값`, `${regionNameEn(b.regionId)} units / unit value`, `${Math.round(u).toLocaleString()} / ${r2(b.nav ?? 1)}`);
        }),
      }),
    },
    related: ['shares', 'owner-buildings', 'owner-treasury', 'cash-surplus', 'dividends'], seenIn: ['finance', 'region'], source: ['finance.ts payHolders', 'finance.ts updateManorShares', 'finance.ts sellManorUnits', 'finance.ts unitYield', 'finance.ts ownerViews', 'finance.ts choiceYield', 'market.ts nobleInvest', 'market.ts manorRanks', 'finance.ts payDividends'], design: ['9.3'],
  },
  {
    id: 'reserves', category: 'ownership', title: t('유보 자산', 'Building reserves'),
    rule: t('파는 건물과 건축사무소는 주간 이익의 최대 {0}를 유보 자산에 쌓는다. 찰수록 덜 쌓는다 (비었으면 {0}, 가득 차면 0). 상한 = 레벨 × 레벨당 주간 산출 가치(기본가) × {1}주. 사무소의 산출 가치는 기본 임금·기본가 자재로 센 하루 운영비 ÷ (1 − 사무소 이익률). 적자는 유보 자산에서 먼저 빠진다.', 'Selling buildings and construction offices put up to {0} of weekly profit into a reserve, less as it fills ({0} when empty, 0 when full), capped at level × weekly output value (base prices) × {1} weeks. An office\'s output value is its daily upkeep at base wages and prices ÷ (1 − office margin). Losses come out of the reserve first.'),
    formula: 'keep = profit × {0} × (1 − reserve / cap); cap = level × value × 7 × {1}; value = Σ out × base (office: (Σ workers × base wage + Σ inputs × base) ÷ (1 − margin))',
    params: [p('유보 비율', 'Reserve share', () => RESERVE_SHARE, 'pct'), tune('reserveWeeks', '상한 주 수', 'Cap in weeks', 'week')],
    example: () => {
      const v = weeklyOutputValue('farm', 'farm_basic');
      return {
        inputs: [row('곡물 농장 1레벨 주간 산출 가치', 'Grain farm weekly output value', v, 'florin'), row('레벨', 'Levels', 3, 'level')],
        steps: [row('주 수', 'Weeks', TUNE.reserveWeeks, 'week')],
        result: [row('reserveCap', 'reserveCap', reserveCap({ level: 3, typeId: 'farm', methodId: 'farm_basic' } as Building), 'florin')],
      };
    },
    related: ['dividends', 'profit', 'ai-utilization'], seenIn: ['company'], source: ['finance.ts settleReserve', 'finance.ts reserveCap'], design: ['9.3'],
  },
  {
    id: 'dividends', category: 'ownership', title: t('배당', 'Dividends'),
    rule: t('민간 건물은 유보 자산을 채우고 남은 이익을 매주 레벨 주인(저택·금융가)에게 레벨 수대로 보낸다. 왕실 건물(건축사무소 포함)의 이익은 국고 몫으로 국고에 남는다. 받은 몫의 자본가 {0}, 귀족 {1}는 그 금고에 남긴다. 민간 상회는 먼저 임금·원료 {2}주치를 운영 자금으로 남기고, 현금 − 유보 자산이 그보다 적으면 그 주는 배당하지 않고 모자란 만큼 레벨 주인이 가진 레벨 수대로 금고(약정 뺀 돈)에서 채운다. 원료를 다 채워 돌리면 흑자인 건물(지금 값·임금)의 운영비는 실제로 쓴 돈과, 지금 일손으로 원료를 다 채워 돌릴 때의 임금 + 원료 중 큰 쪽으로 센다 (현금이 0 이라 원료를 못 사 멈춘 상회도 주인이 채운다).', 'Private buildings send profit beyond their reserve to their level owners (manors and districts) by level count weekly; crown building profit (construction offices included) stays in the treasury as its share. Capitalists keep {0} and nobles {1} of what they receive in their treasury. The private house first keeps {2} weeks of wages and inputs as working cash; when cash minus reserves falls short it pays no dividend that week and its level owners top up the gap from their treasuries (minus pledges) by level count. A building that would profit with full inputs (current prices and wages) counts the larger of what it actually spent and its wages plus full inputs at current staffing (so a house stalled at zero cash, unable to buy inputs, is still topped up).'),
    params: [p('금융가 금고 몫', 'District keeps', () => KEEP_SHARE.finance, 'pct'), p('저택 금고 몫', 'Manor keeps', () => KEEP_SHARE.manor, 'pct'), tune('firmBufferWeeks', '상회 운영 자금 (주)', 'House working cash (weeks)', 'week')],
    related: ['reserves', 'owner-treasury', 'owner-buildings'], seenIn: ['company', 'finance'], source: ['finance.ts payDividends', 'finance.ts opsDay', 'finance.ts callCapital', 'finance.ts payOwners'], design: ['9.3'],
  },
  {
    id: 'owner-treasury', category: 'ownership', title: t('저택·금융가 금고', 'Manor and district treasuries'),
    rule: t('저택·금융가 금고에는 배당·지대 중 남기는 몫과 철거 대금이 들어온다. 금융가 금고에는 지분 산 돈과 주인 없는 돈이, 저택 금고에는 소작농의 넘는 저축과 (저택 지분을 켜면) 귀족이 지분 산 돈이 들어오고, 지분 팔기·되사기 돈이 나간다. 민간 공사비는 금고가 낸다: 같은 지역(마음 × (1 + {0}))과 좋아하는 종류(저택은 땅 건물, 금융가는 그 밖, 아니면 × {1})부터 레벨 단위로 맡고, 모자라면 함께 낸다. 완공 레벨은 낸 돈 비율로 나누고 나머지 레벨은 많이 낸 쪽이 가진 뒤 차액을 돌려준다 ({5} = 1이면 금고에 있는 돈까지만). 금고가 아직 낼 공사 약정액 + 주간 배당 수입 × {3}주({6} = 1이면 적어도 좋아하는 종류 1레벨 공사비)를 넘으면 매주 넘는 돈의 {4}를 지분 주인에게(저택 지분을 끄면 저택은 앉은 귀족에게) 배당처럼 나눠 준다. 목표를 넘은 금고는 새 지분을 팔지 않는다.', 'Manor and district treasuries receive the kept part of dividends and rent and salvage proceeds. Districts also receive money paid for units and ownerless money; manors receive peasant savings above the cap and (with manor shares) money paid for units, and pay for units sold back. Treasuries pay for private construction: same region first (weight × (1 + {0})) and favoured kinds (manors: land buildings, districts: the rest, otherwise × {1}), whole levels each, pooling if short. Finished levels are split by money paid; leftover levels go to the larger payer, who refunds the difference (with {5} = 1, only up to what its treasury holds). When a treasury holds more than its unpaid construction pledges plus {3} weeks of dividend income (with {6} = 1 at least one level of a favoured kind), {4} of the excess goes out each week to unit holders (to seated nobles in manors when manor shares are off), split like dividends. A treasury above its target sells no new units.'),
    params: [tune('localBias', '같은 지역 가산', 'Same-region bonus', 'pct'), tune('ownerTilt', '좋아하지 않는 종류', 'Unfavoured kind', 'pct'), p('민간 상회 시작 운영 자금', 'Private house start cash', () => START_FIRM_CASH, 'florin'), tune('treasuryKeepWeeks', '금고 목표 (주)', 'Treasury target (weeks)', 'week'), p('넘는 돈 내보내기 (주마다)', 'Excess paid out weekly', () => TREASURY_RELEASE, 'pct'), tune('settleCap', '정산은 금고 안에서', 'Settle within the treasury'), tune('nobleChoice', '기대 수익률로 고르기', 'Pick by expected return')],
    live: { pick: [], run: (w) => ({ bars: w.kingdoms.map((k) => bar(t(k.name, k.nameEn), r2(k.investmentPool), 'florin')), rows: w.buildings.filter((b) => b.cash !== undefined && isOwnerBuilding(b.typeId)).map((b) => row(`${regionById(w, b.regionId).name} ${BUILDING_BY_ID[b.typeId].name}`, `${regionNameEn(b.regionId)} ${BUILDING_BY_ID[b.typeId].nameEn}`, r2(b.cash ?? 0), 'florin')) }) },
    related: ['cash-surplus', 'dividends', 'privatize', 'ai-construction'], seenIn: ['finance'], source: ['finance.ts chooseFunders', 'production.ts giveLevels', 'kingdoms.ts toFinance'], design: ['9.3'],
  },
  {
    id: 'banking', category: 'ownership', title: t('국채와 이자', 'Crown bonds and interest'),
    rule: t('왕실만 빌린다. 국고가 모자라면 자동으로 국채(새 돈)를 {1} + 연간 총생산 × {2}까지 찍어 빌리고, 매주 2주치 임금과 유보 자산을 넘는 현금의 20%로 갚는다. 이자는 하루 {0}. 민간 상회는 빌리지 않는다: 현금이 모자라면 원료를 덜 사고 임금을 비례로 준다.', 'Only the crown borrows. When the treasury runs short it prints bonds (new money) up to {1} + yearly GDP × {2}, and each week repays with 20% of cash above two weeks of wages and reserves. Interest is {0} a day. Private houses never borrow: short of cash, they buy fewer inputs and pay wages in proportion.'),
    params: [p('하루 이자', 'Daily interest', () => DAILY_INTEREST, 'pct'), p('기본 한도', 'Base credit', () => BASE_CREDIT, 'florin'), p('국채 한도 비율', 'Bond limit share of GDP', () => STATE_CREDIT_GDP, 'pct')],
    live: {
      pick: [], run: (w) => ({
        rows: w.companies.filter((c) => c.state).map((c) => ({ label: t(c.name, c.name), value: `${Math.round(c.cash).toLocaleString()} / −${Math.round(c.debt).toLocaleString()} / ${Math.round(creditLimit(w, c)).toLocaleString()}` })),
      }),
    },
    related: ['mint', 'money-conservation'], seenIn: ['finance', 'company'], source: ['economy.ts creditLimit', 'finance.ts chargeInterest'], design: ['9.4'],
  },
  {
    id: 'mint', category: 'ownership', title: t('주조', 'Minting'),
    rule: t('매주 {0} + 주간 총생산 × {1}가 국고에 새로 생기고 세입으로 센다. 총생산 = 왕국 pop 소득 이동평균의 합.', 'Each week {0} + weekly GDP × {1} is minted into the treasury as revenue. GDP = sum of the kingdom\'s pop income EMAs.'),
    formula: 'mint = {0} + GDP_week × {1}',
    params: [p('기본 주조', 'Base mint', () => MINT_BASE, 'florin'), p('총생산 비율', 'GDP share', () => MINT_RATE, 'pct')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gdp = kingdomGdp(w, k.id);
        return { rows: [row('연간 총생산', 'Yearly GDP', Math.round(gdp), 'florin'), row('이번 주 주조', 'This week\'s mint', Math.round(MINT_BASE + gdp * TICKS_PER_WEEK / 360 * MINT_RATE), 'florin')] };
      },
    },
    related: ['money-conservation', 'banking', 'budget-steps'], seenIn: ['finance'], source: ['finance.ts mintMoney'], design: ['9.4'],
  },

  // ================================================================ 국가 재정
  {
    id: 'tax-laws', category: 'state', title: t('세법', 'Tax laws'),
    rule: t('세법은 하나만 쓴다. 토지세: 소작농 1인당 하루 {0}. 인두세: 소작농을 뺀 1인당 하루 {1}. 소득세: 소작농을 뺀 소득(임금·배당)의 {2} (자급 소득 면제). 시작 세법은 {3}. 인두세는 {7}, 소득세는 {8} 기술로 열린다. 열린 법은 금융가 자산 비율이 인두세 {5}, 소득세 {6} 이상일 때 바꾸기를 시작하고, {4}일 뒤(그동안은 옛 법) 조건이 아직 맞으면 바뀐다. 안 맞으면 실패하고 지금 법이 남는다.', 'One tax law at a time. Land tax: {0} a day per tenant. Poll tax: {1} a day per non-tenant. Income tax: {2} of non-tenant income (wages and dividends; subsistence is exempt). The starting law is {3}. Poll tax is unlocked by {7}, income tax by {8}. An unlocked law can start changing when the financial share is at least {5} (poll) or {6} (income); after {4} days (the old law applies meanwhile) it takes effect only if the condition still holds, otherwise the change fails and the current law stays.'),
    params: [tune('landTax', '토지세', 'Land tax', 'florin'), tune('pollTax', '인두세', 'Poll tax', 'florin'), tune('incomeTax', '소득세', 'Income tax', 'pct'), tune('taxLaw', '시작 세법', 'Starting law'), tune('lawDays', '바꾸는 날 수', 'Change days', 'day'), tune('lawPoll', '인두세 조건', 'Poll tax threshold', 'pct'), tune('lawIncome', '소득세 조건', 'Income tax threshold', 'pct'), p('인두세 기술', 'Poll tax tech', () => lawTech('poll')), p('소득세 기술', 'Income tax tech', () => lawTech('income'))],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), r = taxRates(k);
        return { rows: [row('세법', 'Law', k.taxLaw), row('토지세', 'Land tax', r.land, 'florin'), row('인두세', 'Poll tax', r.poll, 'florin'), row('소득세', 'Income tax', r.income, 'pct')] };
      },
    },
    related: ['tax-levels', 'collection', 'ai-tax-law', 'invest-law'], seenIn: ['finance'], source: ['finance.ts taxRates', 'finance.ts collectIncomeTax', 'policy.ts startLawChange'], design: ['9.1'],
  },
  {
    id: 'invest-law', category: 'state', title: t('투자법과 금융가 지분', 'Investment law and fund units'),
    rule: t('금융가는 투자 펀드다. 투자법이 허용한 계층의 pop은 남는 현금으로 그 지역 금융가 지분을 지분 값(금고 + 가진 레벨 공사비, ÷ 지분 수)에 사고, 배당을 지분 수대로 받는다. 되팔지 않는다. 처음은 귀족만. 전문가 / 기술자 / 노동자·농부까지 넓히는 법은 {6} / {7} / {8} 기술로 열리고, 금융가 자산 비율이 {0} / {1} / {2} 이상일 때 바꾸기를 시작한다. 세법과 같은 날 수 뒤 조건이 아직 맞아야 바뀐다. 금융가에서는 전문가가 가진 레벨 1당 {3}명 일하고 보장 임금 {4}와 받은 배당의 {5}를 성과급으로 받는다.', 'The financial district is a fund. Pops of the classes the investment law allows buy units of their regional district with spare cash at the unit value (treasury + build cost of owned levels, ÷ units) and receive dividends by units; units are never sold. At first only nobles may buy. Widening to experts / skilled / labourers and farmers is unlocked by {6} / {7} / {8} and can start at a financial share of {0} / {1} / {2}; after the same time as a tax law change it takes effect only if the condition still holds. Districts employ {3} experts per owned level at a base wage of {4} plus {5} of dividends received as a bonus.'),
    params: [tune('investUpper', '전문가까지', 'Up to experts', 'pct'), tune('investMiddle', '기술자까지', 'Up to skilled', 'pct'), tune('investLower', '노동자·농부까지', 'Up to labourers', 'pct'), tune('financeStaff', '레벨당 전문가', 'Experts per level'), tune('financeWage', '보장 임금', 'Base wage', 'florin'), tune('financeBonus', '성과급', 'Bonus', 'pct'), p('전문가 기술', 'Experts tech', () => lawTech('upper')), p('기술자 기술', 'Skilled tech', () => lawTech('middle')), p('노동자·농부 기술', 'Labourers tech', () => lawTech('lower'))],
    live: { pick: [], run: (w) => ({ bars: ownershipAssets(w).kingdoms.map((x) => bar(t(String(x.kingdomId), String(x.kingdomId)), x.ratio, 'pct', 1)), rows: w.kingdoms.map((k) => row(k.name, k.nameEn, `${k.taxLaw} / ${k.investLaw}`)) }) },
    related: ['tax-laws', 'owner-treasury', 'dividends'], seenIn: ['finance'], source: ['policy.ts ownershipAssets', 'market.ts investSurplus', 'finance.ts payFinance', 'finance.ts updateFunds'], design: ['9.1', '9.3'],
  },
  {
    id: 'tax-levels', category: 'state', title: t('세금 수준', 'Tax level'),
    rule: t('세율은 모두 세금 수준 단계로 정한다: 세법의 3단계 세율 × {0}. 계층별 세율은 없다. 1인당 세금은 시장 전에 걷고 저축을 넘게는 못 걷는다.', 'All rates follow the tax-level step: the law\'s step-3 rate × {0}. No per-class rates. Per-capita taxes are taken before the market and never exceed savings.'),
    params: [tune('taxLevels', '단계 배율', 'Step multiples', 'x')],
    related: ['tax-laws', 'budget-steps'], seenIn: ['finance'], source: ['finance.ts taxRates'], design: ['9.1', '9.2'],
  },
  {
    id: 'collection', category: 'state', title: t('징수율', 'Collection rate'),
    rule: t('징수율 = x ÷ (1 + x), x = 행정청 한도 ÷ 왕국 인구. 한도가 인구와 같으면 50%다. 모두에게 같은 비율로 덜 걷는다.', 'Collection = x ÷ (1 + x), x = administrative capacity ÷ population. Capacity equal to population collects 50%. Everyone is under-taxed by the same ratio.'),
    formula: 'ratio = x / (1 + x)',
    params: [],
    example: () => ({
      inputs: [row('왕국 인구', 'Population', 2_000_000, 'people'), row('행정청 한도', 'Capacity', 3_000_000, 'people')],
      steps: [row('x', 'x', 1.5)],
      result: [row('collectionRatio(3M, 2M)', 'collectionRatio(3M, 2M)', r4(collectionRatio(3_000_000, 2_000_000)), 'pct')],
    }),
    live: {
      pick: [], run: (w) => ({
        bars: w.kingdoms.map((k) => bar(t(k.name, k.nameEn), r4(collectionRatio(taxCapacity(w, k.id), kingdomPeople(w, k.id))), 'pct', 1)),
      }),
    },
    related: ['admin-capacity', 'tax-laws'], seenIn: ['finance'], source: ['economy.ts collectionRatio'], design: ['9.1'],
  },
  {
    id: 'admin-capacity', category: 'state', title: t('행정청 한도와 종이', 'Administrative capacity and paper'),
    rule: t('행정청 한도 = Σ {0}명 × {1} × 레벨 × 가동률 × 작업 인원 × 효율 × 원료 충족. 세습 관료제는 하급 귀족만, 전문 관료제는 기술자만 쓰고, 전문 관료제는 한도가 3배이고 종이를 쓴다. 시작 행정청은 왕국 인구 × {2}를 감당한다. 걷힌 세금은 한도 기여 비율대로 행정청 매출로 잡힌다.', 'Capacity = Σ {0} × {1} × level × util × crew × efficiency × input fill. Hereditary bureaucrats employ only gentry, professional bureaucrats only skilled workers; professional bureaucrats give 3× and consume paper. The starting administration covers population × {2}. Taxes count as administration revenue by capacity share.'),
    params: [p('1레벨 기본 인구', 'People per level', () => TAX_PEOPLE_PER_LEVEL, 'people'), tune('adminScale', '배율', 'Scale'), tune('adminStart', '시작 한도 ÷ 인구', 'Start capacity ÷ population'),
      p('세습 관료제 하급 귀족 (레벨당)', 'Gentry per hereditary level', () => getMethod('admin', 'admin_hereditary').workers.gentry ?? 0, 'people'),
      p('전문 관료제 기술자 (레벨당)', 'Skilled per professional level', () => getMethod('admin', 'admin_professional').workers.skilled ?? 0, 'people'),
      p('전문 관료제 종이 (레벨당 하루)', 'Paper per professional level/day', () => getMethod('admin', 'admin_professional').inputs.paper ?? 0, 'good')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx);
        const admins = w.buildings.filter((b) => b.typeId === 'admin' && regionById(w, b.regionId).kingdomId === k.id);
        return {
          rows: [row('한도', 'Capacity', Math.round(taxCapacity(w, k.id)), 'people'), row('인구', 'Population', Math.round(kingdomPeople(w, k.id)), 'people')],
          bars: admins.map((b) => bar(t(`${regionById(w, b.regionId).name} ${b.level}`, `${regionNameEn(b.regionId)} ${b.level}`), Math.round(adminCapacityOf(b)), 'people')),
        };
      },
    },
    related: ['collection', 'input-fill', 'ai-gov-inputs', 'ai-methods'], seenIn: ['finance', 'region'], source: ['finance.ts adminCapacityOf', 'data.ts admin'], design: ['9.1'],
  },
  {
    id: 'budget-steps', category: 'state', title: t('정책 단계', 'Policy steps'),
    rule: t('금액 편성은 없다. 손잡이는 세금 수준·국영 임금·복지의 세 단계(1~5, 3이 보통)다. 연구는 돈이 들지 않는다. 정부 건물(행정청·건축사무소·학교)은 늘 다 돈다. 행정청·학교는 국고가 운영비를 내고, 건축사무소는 공사 수수료로 운영비를 낸다. 국고가 비면 국채로 낸다. 수지 표는 손잡이별로 묶는다: 세금 수준 → 세금, 국영 임금 → 정부 건물 임금·국영 사업 손익의 건축사무소 임금·왕실 공사 (왕실 생산 건물 임금은 시장 임금이라 손잡이와 상관없다), 복지 → 복지, 나머지(관세·주조·정부 건물 원료·국채 이자)는 손잡이가 없다.', 'There is no line-item budget. The knobs are three steps (1–5, 3 is normal): tax level, state wages, welfare. Research costs no money. Government buildings always run at full. The treasury pays administration and schools; construction offices pay their way from construction fees. When the treasury is empty it issues bonds. The budget table groups lines by knob: tax level → taxes; state wages → government wages, construction-office wages inside state enterprises, and crown construction (crown producers pay market wages, outside the knob); welfare → welfare; the rest (tariffs, minting, government inputs, bond interest) has no knob.'),
    params: [tune('taxLevels', '세금 수준', 'Tax level', 'x'), tune('govWageLevels', '국영 임금', 'State wages', 'x'), tune('welfareLevels', '복지 목표 생활수준', 'Welfare target SoL')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), bp = budgetPreview(w, k.id);
        return {
          rows: [row('세금 · 임금 · 복지', 'Tax · wages · welfare', `${k.budget.tax} · ${k.budget.wages} · ${k.budget.welfare}`), row('주간 순수지', 'Weekly net', bp.net, 'florin')],
          bars: bp.lines.map((l) => bar(BUDGET_LINE_LABELS[l.key], l.weekly, 'florin')),
        };
      },
    },
    related: ['tax-levels', 'state-wages', 'research', 'treasury', 'ai-budget'], seenIn: ['finance'], source: ['finance.ts spendBudget', 'budget.ts budgetPreview'], design: ['9.2'],
  },
  {
    id: 'research', category: 'state', title: t('연구', 'Research'),
    rule: t('연구는 돈이 들지 않는다. 주간 연구 포인트 = {0} + {1} × 왕국 노동 인구의 고등 졸업자 비율(%). 포인트는 고른 기술에 쌓이고, 기술을 바꿔도 쌓인 만큼 남는다. 고른 기술이 없으면 그 주 포인트는 사라진다. 고등 졸업자는 학교에서 나온다.', 'Research costs no money. Weekly research points = {0} + {1} × the share of the kingdom workforce with higher schooling (%). Points build up on the chosen tech and stay there if you switch. With no tech chosen, that week\'s points are lost. Schools produce those graduates.'),
    formula: 'points/week = {0} + {1} × higher%',
    params: [tune('researchBase', '기본 포인트', 'Base points', 'pt'), tune('researchPerHigher', '고등 졸업자 1%당', 'Per 1% higher schooled', 'pt')],
    example: () => {
      const w = exampleWorld(), k = w.kingdoms[0], higher = kingdomSchooled(w, k.id).higher, pts = researchPoints(w, k.id);
      return {
        inputs: [row('시작 고등 졸업자', 'Starting higher schooled', r4(higher), 'pct'), row('1단계 기술', 'Tier-1 tech', TECH_COST[1], 'pt')],
        steps: [row('주간 연구 포인트', 'Points per week', r2(pts), 'pt')],
        result: [row('1단계 기술까지', 'Weeks to a tier-1 tech', Math.ceil(TECH_COST[1] / pts), 'week')],
      };
    },
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k), cur = gov?.research.current, pts = researchPoints(w, k.id);
        const left = cur ? Math.max(0, (TECHS.find((x) => x.id === cur)?.cost ?? 0) - (gov!.research.progress[cur] ?? 0)) : 0;
        return { rows: [row('고등 졸업자', 'Higher schooled', r4(kingdomSchooled(w, k.id).higher), 'pct'), row('주간 연구 포인트', 'Points per week', r2(pts), 'pt'), row('남은 주', 'Weeks left', cur ? Math.ceil(left / pts) : '-', 'week')] };
      },
    },
    related: ['tech', 'education', 'schools', 'ai-research'], seenIn: ['finance'], source: ['finance.ts researchPoints', 'finance.ts advanceResearch'], design: ['3.3', '9.2'],
  },
  {
    id: 'treasury', category: 'state', title: t('국고와 수지', 'Treasury and balance'),
    rule: t('주간 세입 = 세금 + 토지세 + 관세 + 주조. 지출 = 행정청·학교 임금·원료 + 이자 + 복지 + 왕실 공사(자기 건축사무소에 낸 수수료). 국영 사업 손익 = 왕실 생산 건물과 건축사무소의 매출 − 원료 − 임금으로, 국고에 바로 들고 난다. 사무소 매출에는 왕실 공사 수수료도 들어 있어 왕실 공사 줄과 서로 지운다. AI는 국고 ÷ 주간 지출(몇 주치)로 판단한다 (지출에서 건축사무소 손익을 빼고, 왕실 생산 건물 손익은 넣지 않는다). 시작 국고는 운영비 {0}주치다.', 'Weekly revenue = taxes + land tax + tariffs + mint. Spending = administration and school wages and inputs + interest + welfare + crown construction (fees paid to its own construction office). State enterprises = sales − inputs − wages of crown production buildings and construction offices; it goes straight into or out of the treasury. Office sales include the crown\'s own construction fees, which cancel against the crown construction line. AI judges the treasury in weeks of spending (spending net of the office\'s profit; production buildings left out). The start treasury is {0} weeks of upkeep.'),
    params: [tune('startTreasuryWeeks', '시작 국고', 'Start treasury', 'week')],
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), gov = govOf(w, k), exp = k.expenseEma ?? 0;
        return { rows: [row('국고', 'Treasury', Math.round(gov?.cash ?? 0), 'florin'), row('빚', 'Debt', Math.round(gov?.debt ?? 0), 'florin'), row('주간 지출 이동평균', 'Weekly spending EMA', Math.round(exp), 'florin'), row('몇 주치', 'Weeks covered', exp > 0 ? r2((gov?.cash ?? 0) / exp) : '-', 'week'), row('지난주 국영 사업 손익', 'Last week\'s state enterprises', Math.round(k.lastBudget?.firms ?? 0), 'florin'), row('그중 건축사무소', 'Of which construction office', Math.round(k.lastBudget?.office ?? 0), 'florin'), row('지난주 왕실 공사', 'Last week\'s crown construction', Math.round(k.lastBudget?.build ?? 0), 'florin'), row('지난주 민간 공사 수수료', 'Last week\'s private construction fees', Math.round(k.lastBudget?.fees ?? 0), 'florin')] };
      },
    },
    related: ['budget-steps', 'ai-budget', 'mint'], seenIn: ['finance'], source: ['finance.ts spendBudget', 'budget.ts budgetPreview', 'budget.ts budgetDrill'], design: ['9', '9.2'],
  },
  {
    id: 'welfare', category: 'state', title: t('복지 (최저 생활수준 보장)', 'Welfare (minimum living standard)'),
    rule: t('매일 왕실은 복지법이 덮는 pop 중 생활수준이 목표보다 낮은 pop 에게, 그날 소득이 목표 소득에 모자란 만큼을 준다. 목표 = 복지 단계의 생활수준. 목표 소득 = (목표 + 1) 부 단계 묶음의 하루 비용 (부는 소득이 다음 단계 묶음 비용을 넘어야 오른다). 복지법: 없음 / 구빈법(소작농·실업자) / 임금 보조(임금 일자리) / 보편 보장(귀족·자본가를 뺀 모두). 하나만, 바꾸는 데 {1}일. 국고 현금이 모자라면 가진 만큼 같은 비율로 준다 (복지로 빚을 지지 않는다). 복지는 하루에 지난주 세입의 단계 × {5} ÷ 7 까지만 쓴다. 넘으면 같은 비율로 줄인다.', 'Each day the crown pays every covered pop whose living standard is below the target the amount its day\'s income falls short of the target income. Target = the welfare step\'s living standard. Target income = daily cost of the (target + 1) wealth basket (wealth only rises when income beats the next step\'s basket). Laws: none / poor laws (tenants and jobless) / wage subsidies (wage jobs) / universal (everyone but nobles and capitalists). One at a time, {1} days to change. If cash is short it pays what it has pro rata (no borrowing for welfare). A day\'s welfare never exceeds step × {5} of last week\'s revenue ÷ 7; above that it is cut pro rata.'),
    formula: '지급 = max(0, 인구 × 목표 소득(1인) − (그날 현금 소득 + 현물 시장가))   (생활수준 < 목표인 대상 pop)\n하루 합 ≤ min(국고 현금, 지난주 세입 ÷ 7 × {2} × 단계 ÷ {4})\n모자라면 같은 비율로 줄인다. welfareFill 1 이면 생활수준이 낮은 pop 부터 다 채운다 (같으면 필요가 적은 pop 먼저)',
    params: [tune('welfareLevels', '목표 생활수준 (단계 1~5)', 'Target SoL (steps 1–5)'), tune('lawDays', '바꾸는 날 수', 'Change days', 'day'), tune('welfareCap', '복지 상한 (세입 비율 × 단계 ÷ 단계 수, 0 = 끔)', 'Welfare cap (revenue share × step ÷ steps, 0 = off)', 'x'), tune('welfareFill', '차례 채우기 (1 = 돈이 모자라면 생활수준이 낮은 pop 부터, 0 = 같은 비율)', 'Lowest first (1 = when money is short, fill the lowest SoL first, 0 = same fraction)'), p('복지 단계 수', 'Welfare steps', () => BUDGET_STEPS), p('단계마다 세입 비율', 'Revenue share per step', () => `${Math.round(TUNE.welfareCap / BUDGET_STEPS * 100)}%`)],
    live: {
      pick: ['kingdom', 'region'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), reg = w.regions.find((x) => x.id === ctx.regionId) ?? w.regions.find((x) => x.kingdomId === k.id)!;
        const T = welfareTarget(k.budget.welfare);
        return {
          rows: [row('복지법', 'Welfare law', `${k.welfareLaw}${k.lawChange?.welfare ? ' → ' + k.lawChange.welfare.to : ''}`), row('목표 생활수준', 'Target SoL', T),
            row('목표 소득 (1인 하루, 이 지역)', 'Target income (per head, this region)', r2(welfareIncome(reg, T)), 'florin'),
            row('지난주 복지', 'Last week\'s welfare', Math.round(k.lastBudget?.welfare ?? 0), 'florin'), row('이번 주 복지 상한', 'Welfare cap this week', Math.round(welfareCapDaily(k) * 7), 'florin')],
          bars: (['poor', 'wage', 'universal'] as const).map((l) => bar(t(l, l), -Math.round(welfareWeekly(k, l, k.budget.welfare)), 'florin')),
        };
      },
    },
    related: ['budget-steps', 'wealth', 'ai-welfare', 'treasury'], seenIn: ['finance'], source: ['welfare.ts payWelfare', 'policy.ts startLawChange'], design: ['9.5'],
  },
  {
    id: 'interest-groups', category: 'state', title: t('이익집단 (읽기 전용)', 'Interest groups (read-only)'),
    rule: t('아직 효과가 없는 읽기 전용 층이다. pop 은 끌림 가중치 비율대로 이익집단 여섯(지주·자본가·소시민·농민·노동조합·지식인)을 나눠 지지한다. 끌림 = 직종별 가중치 + 기초 졸업자 비율 × {0} (비율이 {1} 미만이면 0) + 자본가 {16} × 금융가 지분 가치 ÷ 1년 생활비 ({17}까지, 생활비 = 그 지역 값으로 부 단계 묶음을 1년 사는 비용). 정치 힘 = 인구 × 부 단계 × 선거 보정치 (투표법·직종별), 영향력 = 집단의 정치 힘 ÷ 모든 집단의 합. 투표법은 지금 모든 왕국이 {2}. 승인 = 지금 법 입장의 합(±{3}까지) + 제안 중이거나 최근에 바뀐 법(1·2·3칸 이상 {4}, 바뀐 뒤 {5}일 동안 줄어듦, ±{6}까지) + 1년 생활수준 변화율 × {7}(±{8}까지), 합 ±{9}까지. 영향력 {10} 이상은 힘셈, {11} 미만은 소외. 승인 {12} 이하 성남, {13} 이하 불만, {14} 이상 만족, {15} 이상 충성. 법이 바뀔 확률(아직 쓰지 않음) = 찬성 ÷ (찬성 + 반대): 찬성 = 새 법을 더 좋아하는 집단의 영향력 + 왕실 칸당 {18}, 반대 = 덜 좋아하는 집단의 영향력 × (충성·만족·중립 {19}, 불만 {20}, 성남 {21}), 소외된 집단은 세지 않는다.', 'A read-only layer with no effect yet. Pops split their support over six interest groups (landowners, industrialists, petite bourgeoisie, rural folk, trade unions, intelligentsia) by attraction weights. Attraction = per-profession weight + basic-schooled share × {0} for the intelligentsia (0 below {1}) + industrialists {16} × finance-house holdings ÷ a year of living costs (up to {17}; living costs = a year of the wealth-level basket at local prices). Political strength = size × wealth level × voting modifier (per voting law and profession); clout = a group\'s strength ÷ the sum over all groups. Every kingdom now has {2}. Approval = sum of stances on current laws (cap ±{3}) + proposed or recent law changes (1 / 2 / 3+ steps {4}, fading over {5} days after enactment, cap ±{6}) + one-year living-standard change × {7} (cap ±{8}), total cap ±{9}. Clout {10} or more is powerful, below {11} marginalised. Approval {12} or less angry, {13} or less unhappy, {14} or more happy, {15} or more loyal. Chance a law passes (not used yet) = support ÷ (support + opposition): support = clout of groups preferring the new law + the crown {18} per step, opposition = clout of groups preferring the old one × (loyal, happy or neutral {19}, unhappy {20}, angry {21}); marginalised groups do not count.'),
    formula: '영향력(집단) = Σ pop 인구 × 부 단계 × 선거 보정치 × 그 집단 몫 ÷ 모든 집단의 합',
    params: [p('지식인 끌림 (졸업자 비율 1당)', 'Intelligentsia per schooled share', () => IG_SCHOOLED_WEIGHT), p('지식인 졸업자 비율 하한', 'Intelligentsia schooled floor', () => IG_SCHOOLED_MIN, 'pct'), p('투표법', 'Voting law', () => VOTING_NAMES[DEFAULT_VOTING_LAW].ko),
      p('법 입장 한도', 'Stance cap', () => IG_STANCE_CAP), p('법 바꾸기 충격', 'Law change shock', () => IG_CHANGE_STEPS.join(' / ')), p('충격이 줄어드는 날', 'Shock fades over', () => IG_CHANGE_DAYS, 'day'), p('충격 한도', 'Shock cap', () => IG_CHANGE_CAP),
      p('생활수준 항 배율', 'Living standard factor', () => IG_SOL_PER, 'x'), p('생활수준 항 한도', 'Living standard cap', () => IG_SOL_CAP), p('승인 한도', 'Approval cap', () => IG_APPROVAL_CAP),
      p('힘셈', 'Powerful', () => IG_POWERFUL, 'pct'), p('소외', 'Marginalised', () => IG_MARGINAL, 'pct'),
      p('성남', 'Angry', () => IG_MOOD_AT.angry), p('불만', 'Unhappy', () => IG_MOOD_AT.unhappy), p('만족', 'Happy', () => IG_MOOD_AT.happy), p('충성', 'Loyal', () => IG_MOOD_AT.loyal),
      p('자본가 지분 끌림 (1년 생활비당)', 'Industrialists per year of living costs in shares', () => IG_FUND_WEIGHT), p('자본가 지분 끌림 상한', 'Industrialists share attraction cap', () => IG_FUND_MAX),
      p('왕실 찬성 (칸당)', 'Crown support per step', () => LAW_CROWN_PER_STEP, 'pct'), p('반대 배율 (충성·만족·중립)', 'Opposition (loyal, happy, neutral)', () => LAW_OPPOSE_MULT.neutral, 'x'), p('반대 배율 (불만)', 'Opposition (unhappy)', () => LAW_OPPOSE_MULT.unhappy, 'x'), p('반대 배율 (성남)', 'Opposition (angry)', () => LAW_OPPOSE_MULT.angry, 'x')],
    example: () => {
      const m = VOTE_MOD[DEFAULT_VOTING_LAW];
      return {
        inputs: VOTING_LAWS.map((v) => row(VOTING_NAMES[v].ko, VOTING_NAMES[v].en, `${VOTE_MOD[v].peasant} / ${VOTE_MOD[v].unskilled} / ${VOTE_MOD[v].skilled} / ${VOTE_MOD[v].gentry} / ${VOTE_MOD[v].aristocrat}${v === 'census' ? ' (+ 기초 졸업자 비율)' : ''}`)),
        steps: [row('선거 보정치 (소작농 / 노동자 / 기술자 / 하급 귀족 / 상급 귀족)', 'Voting modifier (tenant / labourer / skilled / gentry / high noble)', '-')],
        result: [row('지금 투표법의 상급 귀족 ÷ 노동자', 'High noble ÷ labourer under the current law', r2(m.aristocrat / m.unskilled), 'x')],
      };
    },
    live: {
      pick: ['kingdom'], run: (w, ctx) => {
        const k = kingdomOfCtx(w, ctx), st = interestGroups(w, k.id);
        const wl = ['none', 'poor', 'wage', 'universal'] as const, i = wl.indexOf(k.welfareLaw);
        const c = lawChance(w, k.id, 'welfare', wl[i === 0 ? 1 : i - 1]);
        return {
          bars: st.groups.map((g) => bar(t(g.name, g.nameEn), r2(g.clout), 'pct', 1)),
          rows: [...st.groups.map((g) => row(g.name, g.nameEn, `${r2(g.approval)} (${g.mood})`)), row('복지법 한 칸 바꿀 확률', 'Chance of a one-step welfare change', r2(c.chance), 'pct')],
        };
      },
    },
    related: ['tax-laws', 'invest-law', 'welfare'], seenIn: [], source: ['interestGroups.ts interestGroups', 'interestGroups.ts lawChance'], design: ['9.6'],
  },
  {
    id: 'schools', category: 'state', title: t('학교', 'Schools'),
    rule: t('학교는 왕실만 짓고 땅을 쓰지 않는다. 귀족 가정교사는 레벨당 {0}명, 공립 학교(인쇄술)는 {1}명을 가르친다. 졸업자는 기술자와 전문가가 되고, 고등 졸업자가 많을수록 연구가 빠르다. 학비는 없고 임금은 왕실이 낸다. 왕실마다 인구가 가장 많은 지역에 귀족 가정교사 {2}레벨로 시작한다.', 'Only crowns build schools, which use no land. Noble tutors teach {0} per level, public schools (printing press) {1}. Graduates become skilled workers and experts, and higher graduates speed up research. There are no fees; the crown pays the wages. Each crown starts with {2} level(s) of noble tutors in its most populous region.'),
    params: [p('가정교사 정원', 'Tutor seats', () => getMethod('school', 'school_tutor').seats ?? 0, 'people'), p('공립 정원', 'Public seats', () => getMethod('school', 'school_basic').seats ?? 0, 'people'), p('시작 학교', 'Starting school', () => START_SCHOOL_LEVELS, 'level')],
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
    id: 'ai-overview', category: 'ai', title: t('AI 한 주', 'An AI week'),
    rule: t('AI는 매주 회사마다 돈다 (플레이어 제외). 국영과 민간이 같은 판단을 쓴다. 다른 점은 자금원(국고 / 저택·금융가 금고)과, 세법·정책 단계·연구·사무소 추가 건설은 왕실만 한다는 것이다.', 'AI runs weekly for every company except the player\'s. State and private use the same logic; they differ in funding (treasury / manor and district treasuries), and only crowns choose tax law, policy steps, research and office growth.'),
    formula: 'tax law → policy → wages → methods → research → construction → demolition',
    params: [],
    related: ['ai-tax-law', 'ai-budget', 'ai-methods', 'ai-construction'], seenIn: [], source: ['ai.ts runAi'], design: ['10'],
  },
  {
    id: 'ai-tax-law', category: 'ai', title: t('세법 고르기', 'Choosing a tax law'),
    rule: t('4주마다, 기술로 열리고 조건이 맞는 세법 중 예상 세입이 지금의 {0}배를 넘는 것으로 바꾸기 시작한다. 바꾼 뒤 {1}일은 안 바꾼다. 인두세(1인당 하루)가 소작농을 뺀 1인당 하루 소득의 {2}를 넘는 세법은 고르지 않고, 지금 그 세법이면 세입을 0으로 본다. 투자법은 열리고 조건이 맞으면 한 칸씩 넓힌다. {3} = 1이면 금융가 자산 비율이 투자법 다음 단계 기준에 못 미치는 동안 민간 공사비는 금융가가 먼저 낸다 (모자라면 저택이 함께 낸다). 바꾸기가 끝날 때 실패하면 그 법은 {1}일 동안 다시 시작하지 않는다.', 'Every 4 weeks, start switching to an unlocked law whose condition holds and whose expected revenue exceeds {0}× the current one. No switch again for {1} days. A law whose poll tax per person exceeds {2} of the daily income per non-peasant person is never picked, and counts as zero revenue if it is the current one. The investment law widens one step when unlocked and its condition holds. With {3} = 1, while the district asset share is below the next investment law\'s threshold, districts pay for private construction first (manors fill the rest). After a failed change the AI waits {1} days before trying that law again.'),
    params: [p('바꾸는 배율', 'Switch ratio', () => LAW_SWITCH, 'x'), p('쿨다운', 'Cooldown', () => LAW_COOLDOWN, 'day'), tune('pollTaxIncomeCap', '인두세 상한 (소득 대비)', 'Poll tax cap (share of income)', 'pct'), tune('lawSteer', '투자법 기준까지 금융가 먼저', 'Districts fund first below the next investment law')],
    related: ['tax-laws', 'invest-law', 'owner-treasury'], seenIn: ['finance'], source: ['ai.ts chooseTaxLaw', 'finance.ts lawRevenue', 'policy.ts lawSteer', 'finance.ts chooseFunders'], design: ['10'],
  },
  {
    id: 'ai-budget', category: 'ai', title: t('정책 사다리', 'Policy ladder'),
    rule: t('4주마다 한 칸 움직인다. 빚이 있거나 국고가 지출 {0}주치 미만이고 줄었으면 긴축 쪽으로, {1}주치를 넘고 줄지 않았으면 세금을 내린다. 사다리: 국영 임금 4 → 세금 1~5 → 국영 임금 2·1. 기술을 다 열면 풀 때 임금 지수 1 이하에서 국영 임금을 {2}단계까지 올리고, 지수가 1을 넘으면 되돌린다. 행정청과 건축사무소 충원율 중 낮은 쪽이 {3} 아래인 동안은 국영 임금을 내리지 않고, 다른 손잡이보다 먼저 국영 임금을 한 칸 올린다.', 'Every 4 weeks one step: toward austerity if in debt or below {0} weeks of spending and falling; tax cuts above {1} weeks and not falling. Ladder: state wages 4 → tax 1–5 → state wages 2·1. With every tech researched, loosening raises state wages up to step {2} while the wage index is at most 1, and steps back when it exceeds 1. While the lower of administration and construction office staffing is below {3}, state wages are never cut and go up one step before any other dial.'),
    params: [tune('treasuryLowWeeks', '조이는 선', 'Tighten below', 'week'), tune('treasuryHighWeeks', '푸는 선', 'Loosen above', 'week'), tune('doneWageMax', '기술 완료 후 임금 상한', 'Wage cap after research'),
      p('행정청 충원 기준', 'Administration staffed at', () => ADMIN_STAFFED, 'pct')],
    related: ['budget-steps', 'treasury', 'ai-schools', 'ai-welfare'], seenIn: ['finance'], source: ['ai.ts adjustBudget'], design: ['10'],
  },
  {
    id: 'ai-welfare', category: 'ai', title: t('복지 고르기', 'Choosing welfare'),
    rule: t('조일 때는 복지를 가장 먼저 줄인다 (단계를 1까지, 빚이 있으면 그다음 복지법을 끈다). 감당 = 국고 ≥ (복지를 뺀 주간 지출 + 그 복지의 주간 예상액, 복지 상한을 넘지 않는다) × {0}주. 다른 손잡이를 움직이지 않은 점검에서, 법마다 감당할 수 있는 가장 높은 단계에서 목표 소득에 모자란 사람이 가장 많은 법을 켜고(단계 1부터) 한 칸씩 올린다. 다른 법이 {1}배 넘게 많이 도우면 바꾼다 (바꾼 뒤 {2}일은 안 바꾼다). 조이지 않아도 국고가 줄며 {0}주의 절반 아래면 한 칸 내린다.', 'When tight, welfare is cut first (step down to 1, then, if in debt, the law is switched off). Affordable = treasury ≥ (weekly spending without welfare + that welfare\'s weekly estimate, never above the welfare cap) × {0} weeks. On a check where no other knob moved, the crown enables the law that helps the most people short of the target income at the highest step it can afford (starting at step 1) and raises one step at a time. It switches law when another helps more than {1}× as many (not again for {2} days). When not tight but falling below half of {0} weeks, it steps down.'),
    params: [tune('welfareWeeks', '복지 감당 주 수', 'Welfare cover weeks', 'week'), p('법 바꾸기 배수', 'Switch factor', () => WELFARE_SWITCH, 'x'), p('바꾼 뒤 쉬는 날', 'Cooldown', () => WELFARE_COOLDOWN, 'day')],
    related: ['welfare', 'ai-budget'], seenIn: ['finance'], source: ['ai.ts adjustBudget', 'ai.ts raiseWelfare', 'ai.ts cutWelfare'], design: ['10', '9.5'],
  },
  {
    id: 'ai-methods', category: 'ai', title: t('방식 바꾸기', 'Switching methods'),
    rule: t('생산 건물은 레벨당 하루 손익이 {4} + {5} 넘게 나은 방식으로 바꾼다 ({0}일 쿨다운, 원료가 끊겨 멈췄으면 쿨다운 없이, 다만 잠재 수요를 켜면 막 바꾼 생산 건물은 {7} 동안 이 예외를 쓰지 않는다). 지금 재직자를 더해도 일손을 {2} 이상 모을 수 없는 방식, 남는 양(대륙 공급 − 대륙 수요 + 이 건물이 지금 쓰는 양)이 필요의 {3} 미만인 투입재를 쓰는 방식은 고르지 않고, 지금 방식이 {2} 미만으로 채워지고 일손도 없으면 이윤이 낮아도 일손을 구할 수 있는 방식으로 바꾼다. 사무소는 자재를 구할 수 있는 방식 중 포인트 최대. 행정청은 한도 × 원료 충족이 {6} 넘게 큰 방식으로, 원료 없는 방식이면 충족 기억을 매주 {1}씩 1로 되돌린다.', 'Producers switch when daily profit per level beats the current method by {4} + {5} ({0}-day cooldown; none when starved of inputs, except that with latent demand on a producer that just switched does not use this for {7}). Methods that cannot be staffed to {2} (counting current workers), or that use an input whose spare amount (continental supply − continental demand + what this building uses now) is under {3} of need, are skipped; a building under {2} staffed with no labour for its method moves to a staffable one even at lower profit. Offices take the highest-point method with available materials. Administrations take the method with {6} more capacity × fill; on a no-input method the fill memory drifts back to 1 by {1} a week.'),
    params: [p('쿨다운', 'Cooldown', () => SWITCH_COOLDOWN, 'day'), tune('adminFillRetry', '행정청 재시도', 'Administration retry', 'pct'), tune('minStaffing', '일손 기준', 'Staffing threshold', 'pct'),
      p('공급 기준', 'Supply threshold', () => INPUT_SUPPLY_MIN, 'pct'),
      p('바꾸는 이익 차', 'Switch gain', () => SWITCH_GAIN, 'pct'), p('바꾸는 최소 차', 'Switch floor', () => SWITCH_FLOOR), p('행정청 바꾸는 차', 'Administration switch gain', () => ADMIN_SWITCH_GAIN, 'pct'), p('적응 기간', 'Ramp-up', () => RAMP_WEEKS, 'week')],
    related: ['input-fill', 'admin-capacity', 'methods-rule'], seenIn: ['company'], source: ['ai.ts manageBuildings'], design: ['10'],
  },
  {
    id: 'ai-utilization', category: 'production', title: t('가동률', 'Utilisation'),
    rule: t('파는 건물은 {0}주마다 가동률을 {1}씩 스스로 움직인다. 가동률이 고용·투입·산출을 함께 움직인다. 공급 ÷ 수요가 1 + {2}를 넘거나, 유보 자산 없이 적자이거나, 지난번에 올린 뒤 이익이 줄었으면 내린다. 그 밖에는 투입 충족이 {3} 이상이면 올려 본다. 가동률은 {4}~100%다. 왕실 정부 건물·건축사무소·무역회사는 늘 100%다. 꺼진 AI 건물은 마진이 {5}을 넘고 원료를 구할 수 있으면 {6}에서 다시 켜고, 그 뒤로는 이 규칙을 따른다.', 'Buildings that sell goods move their own utilisation by {1} every {0} weeks. Utilisation moves jobs, inputs and output together. It falls when supply ÷ demand is above 1 + {2}, when there is a loss with no reserve, or when profit fell after the last rise. Otherwise it tries a rise if input fill is at least {3}. Utilisation stays between {4} and 100%. Crown government buildings, construction offices and trading posts stay at 100%. A stopped AI building restarts at {6} when its margin is above {5} and inputs can be bought; after that this rule applies.'),
    params: [tune('outputWeeks', '탐색 주기', 'Search period', 'week'), tune('outputStep', '한 번에 움직이는 양', 'Step', 'pct'), tune('outputBand', '공급 초과 허용', 'Oversupply allowed', 'pct'), p('올리는 투입 충족', 'Fill needed to raise', () => RAISE_FILL, 'pct'), p('가동률 하한', 'Utilisation floor', () => MIN_UTILIZATION, 'pct'), p('다시 켜는 마진', 'Restart margin', () => RESTART_MARGIN, 'pct'), p('다시 켜는 가동률', 'Restart utilisation', () => RESTART_UTILIZATION, 'pct')],
    related: ['reserves', 'profit', 'ai-reserve'], seenIn: ['company'], source: ['production.ts adjustOutput', 'ai.ts manageBuildings'], design: ['7.1'],
  },
  {
    id: 'ai-research', category: 'ai', title: t('연구 고르기', 'Choosing research'),
    rule: t('고른 기술이 없으면 늘 (가치 + 1) ÷ 비용 × 무작위 (1 ± {0})가 가장 큰 기술을 고른다. 가치 = 여는 방식의 손익 개선(학교 기술은 모자란 자리 가치, 주민 수요를 여는 기술은 그 수요를 채울 레벨의 기본가 이윤). 후속 기술 가치의 절반을 물려받는다.', 'Whenever no tech is chosen, pick the tech with the highest (value + 1) ÷ cost × random (1 ± {0}). Value = profit gain from unlocked methods (school techs: missing seat value; techs that open resident demand: base-price profit of the levels that would fill it), plus half of successors\' value.'),
    params: [p('무작위 폭', 'Random spread', () => AI_JITTER, 'pct')],
    related: ['tech', 'research'], seenIn: ['finance'], source: ['ai.ts planResearch', 'outlook.ts techValue'], design: ['10'],
  },
  {
    id: 'ai-office', category: 'ai', title: t('사무소 늘리고 줄이기', 'Growing and shrinking offices'),
    rule: t('쓰인 포인트가 능력의 {0} 이상이고 대기가 {1}일을 넘으면, 빚 없고 국고가 넉넉할 때 늘린다 (남는 능력에도 임금은 낸다) (최소 max({2}, 지금의 {3})). 빈 레벨이나 남는 포인트가 {4}주 이어지면 헌다.', 'Grow when used points reach {0} of capacity and the queue exceeds {1} days, with no debt and a full treasury (spare capacity still costs wages) (at least max({2}, {3} of current)). Shrink after {4} weeks of empty levels or spare points.'),
    params: [tune('officeUseFull', '사용률', 'Use threshold', 'pct'), tune('officeTargetDays', '대기 목표', 'Queue target', 'day'), p('최소 추가 건설', 'Min block', () => OFFICE_BLOCK, 'level'), p('추가 건설 비율', 'Growth share', () => OFFICE_GROWTH, 'pct'), tune('officeShrinkWeeks', '철거 주 수', 'Shrink weeks', 'week')],
    related: ['build-points', 'ai-demolition'], seenIn: ['company'], source: ['ai.ts planConstruction', 'ai.ts reviewLevels'], design: ['10'],
  },
  {
    id: 'ai-construction', category: 'ai', title: t('착공', 'Starting construction'),
    rule: t('행정청·학교·무역회사를 이 판단으로 짓는다 (생산 건물은 유보 자산으로 늘리고 새 투자는 따로 한다). 주에 최대 {0}건. 연 손익 ÷ 공사비 > {1}이고 일손을 {2} 이상 ({3}일 안에) 모을 수 있는 후보 중, 덩어리({4}레벨)를 골라 점수 = 수익률 × 무작위 × (1 + {5} × 지역 자금 비율)이 가장 큰 것을 짓는다. 기상 조건이 걸린 땅은 뺀다. 이미 건물이 있으면 그 방식으로만 늘린다 ({7} = 1이면 그 건물이 바꾸지 못한 더 나은 방식을 옆에 새 건물로 공사 하나에 {8}레벨까지 짓는다). 빚이 현금보다 많은 왕실은 무역회사와 생산 건물을 새로 짓거나 늘리지 않는다 (행정청·학교·사무소는 그대로).', 'Administrations, schools and trading posts are built this way (producers grow by reserves and new investment is separate). Up to {0} starts a week. Candidates need yearly profit ÷ cost > {1} and {2} of jobs fillable within {3} days; chunks of {4} levels; score = return × random × (1 + {5} × local fund share). Land under a harvest condition is skipped. An existing building only grows in its own method ({7} = 1: a better method the building could not switch to is built next to it as a new building, up to {8} levels per project). A crown whose debt exceeds its cash neither starts nor expands trading posts or producers (administrations, schools and offices as before).'),
    params: [tune('startsPerWeek', '주간 착공', 'Starts per week'), tune('minRoi', '최소 수익률', 'Minimum return', 'pct'), tune('minStaffing', '일손 기준', 'Staffing threshold', 'pct'), p('일손 기간', 'Staffing horizon', () => STAFFING_HORIZON, 'day'), p('덩어리', 'Chunks', () => CHUNKS.join(' / ')), tune('localBias', '지역 가산', 'Local bias', 'pct'),
      tune('schoolTaxMax', '학교 짓는 세금 상한', 'Max tax step for schools'),
      tune('aiMixedMethods', '옆에 새 방식 짓기', 'Build a better method alongside'), p('새 방식 레벨 상한', 'Alongside level cap', () => MIXED_LEVELS, 'level')],
    related: ['ai-outlook', 'owner-treasury', 'land'], seenIn: ['company'], source: ['ai.ts planConstruction', 'ai.ts pickProject'], design: ['10'],
  },
  {
    id: 'ai-outlook', category: 'ai', title: t('장기 손익 전망', 'Long-run valuation'),
    rule: t('가동률 1/0.75/0.5/0.25 중 손익이 가장 큰 값을 쓴다. 매출 = 산출 × 지금 수요가 사 가는 비율 × 값, 값 = (내 산출을 더한 뒤의 장기 가격 + 현지 가격) ÷ 2. 지금 수요 = 대륙 수요(이동평균) + 공사 중 건물의 투입 + 대체 수요 + 데려올 소작농의 수확(새 건물과 공사 중 건물의 하급 일꾼 × 그 지역 하급 곳간 중 소작농 몫 × 1인당 소작 산출), 사 가는 비율 = min(1, 지금 수요 ÷ (공급 + 공사 중 산출 + 내 산출)), 장기 가격은 같은 수요와 공급을 가격 공식에 넣은 값이다. 지역 밖으로 파는 몫은 운송비를 뺀다. 원료 값 = (사들인 뒤의 장기 가격 + 현지 가격) ÷ 2. 생산 건물 임금은 민간·왕실 모두 max(그 지역 회사 임금, 지역 시장 임금 52주 이동평균) (왕실 행정청은 그 지역 국영 임금. 지역 임금이 아직 없을 때만 max(지금 임금, 기본 × {0})). 새로 짓는 레벨의 매출과 원료비에 투입 충족을 곱한다 (인건비는 그대로): 투입재마다 min(1, 남는 양 ÷ 그 가동률의 필요) 중 가장 작은 값. 남는 양 = 대륙 공급(이동평균, 절반 넘게 지은 공사의 산출 포함) − 대륙 수요(이동평균) − 공사 중 건물의 투입이고, 같은 주에 착공을 정할 때마다 그 투입을 뺀다. 아무도 만들지도(공사 중 포함) 쓰지도 않는 투입재는 1로 본다 (첫 공사). 지역 밖으로 못 나가는 상품(운송)은 그 지역의 수요·공급만 세고, 값은 내 산출을 더한 그 지역 장기 가격이며, 2레벨 이상 덩어리는 산출이 그 지역의 모자란 양을 넘지 않을 때만 짓는다.', 'Use the best of utilisation 1/0.75/0.5/0.25. Revenue = output × share bought by current demand × price, price = (long-run price after adding this output + local price) ÷ 2. Current demand = continental demand (moving average) + inputs of buildings under construction + substitution + the harvest of tenants the new and pending buildings take on (their unskilled/farmer jobs × the tenant share of the regional labour pool × tenant output per head); share bought = min(1, current demand ÷ (supply + pending output + this output)); the long-run price feeds the same demand and supply into the price formula. Output sold outside the region pays shipping. Input price = (long-run price after buying + local) ÷ 2. Producer wages = max(regional company wage, 52-week regional market wage average) for private houses and crowns alike (crown administrations use the regional state wage; only before a region has market wages, max(current, base × {0})). Revenue and input cost of new levels are multiplied by input fill (wages are not): the smallest of min(1, spare ÷ need at that utilisation) over inputs. Spare = continental supply (moving average, incl. output of projects more than half built) − continental demand (moving average) − inputs of buildings under construction; each start decided in the same week subtracts its inputs. An input nobody makes (incl. projects) or uses counts as fully filled (first project). Goods that cannot leave their region (transport) count only the demand and supply of that region; their price is the long-run price of that region with this output added, and chunks above one level are built only if their output fits within the shortfall of that region.'),
    params: [tune('investWage', '임금 바닥', 'Wage floor', 'x')],
    related: ['price-formula', 'ai-construction', 'substitution'], seenIn: [], source: ['outlook.ts valueMethod', 'outlook.ts marketOutlook'], design: ['10'],
  },
  {
    id: 'ai-demolition', category: 'ai', title: t('철거 판단', 'Demolition review'),
    rule: t('유보 자산으로 메우는 건물은 세지 않는다. 마지막 1레벨의 장기 손익이 {0}주 연속 마이너스면 레벨의 1/4(최소 1)을 철거 대기에 올린다. 무역회사는 {2}주를 본다. 다시 이익이면 취소한다. {1} ≥ 1이면 왕실 행정청은 마지막 1레벨 대신 평균 손익(행정청 전체가 걷는 세금 ÷ 징세 한도 × 1레벨 한도 − 1레벨 비용)으로 보고, 왕국의 마지막 행정청 레벨은 남긴다. {1} = 2면 걷을 세금을 보통 세금 수준(3단계)으로 환산한다. 720일이 지나도 50% 미만인 공사는 취소한다.', 'Buildings covering losses from reserves are skipped. If the last level\'s long-run profit is negative for {0} weeks, a quarter of the levels (min 1) are queued for demolition; cancelled if profitable again. Trading posts wait {2} weeks. With {1} >= 1, crown administration is valued by its average instead of its last level (tax the whole administration collects / tax capacity x one level of capacity - one level of cost) and the last administration level of the kingdom is kept. With {1} = 2 the tax owed is scaled to the normal tax step (3). Projects under 50% after 720 days are cancelled.'),
    params: [tune('shrinkWeeks', '연속 주 수', 'Weeks', 'week'), tune('aiAdminValue', '행정청 평균 손익', 'Administration valued by average'), tune('tradeShrinkWeeks', '무역회사 연속 주 수', 'Trading post weeks', 'week')],
    related: ['demolition', 'ai-swap', 'reserves'], seenIn: ['company'], source: ['ai.ts reviewLevels', 'ai.ts adminAverage'], design: ['10'],
  },
  {
    id: 'ai-reserve', category: 'ai', title: t('유보 자산으로 늘리고 줄이기', 'Growing and shrinking by reserves'),
    rule: t('생산 건물은 전망을 보지 않는다. 매주 유보 자산이 상한의 {3}을 넘은 만큼 추가 건설 확률이 오르고, 가득 차면 주에 {2}이다 (땅과 돈이 있을 때 1레벨, 확률은 AI 난수). {2} = 0이면 늘리지 않는다. {6} > 0이면 추가 건설 확률이 뽑혀도 그 지역 그 방식 산출의 예상 공급 ÷ 수요(공급 이동평균 + 모든 회사의 공사 중 레벨 산출, ÷ 수요 이동평균, 산출이 둘이면 기본가 값으로 가중 평균)가 {6}를 넘는 주에는 늘리지 않는다 ({6} = 0이면 보지 않는다). 유보 자산이 0이고 주간 손익이 마이너스인 주가 {1}주 이어지면 1레벨 헌다 (마지막 레벨이면 건물이 없어진다). 이 철거는 왕국에서 다른 건물이 원료로 쓰는 상품의 마지막 생산 건물(자동 건물 제외)의 마지막 레벨을 적자여도 헐지 않는다. 늘릴 1레벨은 왕국 안에서 그 산출의 예상 공급 ÷ 수요가 가장 낮고 땅·부지·일손(자격자)이 되는 지역에 짓는다 (같으면 그 건물 지역). 민간 회사는 저택·금융가 금고가 모자라 늘리지 못할 때 그 건물 유보 자산으로 모자란 돈을 낸다 (회사 현금에서 금고로 옮긴다). {7} > 0이면 AI 가 한 지역에서 한 생산 건물 종류의 철거를 명령한 뒤 {7}주 동안 AI 는 그 지역에 그 종류를 짓지도 늘리지도 않는다 (신규 투자·추가 건설·입지 선정·정부 원료 확보 모두, 왕실·민간 모두). 새 투자: 지역 값이 기본가의 {4}배 이상인 주가 {0}주 이어진 상품을 그 지역에서 아무도 만들지 않거나, 투입 충족이 {5} 미만인 주가 {0}주 이어진 건물의 가장 모자란 투입재를 왕국에서 아무도 만들지 않으면 그 상품을 내는 건물을 1레벨 짓는다. 행정청·학교·사무소·무역회사는 착공·철거 판단(장기 손익 전망)을 쓴다. 잠재 수요 (방식 {8}, 0 = 끔): 기술로 열린 방식이 원료가 없어서만 막혔고 더 나으면, 값이 기본가여도 왕국에 생산 건물이 없으면 그 원료를 짓는다. 가장 윗단 원료부터, 막힌 건물 중 가장 작은 건물이 바꿀 만큼 짓는다. 이런 상품이나 열린 방식이 쓰는데 왕국에 쓰는 건물이 없는 상품, 그 윗단을 혼자 내는 건물은 마지막 레벨을 남기며, 막 바꾼 생산 건물은 적응 기간에 굶었다고 바로 되돌리지 않는다. 방식 2·3 이면 왕실은 국고가 조이지 않는 한 남길 돈 선을 넘어 짓고, 일손이 모자란 곳에 임금 웃돈을 얹는다. {9} = 0이면 굶은 주를 세지 않아 원료 쪽 새 투자를 하지 않는다.', 'Producers ignore forecasts. Each week the chance to grow one level rises with the reserve above {3} of its cap, reaching {2} when full (if land and funds allow; drawn from the AI random numbers). With {2} = 0 nothing grows. With {6} > 0 a drawn expansion is skipped in any week when the projected supply ÷ demand of its method\'s output in that region (supply average plus the output of all levels under construction there, over the demand average; two outputs are averaged by base-price value) is above {6} ({6} = 0 never checks). After {1} weeks with an empty reserve and a weekly loss it loses one level (the last level removes the building). This demolition never removes the last level of the kingdom\'s last producer (excluding automatic buildings) of a good that another building there uses as an input, even at a loss. The new level goes to the kingdom region with the lowest projected supply ÷ demand of that output that has land, plots and qualified workers (ties keep the building’s region). A private house whose owner treasuries cannot fund the level pays the shortfall from that building’s reserve (moved from house cash to the treasury). With {7} > 0, once any AI orders a demolition of a producer type in a region, no AI builds or expands that type there for {7} weeks (new investment, growth, growth location and government input securing alike, crown and private). New investment: a good whose regional price stayed at {4}× base or more for {0} weeks with no producer in that region, or the scarcest input of a building whose input fill stayed under {5} for {0} weeks with no producer in the kingdom, gets a one-level producer. Latent demand (mode {8}, 0 = off): when a method unlocked by technology is blocked only by a missing input and would do better, the kingdom builds that input if it has no producer, even at the base price, the furthest upstream input first, sized for the smallest blocked building. The sole producer of such a good, of a good an unlocked method uses but nobody in the kingdom consumes yet, or of its upstream input keeps its last level, and a producer that just switched does not switch straight back for being starved during the ramp-up weeks. In modes 2 and 3 the crown pays for this past its keep line while the treasury is not tight and adds a wage premium where the building lacks staff. Administrations, schools, offices and trading posts use the construction and demolition reviews (long-run valuation). With {9} = 0 starved weeks are not counted and input-side trials stop.'),
    params: [p('연속 주 수', 'Weeks in a row', () => RESERVE_STREAK, 'week'), tune('shrinkWeeks', '철거까지 적자 주', 'Loss weeks before shrinking'), tune('reserveGrowMax', '추가 건설 확률 (가득 참)', 'Grow chance when full'), tune('reserveGrowFrom', '추가 건설 시작 유보 비율', 'Grow from reserve share'),
      p('새 투자 값 배수', 'Trial price multiple', () => TRIAL_PRICE, 'x'), p('굶는 투입 충족', 'Starving fill', () => STARVE_FILL, 'pct'), tune('aiGlutSD', '추가 건설 막는 예상 공급 ÷ 수요', 'Projected supply ÷ demand blocking growth', 'x'), tune('aiRebuildWait', '다시 짓기 기다림', 'Rebuild wait', 'week'), tune('aiLatentInput', '잠재 수요 방식', 'Latent demand mode'), tune('starveWeeks', '굶은 주 세기', 'Count starved weeks', 'week')],
    related: ['reserves', 'ai-construction', 'ai-demolition'], seenIn: ['company'], source: ['ai.ts reserveLevels', 'ai.ts planTrials', 'economy.ts methodSD', 'economy.ts projectedSD', 'ai.ts keepLast', 'ai.ts latentWants', 'ai.ts crownPioneerPremium', 'ai.ts growRegion', 'ai.ts fundFromReserve', 'ai.ts rebuildBlocked'], design: ['10'],
  },
  {
    id: 'ai-trim', category: 'ai', title: t('넘친 상품 설비 줄이기', 'Trimming oversupplied capacity'),
    rule: t('{0} > 0이면 0일부터 {1}주가 지난 뒤 매주 지역·상품마다 본다: 예상 공급 ÷ 수요(공급 이동평균 + 공사 중 레벨 산출, ÷ 수요 이동평균)가 {0} 이상이면 그 상품을 내는 AI 생산 건물 중 레벨당 손익이 가장 나쁜 것(새 건물·추가 건설 공사 중·마지막 공급자 제외)을 1레벨 헌다. 다만 그 레벨 산출을 공급에서, 그 레벨 일꾼 식구가 사던 양을 수요에서 뺀 예상 공급 ÷ 수요가 추가 건설 문턱 {2} 아래가 되면 헐지 않는다. 헌 뒤 {3}주는 그 지역 그 상품을 다시 헐지 않고, {4} > 0이면 그때 예상 공급 ÷ 수요가 헐 때보다 내려가지 않았으면 {4}주 더 쉰다. AI 판단이며 플레이어 건물은 헐지 않는다 ({0} = 0이면 끔).', 'With {0} > 0, from week {1} on, each region and good is checked weekly: if projected supply ÷ demand (supply average plus output of levels under construction, over the demand average) is {0} or more, the AI producer of that good with the worst profit per level (not new, not expanding, not the last supplier) loses one level, unless removing that level’s output from supply and its workers’ families’ purchases from demand would put projected supply ÷ demand below the growth threshold {2}. After a removal that region and good are left alone for {3} weeks; with {4} > 0, if projected supply ÷ demand has not fallen below its level at the removal by then, they are left alone for {4} more weeks. AI decision only; player buildings are never removed ({0} = 0 turns it off).'),
    params: [tune('aiTrimSD', '줄이기 시작 공급 ÷ 수요', 'Supply ÷ demand starting trims', 'x'), tune('aiTrimFrom', '시작 주', 'Starting week', 'week'), tune('aiGlutSD', '추가 건설 막는 예상 공급 ÷ 수요', 'Projected supply ÷ demand blocking growth', 'x'), p('쉬는 주', 'Wait weeks', () => TRIM_WAIT_WEEKS, 'week'), tune('aiTrimPause', '듣지 않을 때 쉬는 주', 'Pause when trims do not help', 'week')],
    related: ['ai-reserve', 'ai-demolition'], seenIn: ['company'], source: ['ai.ts trimExit', 'ai.ts workerDemandPerLevel', 'economy.ts projectedSD'], design: ['10'],
  },
  {
    id: 'ai-swap', category: 'ai', title: t('땅 바꾸기', 'Swapping land'),
    rule: t('땅이 없어 못 짓는 최고 후보의 수익률이 같은 땅 건물 중 최저 수익률의 {0}를 넘으면 그 건물을 후보 덩어리만큼 헌다. 정부 건물은 헐지 않는다.', 'If the best blocked candidate\'s return exceeds {0}× the worst return on that land type, that building is demolished by the candidate\'s chunk. Government buildings are never swapped.'),
    params: [tune('swapMult', '배수', 'Multiple', 'x')],
    related: ['land', 'ai-demolition'], seenIn: ['company'], source: ['ai.ts swapLand'], design: ['10'],
  },
  {
    id: 'ai-schools', category: 'ai', title: t('학교 판단', 'School decisions'),
    rule: t('AI 왕실은 기술자·전문가 일자리(공사 중 포함) 1개마다 졸업자 {0}명을 두려 한다. 5년 안에 모자랄 만큼만 자리를 센다. 자리 가치 = {1} × (1 + 숙련 일자리 부족). 공익 − 인건비로 짓고, 세금이 {2}단계를 넘으면 새로 짓지 않는다.', 'AI crowns want {0} graduates per skilled or expert job, counting jobs under construction, and count only the seats needed to close the gap within 5 years. Seat value = {1} × (1 + skilled-job gap). Built on public value − wages; none when tax is above step {2}.'),
    params: [tune('schoolTarget', '일자리당 졸업자', 'Graduates per job'), tune('schoolValue', '자리 가치', 'Seat value', 'florin'), tune('schoolTaxMax', '세금 상한', 'Tax step cap')],
    related: ['schools', 'education', 'ai-budget'], seenIn: ['finance'], source: ['ai.ts schoolValuation', 'ai.ts schoolWanted'], design: ['10'],
  },
  {
    id: 'ai-gov-inputs', category: 'ai', title: t('정부 원료 확보', 'Securing government inputs'),
    rule: t('왕실은 행정청이 쓸 원료(전문 관료제의 종이)를 왕국 안에서 댈 만큼 생산 건물을 직접 짓고 공사 맨 앞에 둔다. 국고가 조이지 않으면 남길 돈 선을 넘어서도 짓는다.', 'Crowns build enough producers inside the kingdom for administration inputs (paper for professional bureaucrats) and put them first in the queue, even beyond the cash reserve line unless the treasury is tight.'),
    params: [],
    related: ['admin-capacity', 'ai-construction'], seenIn: ['company'], source: ['ai.ts secureGovInputs'], design: ['10'],
  },
  {
    id: 'tuning', category: 'basics', title: t('조정값 목록', 'Tuning values'),
    rule: t('조정값(TUNE)은 여러 값을 20년 × 시드 1·2로 비교해 데이터로 고른다. 각 값은 그 규칙 항목에 실려 있다.', 'Tuning values (TUNE) are chosen by comparing several values over 20 years × seeds 1·2. Each value is listed under its rule.'),
    params: [p('조정값 수', 'Tuning values', () => Object.keys(TUNE).length - TUNE_EXPERIMENTAL.length)],
    related: ['price-formula', 'tax-laws'], seenIn: [], source: ['data.ts TUNE'], design: ['11'],
  },
];

/** id → 항목 */
export const ENCYCLOPEDIA_BY_ID: Record<string, EncEntry> = Object.fromEntries(ENCYCLOPEDIA.map((e) => [e.id, e]));

/** 규칙·공식의 {n} 을 params[n] 의 값으로 채운다 (format 은 화면이 숫자를 쓰는 법) */
export function fillText(text: string, e: EncEntry, format: (v: number | string, unit: EncUnit) => string): string {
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
