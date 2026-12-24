import type {
  BuildingTypeDef, ClassDef, DepositId, GoodDef, GoodId, HarvestDef, Industry, IndustryDef, LandType, MethodDef, NeedDef, NeedId, PopClass, RegionDef, Skill, SkillDef, TaxLaw, InvestLaw, TechDef,
} from './types';
import { ipow } from './rng/ipow';

// 세계관: 근세에서 산업화로 넘어가는 가상의 대륙. 세 왕국이 땅을 나눠 갖는다. 화폐 단위는 플로린(ƒ).
// 상품·건물·기술은 이 파일에 정의만 추가하면 늘어난다.

/** 노동 인구 비율: pop 인구 중 일하는 사람. 나머지는 부양가족이다 (빅토리아3 기본 25%) */
export const WORKFORCE_RATIO = 0.25;
/** 부양가족은 노동 인구의 이 비율만큼 소비한다 */
export const DEPENDENT_CONSUMPTION = 0.5;
/** pop 1명당 소비 단위 (노동 인구 1명 = 1) */
export const CONSUMPTION_PER_CAPITA = WORKFORCE_RATIO + (1 - WORKFORCE_RATIO) * DEPENDENT_CONSUMPTION;

/** 지도 정의(산림·광맥)의 1칸 = 건물 2레벨 */
const LEVELS_PER_BLOCK = 2;

// ---------------------------------------------------------------- 단위
// 하루 단위. 상품 1개 = 한 사람이 하루에 쓰는 양. 돈은 플로린. 건물 1레벨 = 기본 방식 일꾼 300~500명 (단계가 오를수록 준다).
// 정해 두는 숫자는 둥글게 둔다. 건물 숫자의 규칙은 DESIGN 7.1, 조정값과 상수의 근거는 DESIGN 11 이다.
/** 한 공사에 레벨당 하루 들어갈 수 있는 최대 포인트 (비교 안 함) */
export const MAX_POINTS_PER_LEVEL_DAY = 3.5;
const cells = (n: number) => Math.round(n * LEVELS_PER_BLOCK);
/**
 * 사람 수·상품 양·돈의 고정 문턱. 본 게임에서는 바꾸지 않는다. 마이크로 세계(lab/micro.ts)가 건물 숫자와 같이 줄인다.
 * - popMin: 이보다 작은 pop 은 지우고 소비하지 않는다 (pops.ts prunePops, market.ts), hireRoom: 빈자리가 이 인원 이하면 그날 뽑지 않는다 (labor.ts laborMarket)
 * - hireMin: 건물 하나가 하루에 뽑는 최소 인원 (labor.ts laborMarket, 자리 × HIRE_RATE 가 이보다 작을 때)
 * - shareMin: 소유 건물 1인 몫 추정에서 그 직종을 적어도 이만큼으로 센다 (ownership.ts shareWage)
 * - unsuppliedQty: 대륙 공급·수요가 이 양보다 작으면 아무도 만들지 않는 상품으로 본다 (outlook.ts)
 * - baseCredit: 국채 기본 한도 (money.ts creditLimit), mintBase: 주조 기본액 (finance.ts mintMoney), reserveBase: 회사 기본 준비금 (finance.ts reserveOf)
 */
export const ABS_LIMITS = { popMin: 1e-3, hireRoom: 0.01, hireMin: 3, shareMin: 1, unsuppliedQty: 1, baseCredit: 300_000, mintBase: 1_000, reserveBase: 50_000 };

export const GOOD_IDS: GoodId[] = [
  'grain', 'fiber', 'timber', 'ore', 'fuel',
  'food', 'cloth', 'metal',
  'tools', 'furniture', 'electronics',
  'transport',
  'luxury_furniture', 'luxury_cloth',
  'meat',
  'paper',
  'liquor',
  'sea_transport',
];

export const GOODS: Record<GoodId, GoodDef> = {
  // 곡물 1개는 식량 필요 2를 채운다 (NEEDS fill). 기본가 1 은 사용자 결정 (2026-10-25, DECISIONS 7-27)
  grain: { id: 'grain', name: '곡물', nameEn: 'Grain', basePrice: 1 },
  fiber: { id: 'fiber', name: '섬유', nameEn: 'Fibre', basePrice: 2 },
  timber: { id: 'timber', name: '목재', nameEn: 'Timber', basePrice: 2 },
  ore: { id: 'ore', name: '철광석', nameEn: 'Iron ore', basePrice: 4 },
  fuel: { id: 'fuel', name: '석탄', nameEn: 'Coal', basePrice: 3 },
  food: { id: 'food', name: '식료품', nameEn: 'Groceries', basePrice: 4 },
  cloth: { id: 'cloth', name: '의복', nameEn: 'Clothing', basePrice: 6 },
  metal: { id: 'metal', name: '철', nameEn: 'Iron', basePrice: 8 },
  tools: { id: 'tools', name: '공구', nameEn: 'Tools', basePrice: 10 },
  furniture: { id: 'furniture', name: '가구', nameEn: 'Furniture', basePrice: 8 },
  electronics: { id: 'electronics', name: '정밀 기기', nameEn: 'Precision instruments', basePrice: 20 },
  transport: { id: 'transport', name: '육상 운송', nameEn: 'Land freight', basePrice: 3, perishable: true },
  sea_transport: { id: 'sea_transport', name: '해상 운송', nameEn: 'Sea freight', basePrice: 3, perishable: true },
  luxury_furniture: { id: 'luxury_furniture', name: '고급 가구', nameEn: 'Luxury furniture', basePrice: 40 },
  luxury_cloth: { id: 'luxury_cloth', name: '고급 의복', nameEn: 'Fine clothes', basePrice: 30 },
  meat: { id: 'meat', name: '고기', nameEn: 'Meat', basePrice: 16 },
  paper: { id: 'paper', name: '종이', nameEn: 'Paper', basePrice: 4 },
  // 빅토리아3 술 30 : 곡물 20 비율로 정했다. 그 뒤 곡물을 2에서 1로 내려 지금 비율은 다르다 (DECISIONS 7-23)
  liquor: { id: 'liquor', name: '술', nameEn: 'Liquor', basePrice: 3 },
};

/**
 * 일자리 직종. 소유 직종의 임금은 국영 건물과 행정청에서만 쓴다 (민간 건물에서는 배당을 받는다).
 * baseWage = 건물·방식 숫자 규칙의 기준 임금. ruleBaseWage 와 같아야 한다 (2026-11-01 사용자 결정, DECISIONS 7-31)
 */
export const SKILL_DEFS: Record<Skill, SkillDef> = {
  unskilled: { id: 'unskilled', name: '노동자', nameEn: 'Labourers', baseWage: 3.5 },
  farmer: { id: 'farmer', name: '농부', nameEn: 'Farmers', baseWage: 3.5 },
  skilled: { id: 'skilled', name: '기술자', nameEn: 'Skilled workers', baseWage: 5.5 },
  expert: { id: 'expert', name: '전문가', nameEn: 'Experts', baseWage: 14 },
  gentry: { id: 'gentry', name: '하급 귀족', nameEn: 'Gentry', baseWage: 10.5 },
  capitalist: { id: 'capitalist', name: '자본가', nameEn: 'Capitalists', baseWage: 14 },
  aristocrat: { id: 'aristocrat', name: '상급 귀족', nameEn: 'High nobility', baseWage: 14 },
};

/** 기본 임금의 노동자 대비 배율 (옛 임금표의 비율, 근거 없음) */
const BASE_WAGE_RATIO: Record<Skill, number> = { unskilled: 1, farmer: 1, skilled: 1.5, expert: 4, gentry: 3, capitalist: 4, aristocrat: 4 };
/** 기본 임금의 단위 */
const BASE_WAGE_STEP = 0.5;
/**
 * 모든 상품이 기본가이고 다 팔릴 때 소작농 노동 인구 1명의 하루 소득 (harvest.ts tenantIncomePerWorker 와 같은 식):
 * 수확 가치 × (1 − 지대) − 토지세 3단계의 1인당 몫 (식구 포함: landTax ÷ WORKFORCE_RATIO)
 */
export function tenantIncomeAtBase(): number {
  let v = 0;
  for (const [g, q] of Object.entries(SUBSISTENCE.output) as [GoodId, number][]) v += q * GOODS[g].basePrice;
  return v * (1 - TUNE.rentShare) - (TUNE.landTax * TUNE.taxLevels[2]) / WORKFORCE_RATIO;
}
/** 규칙이 정하는 기본 임금: tenantIncomeAtBase × TUNE.wageOutside × 직종 배율, 0.5 단위 (cli/methods_audit.ts 가 SKILL_DEFS 와 맞는지 본다) */
export function ruleBaseWage(s: Skill): number {
  return Math.round((tenantIncomeAtBase() * TUNE.wageOutside * BASE_WAGE_RATIO[s]) / BASE_WAGE_STEP) * BASE_WAGE_STEP;
}

export const CLASS_DEFS: Record<PopClass, ClassDef> = {
  peasant: { id: 'peasant', name: '소작농', nameEn: 'Tenant farmers', description: '' },
  unskilled: { id: 'unskilled', name: '노동자', nameEn: 'Labourers', description: '' },
  farmer: { id: 'farmer', name: '농부', nameEn: 'Farmers', description: '' },
  skilled: { id: 'skilled', name: '기술자', nameEn: 'Skilled workers', description: '' },
  expert: { id: 'expert', name: '전문가', nameEn: 'Experts', description: '' },
  gentry: { id: 'gentry', name: '하급 귀족', nameEn: 'Gentry', description: '' },
  capitalist: { id: 'capitalist', name: '자본가', nameEn: 'Capitalists', description: '' },
  aristocrat: { id: 'aristocrat', name: '상급 귀족', nameEn: 'High nobility', description: '' },
};

// ---------------------------------------------------------------- 기술 트리

const tech = (id: string, name: string, nameEn: string, tier: number, requires: string[], description: string, descriptionEn: string): TechDef =>
  ({ id, name, nameEn, cost: TECH_COST[tier], requires, description, descriptionEn });
/** 단계별 연구비 (연구 포인트, finance.ts researchPoints). 다른 값은 비교하지 않았다 (DESIGN 11 researchBase) */
export const TECH_COST = [0, 4_500, 9_000, 15_000, 26_250];

export const TECHS: TechDef[] = [
  // 1단계: 선행 없음. 가공 산업과 기반 시설을 연다
  tech('milling', '제분과 염장', 'Milling and curing', 1, [], '', ''),
  tech('spinning', '물레', 'Spinning wheel', 1, [], '', ''),
  tech('bloomery', '괴철로', 'Bloomery', 1, [], '', ''),
  tech('guilds', '수공업 길드', 'Craft guilds', 1, [], '', ''),
  tech('printing', '인쇄술', 'Printing press', 1, [], '', ''),
  tech('wagonway', '마찻길', 'Wagon roads', 1, [], '', ''),
  tech('navigation', '연안 항해술', 'Coastal navigation', 1, [], '', ''),
  tech('shipyards', '조선 공학', 'Shipbuilding', 2, ['navigation','guilds'], '', ''),
  tech('census', '호적 조사', 'Census', 1, [], '', ''),
  tech('poll_register', '과세 명부', 'Tax registers', 2, ['census'], '', ''),
  tech('accounting', '복식 부기', 'Double-entry accounting', 2, ['printing'], '', ''),
  tech('income_reporting', '소득 신고제', 'Income declarations', 3, ['poll_register','accounting'], '', ''),
  tech('joint_stock', '주식회사 제도', 'Joint stock companies', 3, ['accounting'], '', ''),
  tech('savings_banks', '대중 저축은행', 'Savings banks', 4, ['joint_stock','census'], '', ''),
  // 2단계
  tech('ironworking', '철 가공', 'Ironworking', 2, ['bloomery', 'guilds'], '', ''),
  tech('scaffolding', '목재 비계', 'Timber scaffolding', 2, ['guilds'], '', ''),
  tech('coking', '코크스 제련', 'Coke smelting', 2, ['bloomery'], '', ''),
  // 3단계
  tech('iron_tools', '개량 농기구', 'Improved implements', 3, ['ironworking'], '', ''),
  tech('steam_engine', '증기기관', 'Steam engine', 3, ['ironworking', 'coking'], '', ''),
  // 4단계: 증기기관이 있어야 한다
  tech('steam_pump', '증기 양수기', 'Steam pumps', 4, ['steam_engine'], '', ''),
  tech('power_loom', '증기 직기', 'Power loom', 4, ['steam_engine', 'spinning'], '', ''),
  tech('food_machinery', '기계식 식품 가공', 'Food machinery', 4, ['steam_engine', 'milling'], '', ''),
  tech('agri_mech', '농업 기계화', 'Farm machinery', 4, ['steam_engine', 'iron_tools'], '', ''),
  tech('steam_rail', '증기 철도', 'Steam railways', 4, ['steam_engine', 'wagonway'], '', ''),
  tech('steel_frame', '철골 건축', 'Iron frames', 4, ['steam_engine', 'scaffolding'], '', ''),
];

export const TECH_BY_ID: Record<string, TechDef> = Object.fromEntries(TECHS.map((t) => [t.id, t]));

/**
 * 법(세법·투자법 선택지)마다 그 법을 여는 기술 (null = 처음부터 열림). 열린 법도 금융가 자산 비율 조건이 맞아야 바꾸기를 시작하고,
 * 바꾸는 기간(TUNE.lawDays)이 끝날 때 조건이 아직 맞아야 바뀐다 (policy.ts)
 */
export const LAW_TECH: Record<TaxLaw | InvestLaw, string | null> = {
  land: null, poll: 'poll_register', income: 'income_reporting',
  nobles: null, upper: 'accounting', middle: 'joint_stock', lower: 'savings_banks',
};

// ---------------------------------------------------------------- 건물과 생산 방식

const m = (def: MethodDef): MethodDef => def;
/** 행정청 1레벨이 세금을 걷을 수 있는 인구 */
export const TAX_PEOPLE_PER_LEVEL = 500_000;

/** 레벨당 일자리 (노동자, 기술자, 전문가). 10명 단위, 합은 50명 단위로 쓴다 */
const jobs = (unskilled: number, skilled = 0, expert = 0) => ({ unskilled, skilled, expert });
/** 농장·목장의 일자리: 노동자 자리 대신 농부 자리 (임금·자격은 노동자와 같다) */
const farmJobs = (farmer: number, skilled = 0, expert = 0) => ({ farmer, skilled, expert });
/** 소유 건물(저택·금융가) 1레벨의 소유주 자리 */
export const OWNERSHIP_SEATS = 100;
/** 소유한 건물 1레벨마다 소유 건물에 생기는 소유주 자리 (비교 안 함) */
export const OWNER_SEATS_PER_LEVEL = 5;
/** 방식 사다리: 한 단계 오를 때마다 레벨당 이익 배율 (2026-10-22 사용자 결정) */
export const STEP_PROFIT_MULT = 2;
/** 공사 포인트 = 기본 방식 하루 이익(기본가·기본 임금) × 이 계수, 50 단위 (DESIGN 11, 재검증 필요) */
export const BUILD_POINT_FACTOR = 0.15;

/**
 * 산업 유형 (2026-10-22 사용자 요청): 기본 방식의 일꾼 수·숙련 비율·원료/매출 범위. 이익률 20%와 단계 ×2는 모든 유형이 같다.
 * 빅토리아3 기본 방식의 원료 비중을 따랐다 (VIC3_REFERENCE "기본 방식의 원료 비중"). 값은 비교하지 않았다 (DESIGN 7.1·11, 재검증 필요).
 * 운송이 100명인 까닭: 지역 밖으로 못 나가 300명 레벨 하나가 시장을 넘쳤다 (2026-10-25 사용자). 농부만 쓰는 농장·목장은 숙련 0
 */
export const INDUSTRIES: Record<Industry, IndustryDef> = {
  primary: { id: 'primary', name: '1차 산업', nameEn: 'Primary', workers: 500, skillShare: 0.1, inputShare: [0, 0.05] },
  processing: { id: 'processing', name: '가공', nameEn: 'Processing', workers: 300, skillShare: 0.1, inputShare: [0.45, 0.55] },
  heavy: { id: 'heavy', name: '중공업', nameEn: 'Heavy industry', workers: 300, skillShare: 0.3, inputShare: [0.55, 0.65] },
  luxury: { id: 'luxury', name: '숙련', nameEn: 'Skilled crafts', workers: 300, skillShare: 0.4, inputShare: [0.15, 0.25] },
  transport: { id: 'transport', name: '운송', nameEn: 'Transport', workers: 100, skillShare: 0.1, inputShare: [0.45, 0.55] },
};
/** 산업 유형 규칙의 허용 폭: 기본 방식 숙련 비율 ±5%p, 윗단계 원료 비중은 유형 범위 ±10%p (cli/methods_audit.ts) */
export const INDUSTRY_SKILL_TOL = 0.05;
export const INDUSTRY_UPPER_INPUT_TOL = 0.1;
/** 이 방식의 산업 유형 (방식에 따로 적혀 있으면 그것, 아니면 건물의 것). 없으면 null (소작지·소유 건물·정부 건물·건축사무소) */
export function industryOf(typeId: string, methodId?: string): Industry | null {
  const def = BUILDING_BY_ID[typeId];
  if (!def) return null;
  const m = methodId ? def.methods.find((x) => x.id === methodId) : undefined;
  return m?.industry ?? def.industry ?? null;
}

// 레벨당 하루 값. 숫자를 정하는 규칙은 DESIGN 7.1 이고, cli/methods_audit.ts 가 어긋난 곳을 보여 준다 (통과 조건이 아니다, DECISIONS 7-75).
// - 기본 방식은 기본가·기본 임금에서 이익률 20%, 한 단계마다 레벨당 이익 2배. 일꾼·숙련·원료 비중은 INDUSTRIES.
// - 농사와 벌목의 1단계는 맨손이고 (2026-12-24 사용자, DECISIONS 7-77) 그 밖의 기본 방식은 공구를 쓴다. 전문가는 증기 시대·사치품 방식에만.
// - 혼합 방식(사치품 + 일반품)은 기본가 이익을 같은 기술의 일반 방식 ±10%에 둔다 (2026-11-05 사용자, DECISIONS 7-52).
//   산출은 사치품을 먼저 적는다: 사다리(첫 산출 상품)가 일반 방식과 갈린다 (lab/metrics.ts methodTier, cli/methods_audit.ts)
export const BUILDING_TYPES: BuildingTypeDef[] = [
  {
    // 빈 농지에 자동으로 생긴다. 소작농이 일하고, 산출은 소작농과 지주의 현물이 된다 (SUBSISTENCE 참고)
    id: 'subsistence', name: '소작지', nameEn: 'Tenant farms', land: 'arable', buildPoints: 0, auto: true,
    methods: [m({ id: 'subsistence', name: '자급 농사', nameEn: 'Subsistence farming', workers: {}, inputs: {}, outputs: {} })],
  },
  {
    // 소유 건물 (빅토리아3 Manor House / Financial District). 지역마다 자동으로 생기고 크기는 저절로 바뀐다 (DESIGN 9.3).
    // 배당과 소작지 지대를 받아 지분 주인에게 나눈다
    id: 'manor', name: '저택', nameEn: 'Manor houses', land: 'plot', buildPoints: 0, auto: true, ownership: 'aristocrat',
    methods: [m({ id: 'manor', name: '영지 관리', nameEn: 'Estate management', workers: { aristocrat: OWNERSHIP_SEATS, gentry: OWNERSHIP_SEATS }, inputs: {}, outputs: {} })],
  },
  {
    id: 'finance', name: '금융가', nameEn: 'Financial district', land: 'plot', buildPoints: 0, auto: true, ownership: 'capitalist',
    // 투자 펀드: 지분을 산 pop 이 배당을 받는다. 일하는 사람은 전문가다 (보장 임금 + 성과급, owners.ts payFinance)
    methods: [m({ id: 'finance', name: '투자 관리', nameEn: 'Investment management', workers: { expert: OWNERSHIP_SEATS }, inputs: {}, outputs: {} })],
  },
  {
    id: 'farm', name: '곡물 농장', nameEn: 'Grain farm', land: 'arable', buildPoints: 50, industry: 'primary',
    methods: [
      m({ id: 'farm_basic', name: '곡물 재배', nameEn: 'Grain farming', workers: farmJobs(500), inputs: {}, outputs: { grain: 2200 } }),
      m({ id: 'farm_tools', name: '쇠 농기구', nameEn: 'Iron implements', tech: 'iron_tools', workers: farmJobs(300, 50), inputs: { tools: 20 }, outputs: { grain: 2450 } }),
      m({ id: 'farm_mech', name: '농업 기계', nameEn: 'Farm machinery', tech: 'agri_mech', workers: farmJobs(150, 40, 10), inputs: { tools: 10, fuel: 40, electronics: 10 }, outputs: { grain: 3100 } }),
    ],
  },
  {
    id: 'fiber_farm', name: '섬유 농장', nameEn: 'Fibre farm', land: 'arable', buildPoints: 50, industry: 'primary',
    methods: [
      m({ id: 'fiber_basic', name: '섬유 재배', nameEn: 'Fibre farming', workers: farmJobs(500), inputs: {}, outputs: { fiber: 1100 } }),
      m({ id: 'fiber_tools', name: '쇠 농기구', nameEn: 'Iron implements', tech: 'iron_tools', workers: farmJobs(300, 50), inputs: { tools: 20 }, outputs: { fiber: 1200 } }),
      m({ id: 'fiber_mech', name: '농업 기계', nameEn: 'Farm machinery', tech: 'agri_mech', workers: farmJobs(150, 40, 10), inputs: { tools: 10, fuel: 40, electronics: 10 }, outputs: { fiber: 1550 } }),
    ],
  },
  {
    // 곡물을 사료로 먹여 고기를 낸다. 농부만 쓴다 (숙련 0)
    id: 'ranch', name: '목장', nameEn: 'Livestock ranch', land: 'arable', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'ranch_basic', name: '가축 사육', nameEn: 'Livestock raising', workers: farmJobs(300), inputs: { tools: 10, grain: 1800 }, outputs: { meat: 230 } }),
    ],
  },
  {
    // 1단계는 맨손이고 2단계부터 공구를 쓴다 (2026-12-24 사용자, DECISIONS 7-77)
    id: 'lumber', name: '벌목장', nameEn: 'Lumber camp', land: 'forest', buildPoints: 50, industry: 'primary',
    methods: [
      m({ id: 'lumber_manual', name: '수작업 벌목', nameEn: 'Hand felling', workers: jobs(450, 50), inputs: {}, outputs: { timber: 1150 } }),
      m({ id: 'lumber_axe', name: '쇠도끼와 톱', nameEn: 'Iron axes and saws', tech: 'iron_tools', workers: jobs(280, 70), inputs: { tools: 20 }, outputs: { timber: 1250 } }),
    ],
  },
  {
    // 빅토리아3 광산: 곡괭이와 삽(공구) → 발파(폭약, 여기서는 석탄) → 증기 양수기
    id: 'mine', name: '철광산', nameEn: 'Iron mine', land: 'ore', deposit: 'iron', buildPoints: 50, industry: 'primary',
    methods: [
      m({ id: 'iron_shaft', name: '곡괭이와 삽', nameEn: 'Picks and shovels', workers: jobs(450, 50), inputs: { tools: 10 }, outputs: { ore: 610 } }),
      m({ id: 'iron_pick', name: '발파', nameEn: 'Blasting', tech: 'iron_tools', workers: jobs(280, 70), inputs: { tools: 10, fuel: 20 }, outputs: { ore: 630 } }),
      m({ id: 'iron_pump', name: '증기 양수기', nameEn: 'Steam pumps', tech: 'steam_pump', workers: jobs(140, 50, 10), inputs: { tools: 10, fuel: 50, electronics: 10 }, outputs: { ore: 830 } }),
    ],
  },
  {
    id: 'coal_mine', name: '석탄광산', nameEn: 'Coal mine', land: 'ore', deposit: 'coal', buildPoints: 50, industry: 'primary',
    methods: [
      m({ id: 'coal_shaft', name: '곡괭이와 삽', nameEn: 'Picks and shovels', workers: jobs(450, 50), inputs: { tools: 10 }, outputs: { fuel: 810 } }),
      m({ id: 'coal_pick', name: '발파', nameEn: 'Blasting', tech: 'iron_tools', workers: jobs(280, 70), inputs: { tools: 20 }, outputs: { fuel: 840 } }),
      m({ id: 'coal_pump', name: '증기 양수기', nameEn: 'Steam pumps', tech: 'steam_pump', workers: jobs(140, 50, 10), inputs: { tools: 10, electronics: 10 }, outputs: { fuel: 1050 } }),
    ],
  },
  {
    id: 'foodplant', name: '식료품 공장', nameEn: 'Grocery plant', land: 'plot', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'food_manual', name: '수작업 가공', nameEn: 'Manual processing', tech: 'milling', workers: jobs(270, 30), inputs: { tools: 10, grain: 1800 }, outputs: { food: 940 } }),
      m({ id: 'food_machine', name: '기계 가공', nameEn: 'Machine processing', tech: 'food_machinery', workers: jobs(120, 60, 20), inputs: { tools: 10, fuel: 40, grain: 2250 }, outputs: { food: 1250 } }),
    ],
  },
  {
    // 곡물을 빚어 술을 낸다 (VIC3_REFERENCE "술과 기호품"). 단식 증류는 기술 없이 짓는다 (근거 없음, DESIGN 7.1)
    id: 'distillery', name: '양조장', nameEn: 'Distillery', land: 'plot', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'liquor_pot', name: '단식 증류', nameEn: 'Pot stills', workers: jobs(270, 30), inputs: { tools: 10, grain: 1800 }, outputs: { liquor: 1250 } }),
      m({ id: 'liquor_column', name: '연속식 증류', nameEn: 'Column stills', tech: 'food_machinery', workers: jobs(120, 60, 20), inputs: { tools: 10, fuel: 30, grain: 2400 }, outputs: { liquor: 1700 } }),
    ],
  },
  {
    // 의복: 손베틀 → 방적기 → 증기 직기 (가공). 고급 의복: 맞춤 재단 → 증기 재단 (숙련)
    id: 'textile', name: '방직 공장', nameEn: 'Textile mill', land: 'plot', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'textile_hand', name: '손베틀', nameEn: 'Handlooms', tech: 'spinning', workers: jobs(270, 30), inputs: { tools: 10, fiber: 930 }, outputs: { cloth: 640 } }),
      m({ id: 'textile_spin', name: '방적기', nameEn: 'Spinning jennies', tech: 'ironworking', workers: jobs(140, 60), inputs: { tools: 20, fiber: 1000 }, outputs: { cloth: 760 } }),
      m({ id: 'textile_steam', name: '증기 직기', nameEn: 'Power looms', tech: 'power_loom', workers: jobs(80, 50, 20), inputs: { tools: 20, fuel: 30, fiber: 1650 }, outputs: { cloth: 1250 } }),
    ],
  },
  {
    id: 'tailor', name: '고급 의복점', nameEn: 'Tailor shop', land: 'plot', buildPoints: 100, industry: 'luxury',
    methods: [
      m({ id: 'textile_tailor', name: '맞춤 재단', nameEn: 'Bespoke tailoring', tech: 'spinning', industry: 'luxury', workers: jobs(180, 120), inputs: { tools: 20, fiber: 500 }, outputs: { luxury_cloth: 60, cloth: 240 } }),
      m({ id: 'textile_tailor_steam', name: '증기 재단', nameEn: 'Steam tailoring', tech: 'power_loom', industry: 'luxury', workers: jobs(80, 100, 20), inputs: { tools: 20, fuel: 20, fiber: 690 }, outputs: { luxury_cloth: 160, cloth: 160 } }),
    ],
  },
  {
    // 목탄 제련은 목재를, 코크스 제련은 석탄을 땐다
    id: 'smelter', name: '제철소', nameEn: 'Ironworks', land: 'plot', buildPoints: 200, industry: 'heavy',
    methods: [
      m({ id: 'smelt_charcoal', name: '목탄 제련', nameEn: 'Charcoal smelting', tech: 'bloomery', workers: jobs(210, 90), inputs: { tools: 10, ore: 470, timber: 890 }, outputs: { metal: 780 } }),
      m({ id: 'smelt_coke', name: '코크스 제련', nameEn: 'Coke smelting', tech: 'coking', workers: jobs(100, 100), inputs: { tools: 10, ore: 620, fuel: 670 }, outputs: { metal: 1000 } }),
    ],
  },
  {
    // 목공구는 공구를 쓰지 않는다 (공구로 공구를 만들면 공구가 없을 때 시작이 막힌다). 쇠공구는 공구 대신 석탄을 쓴다
    id: 'workshop', name: '공방', nameEn: 'Tool workshop', land: 'plot', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'tools_wood', name: '목공구', nameEn: 'Wooden tools', tech: 'guilds', workers: jobs(270, 30), inputs: { timber: 920 }, outputs: { tools: 370 } }),
      m({ id: 'tools_iron', name: '쇠공구', nameEn: 'Iron tools', tech: 'ironworking', workers: jobs(140, 60), inputs: { fuel: 60, timber: 540, metal: 140 }, outputs: { tools: 470 } }),
    ],
  },
  {
    // 가구: 손가구 → 공구 가구 (가공). 고급 가구: 장인 가구 → 공구 장인 가구 (숙련)
    id: 'furniture', name: '가구 공방', nameEn: 'Furniture workshop', land: 'plot', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'furniture_hand', name: '손가구', nameEn: 'Hand-made furniture', tech: 'guilds', workers: jobs(270, 30), inputs: { tools: 10, timber: 720, fiber: 180 }, outputs: { furniture: 470 } }),
      m({ id: 'furniture_tools', name: '공구 가구', nameEn: 'Furniture with tools', tech: 'ironworking', workers: jobs(140, 60), inputs: { tools: 20, timber: 890, fiber: 210 }, outputs: { furniture: 590 } }),
    ],
  },
  {
    id: 'cabinet', name: '고급 가구 공방', nameEn: 'Cabinetmakers', land: 'plot', buildPoints: 100, industry: 'luxury',
    methods: [
      m({ id: 'furniture_luxury', name: '장인 가구', nameEn: 'Master cabinetmakers', tech: 'guilds', industry: 'luxury', workers: jobs(180, 120), inputs: { tools: 10, timber: 260, fiber: 40, cloth: 30 }, outputs: { luxury_furniture: 40, furniture: 160 } }),
      m({ id: 'furniture_luxury_tools', name: '공구 장인 가구', nameEn: 'Cabinetmakers with tools', tech: 'ironworking', industry: 'luxury', workers: jobs(80, 100, 20), inputs: { tools: 20, timber: 350, fiber: 20, cloth: 30 }, outputs: { luxury_furniture: 80, furniture: 80 } }),
    ],
  },
  {
    // 목재를 눌러 종이를 낸다. 전문 관료제 행정청과 가정용품 필요가 쓴다. 인쇄술이 있어야 짓는다 (2026-11-05 사용자)
    id: 'paper_mill', name: '종이 공장', nameEn: 'Paper mill', land: 'plot', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'pulp_press', name: '펄프 압착', nameEn: 'Pulp pressing', tech: 'printing', workers: jobs(270, 30), inputs: { tools: 10, timber: 930 }, outputs: { paper: 960 } }),
    ],
  },
  {
    id: 'fab', name: '정밀 기기 공장', nameEn: 'Instrument works', land: 'plot', buildPoints: 200, industry: 'heavy',
    methods: [
      m({ id: 'machine_steam', name: '증기 정밀 가공', nameEn: 'Steam engineering', tech: 'steam_engine', workers: jobs(210, 80, 10), inputs: { tools: 20, metal: 430, fuel: 160 }, outputs: { electronics: 340 } }),
    ],
  },
  {
    // 짐마차는 말 먹이(곡물)와 마차(목재)를, 증기 철도는 공구 대신 정밀 기기와 석탄을 쓴다
    id: 'railway', name: '육상 운송소', nameEn: 'Land freight depot', land: 'plot', buildPoints: 50, industry: 'transport',
    methods: [
      m({ id: 'rail_wagon', name: '역참', nameEn: 'Relay station', tech: 'wagonway', workers: jobs(90, 10), inputs: { tools: 10, grain: 310, timber: 150 }, outputs: { transport: 450 } }),
      m({ id: 'rail_steam', name: '증기 철도', nameEn: 'Steam railway', tech: 'steam_rail', workers: jobs(40, 20, 10), inputs: { electronics: 10, fuel: 220 }, outputs: { transport: 600 } }),
    ],
  },
  {
    id: 'harbor', name: '항구', nameEn: 'Port', land: 'plot', buildPoints: 60, industry: 'transport',
    methods: [
      m({id:'harbor_quay',name:'연안 부두',nameEn:'Coastal quay',tech:'navigation',workers:jobs(90,10),inputs:{timber:180,tools:10},outputs:{sea_transport:400}}),
      m({id:'harbor_dock',name:'상업항',nameEn:'Merchant harbor',tech:'shipyards',workers:jobs(55,25,10),inputs:{timber:220,tools:20,metal:15},outputs:{sea_transport:850}}),
    ],
  },
  {
    // 이 지역에서 사서 이웃 지역에 판다 (trade.ts addTraderOrders, 2026-10-23 사용자 승인). 금고(Building.cash)가 그날 살 수 있는 돈이고,
    // 레벨 × 유보액(tradeReserveOf)을 넘는 돈은 건물 매출이 된다. 산출이 없어 이익률 규칙 밖이다. 공사 포인트 50은 근거 없음 (DESIGN 8)
    id: 'trading_post', name: '무역회사', nameEn: 'Trading post', land: 'plot', buildPoints: 50,
    methods: [
      m({ id: 'trade_house', name: '상단', nameEn: 'Merchant house', workers: { gentry: 10, unskilled: 90 }, inputs: {}, outputs: {} }),
      m({ id: 'trade_ledger', name: '장부 상회', nameEn: 'Ledger firm', tech: 'printing', workers: { gentry: 10, skilled: 30, unskilled: 40 }, inputs: {}, outputs: {} }),
      m({ id: 'trade_company', name: '무역 회사', nameEn: 'Trading company', tech: 'steam_rail', workers: { expert: 10, skilled: 20, unskilled: 20 }, inputs: {}, outputs: {} }),
    ],
  },
  {
    // 정부 건물: 왕실만 짓고 국고가 임금을 낸다. 땅을 쓰지 않는다 (행정청도 같다). 이익이 없어 공사 포인트 규칙 밖이다 (비교 안 함)
    id: 'school', name: '학교', nameEn: 'School', buildPoints: 300, stateOnly: true,
    methods: [
      m({ id: 'school_tutor', name: '귀족 가정교사', nameEn: 'Noble tutors', workers: { gentry: 100 }, inputs: {}, outputs: {}, seats: 2_000 }),
      m({ id: 'school_basic', name: '공립 학교', nameEn: 'Public school', tech: 'printing', workers: jobs(500, 500), inputs: {}, outputs: {}, seats: 10_000 }),
    ],
  },
  {
    // 공사 포인트를 낸다. 이익률 규칙 대신 단계별 이익률(construction.ts officeMargin)로 포인트당 값을 정한다 (2026-12-24 사용자, DECISIONS 7-76·7-79)
    id: 'builder', name: '건축사무소', nameEn: 'Construction office', land: 'plot', buildPoints: 50,
    methods: [
      m({ id: 'build_manual', name: '목조 건설', nameEn: 'Timber building', workers: jobs(270, 30), inputs: { tools: 10, timber: 530, fiber: 90 }, outputs: {}, construction: 0.7 }),
      m({ id: 'build_scaffold', name: '목재 비계', nameEn: 'Timber scaffolding', tech: 'scaffolding', workers: jobs(190, 60), inputs: { tools: 30, timber: 280, ore: 70 }, outputs: {}, construction: 1.4 }),
      m({ id: 'build_steel', name: '철골 건축', nameEn: 'Iron frames', tech: 'steel_frame', workers: jobs(80, 50, 20), inputs: { tools: 30, metal: 160 }, outputs: {}, construction: 2.1 }),
    ],
  },
  {
    // 세금은 행정청이 감당하는 인구만큼만 걷힌다. 종이 70은 종이 공장 1레벨을 여러 행정청이 나눠 쓰는 크기다 (비교 안 함)
    id: 'admin', name: '행정청', nameEn: 'Government administration', buildPoints: 150, stateOnly: true,
    methods: [
      m({ id: 'admin_hereditary', name: '세습 관료제', nameEn: 'Hereditary bureaucrats', workers: { gentry: 50 }, inputs: {}, outputs: {}, taxCapacity: TAX_PEOPLE_PER_LEVEL }),
      m({ id: 'admin_professional', name: '전문 관료제', nameEn: 'Professional bureaucrats', tech: 'printing', workers: { skilled: 100 }, inputs: { paper: 70 }, outputs: {}, taxCapacity: TAX_PEOPLE_PER_LEVEL * 3 }),
    ],
  },
];

export const BUILDING_BY_ID: Record<string, BuildingTypeDef> = Object.fromEntries(BUILDING_TYPES.map((b) => [b.id, b]));

export function getMethod(typeId: string, methodId: string): MethodDef {
  const type = BUILDING_BY_ID[typeId];
  if (type) for (const m of type.methods) if (m.id === methodId) return m;
  throw new Error(`unknown method ${typeId}/${methodId}`);
}

/** 방식의 원료와 산출 상품 (GOOD_IDS 순서). 양은 방식에서 읽는다 (마이크로 축소가 양을 바꾼다) */
const methodIo = new WeakMap<MethodDef, { in: GoodId[]; out: GoodId[] }>();
export function methodGoods(m: MethodDef): { in: GoodId[]; out: GoodId[] } {
  let io = methodIo.get(m);
  if (!io) methodIo.set(m, (io = { in: GOOD_IDS.filter((g) => m.inputs[g] !== undefined), out: GOOD_IDS.filter((g) => m.outputs[g] !== undefined) }));
  return io;
}

/** 규모의 경제: 같은 지역 같은 건물 레벨당 +1%, 최대 +20% */
export function scaleBonus(level: number): number {
  return 1 + Math.min(0.2, level * 0.01);
}

/**
 * 조정값 (여러 값을 비교하는 손잡이). 시작 전에 바꾸면 그 판 전체에 적용된다.
 * 고른 까닭, 약점, 재검증 필요·근거 없음 표시는 DESIGN 11 표에 있다. (AI) = AI 판단에만 쓰는 값
 */
export const TUNE = {
  /** 저택 지분을 처음 나눌 때 하급 귀족 1명의 몫 (상급 귀족 = 1) */
  gentryShare: 0.25,
  rentShare: 0.05, // 지대: 소작지 수확 중 먼저 떼어 파는 비율. 대금은 그 지역 저택으로 (3단계, DECISIONS 7-18)
  // 소작농 부가 patronWealth 아래면 지대를 patronShare 만큼 덜 뗀다
  patronWealth: 2,
  patronShare: 0.5,
  wageOutside: 1.2, // 기본 임금 규칙의 배율 (ruleBaseWage). lab 지표의 "임금 ÷ 바닥"도 이 값으로 잰다
  // 이직 (labor.ts switchShare): 소득이 switchPremium 배 넘게 나은 자리로 하루 switchRate, 소득 배율에 비례해 switchMax 까지
  switchRate: 0.005,
  switchPremium: 1.1,
  switchMax: 0.05,
  // 지역·직종 시장 임금 (labor.ts updateMarketWages, 사용자 DECISIONS 7-43): 맞는 임금까지 거리의 하루 wageTargetSpeed 만큼 움직인다.
  // 맞는 임금 = 오려는 사람이 자리 수가 되는 가장 낮은 임금, 위 끝은 바깥 소득 × wageTargetSpan (labor.ts clearingWage)
  wageTargetSpeed: 0.1,
  wageTargetSpan: 2, // 이직이 최대(switchMax)가 되는 소득 배율
  adminScale: 0.3, // 행정청 1레벨이 감당하는 인구 배율 (× TAX_PEOPLE_PER_LEVEL)
  adminStart: 1, // 시작 행정청이 감당하는 인구 ÷ 왕국 인구
  investWage: 0.75, // (AI) 지역 시장 임금이 없을 때 짓기 판단의 임금 바닥 = 기본 임금 × 이 값 (outlook.ts longRunWages)
  localBias: 0.5, // (AI) 저택·금융가·상회가 자기 지역 공사에 두는 가산점 (1 + localBias)
  ownerTilt: 0.5, // (AI) 저택은 땅 건물, 금융가는 그 밖을 좋아한다. 좋아하지 않는 종류에 낼 마음의 배율
  firmBufferWeeks: 2, // 민간 상회가 배당 전에 남기는 운영 자금: 주간 (임금 + 원료) × 주 수
  settleCap: 1, // 1 = 완공 정산에서 저택·금융가는 금고에 있는 돈까지만 낸다 (production.ts giveLevels). 0 = 다 뺀다 (금고가 음수가 될 수 있다)
  // (AI) 민영화 레벨을 사는 조건: 금고 ≥ 레벨 값 × margin, 레벨 값 ÷ 1년 이익 ≤ payback 년
  privatizeMargin: 2,
  privatizePayback: 10,
  cashBufferDays: 10, // pop 이 금고로 보내지 않고 쥐는 돈: 생활비 + 세금의 일수
  peasantKeepWeeks: 8, // 소작농 저축 상한: 생활비 + 세금의 주 수. 넘는 돈은 그 지역 저택 금고로 간다
  // 저축을 부에 넣기 (사용자 DECISIONS 7-38, needs.ts updateWealth): 소작농·노동자·농부의 부를 정하는 소득에
  // max(0, 저축 − 생활비 × buffer 주) ÷ wealthSavWeeks 를 더한다. 0 = 끔
  wealthSavWeeks: 52,
  wealthSavBuffer: 8,
  manorTargetMult: 0, // 0 = 끔. 저택은 귀족 1몫이 민간 전문가 임금 × 이 값에 모자란 만큼만 거둔다 (invest.ts manorNeed, 비교 전)
  manorGentrySeats: 0, // 0 = 끔. 하급 귀족 자리 = 상급 귀족 자리 × 이 값 ÷ 100. manorShares 1 이면 효과 없음 (비교 전)
  manorShares: 1, // 1 = 저택은 귀족만 갖는 지분 회사 (사용자 DECISIONS 7-44, DESIGN 9.3, owners.ts·invest.ts). 0 = 앉은 귀족이 몫을 나눈다
  manorBuyScope: 'world' as 'world' | 'kingdom' | 'region', // (AI) 귀족이 지분을 살 수 있는 저택: 어디든 / 같은 왕국 / 자기 지역
  manorInvestSplit: 1, // (AI) 1 = 저택과 금융가 지분을 수익률 비율로 나눠 산다, 0 = 높은 쪽만
  manorNavRentWeeks: 52, // 저택 지분 값에 더하는 지대 주 수 (owners.ts ownerAssets, 사용자 DECISIONS 7-44). 0 = 끔
  absenteeShare: 0, // 지역 밖 건물 배당 중 그 건물 지역 저택으로 가는 비율 (owners.ts payDividends). 0 = 끔 (DECISIONS 7-44 답 대기)
  nobleChoice: 1, // (AI) 1 = 귀족이 새 돈의 기대 수익률로 지분을 고른다 (owners.ts ownerViews·treasuryTarget), 0 = 지난 배당 ÷ 지분 값
  manorSellCap: 0.5, // (AI) 저택 하나가 하루에 파는 새 지분 상한: 배당·지대 이동평균(하루) × 이 값 (invest.ts manorRanks). 0 = 끔
  lawSteer: 1, // (AI) 1 = 금융가 자산 비율이 투자법 다음 단계에 못 미치면 금융가가 먼저 짓는다 (policy.ts lawSteer)
  // 세금 수준 3단계의 세율. 인두세·소득세는 소작농을 뺀 사람이 낸다
  pollTax: 0.1, // 인두세: 1인당 하루
  incomeTax: 0.3, // 소득세율
  officeTargetDays: 30, // (AI) 공사 대기가 이 일수 안에 들도록 건축사무소를 늘린다
  officeUseFull: 0.9, // (AI) 사무소 포인트를 이 비율 이상 쓰고 있어야 늘린다
  startsPerWeek: 3, // (AI) 회사 하나의 주간 착공 상한
  // 필요 곡선의 계수 (needsAt, DESIGN 5): linear × (부 − 6) + quad × (부 − 6)²
  luxuryLinear: 0.5,
  luxuryQuad: 0.03,
  meatLinear: 0.3,
  meatQuad: 0.01,
  travelLinear: 0.2, // 이동 필요 = 이 값 × (부 − NEED_STANDARD_FROM)
  instrumentShare: 0.5, // 정밀 기기 필요 = 이 값 × 사치품 곡선 (고급 의복·고급 가구는 0.5 씩)
  intoxLinear: 0.1, // 기호품(술) 필요 = 이 값 × min(부, 10) (재검증 필요, DESIGN 11)
  qualRate: 0.25, // 자격이 쌓이는 속도 배율
  // 저택 상급 귀족 자리 (사용자 DECISIONS 7-17, production.ts nobleSeatsOf, pops.ts matchNobles)
  nobleEconPer: 16000, // 자리 1 = 저택의 주간 경제 규모 이만큼 (기본가: 가진 레벨의 산출 + 소작지 수확)
  nobleAdjust: 0.01, // 자리가 목표로 가는 하루 몫
  aristStart: 0.2, // 시작 상급 귀족 배율
  schoolValue: 3, // (AI) 학교 자리 1개의 기본 하루 가치 (aiPolicy.ts seatValue)
  schoolTarget: 2, // (AI) 기술자·전문가 일자리 1개마다 두려는 졸업자 수 (DECISIONS 7-72)
  schoolTaxMax: 4, // (AI) 세금 수준이 이 단계 이하일 때만 새 학교를 짓는다
  taxLaw: 'land' as TaxLaw, // 시작 세법 (토지세·인두세·소득세 중 하나)
  landTax: 0.02, // 토지세: 소작농 1인당 하루 (세금 수준 3단계)
  lawDays: 180, // 세법·투자법을 바꾸는 날 수
  // 법을 바꿀 수 있는 금융가 자산 비율: 금융가 ÷ (저택 + 금융가) (policy.ts ownershipAssets)
  lawPoll: 0.1,
  lawIncome: 0.3,
  investUpper: 0.05, // 투자법: 전문가까지
  investMiddle: 0.1, // 기술자까지
  investLower: 0.15, // 노동자·농부까지
  financeWage: 14, // 금융가 전문가의 보장 임금 (하루). 전문가 기본 임금과 같게 (2026-11-07 사용자, DECISIONS 7-59)
  financeBonus: 0.02, // 성과급: 금융가가 받은 배당의 비율
  financeStaff: 1, // 금융가가 가진 레벨 1당 전문가 자리
  // 원자재로 의복·생활용품을 다 채울 수 있는 부, 원래 상한(max)이 되는 부 (rawMax)
  rawFullWealth: 5,
  rawCapWealth: 10,
  taxLevels: [0.6, 0.8, 1, 1.2, 1.4], // 세금 수준 1~5단계의 세율 배율
  govWageLevels: [0.7, 0.85, 1, 1.15, 1.3], // 국영 임금 수준 1~5단계: 지역 시장 임금의 배율
  // 주간 연구 포인트 = researchBase + researchPerHigher × 노동 인구의 고등 졸업자 비율(%) (finance.ts researchPoints, DECISIONS 7-72)
  researchBase: 100,
  researchPerHigher: 50,
  welfareLevels: [2, 2.5, 3, 3.5, 4], // 복지 수준 1~5단계의 목표 생활수준 (welfare.ts)
  welfareWeeks: 40, // (AI) 국고가 (복지를 뺀 주간 지출 + 복지 예상액) × 이 주 수 이상이면 복지를 켜거나 올리고, 절반 아래로 줄면 내린다
  // 복지 상한 (사용자 DECISIONS 7-47): 하루 지급 ≤ 지난주 세입 ÷ 7 × welfareCap × 복지 단계 ÷ 5 (welfare.ts welfareCapDaily). 0 = 끔
  welfareCap: 2,
  // (AI) 국고가 주간 지출의 low 주치보다 적으면 조이고 high 주치를 넘으면 푼다. 왕실 공사도 high 주치를 넘는 돈으로만 한다
  treasuryLowWeeks: 26,
  treasuryHighWeeks: 52,
  doneWageMax: 4, // (AI) 기술을 다 연 왕국의 국영 임금 상한 단계 (임금 지수 1 이하일 때만)
  startTreasuryWeeks: 26, // 시작 국고 = 시작 정부 건물의 주간 운영비 × 이 주 수
  tradeShrinkWeeks: 52, // (AI) 무역회사 철거까지 적자 주 수
  shrinkWeeks: 26, // (AI) 생산 건물(reserveLevels, 2026-10-25 사용자)과 정부 건물(reviewLevels) 철거까지 적자 주 수
  reserveWeeks: 0.5, // 건물 유보 자산 상한: 레벨당 주간 산출 가치(기본가)의 주 수 (owners.ts settleReserve)
  officeShrinkWeeks: 52, // (AI) 건축사무소의 빈 레벨이나 남는 포인트가 이 주 수 이어지면 헌다
  adminFillRetry: 0.02, // (AI) 원료 없는 방식으로 도는 행정청의 원료 충족률 기억(fillEma)이 매주 1 쪽으로 돌아가는 비율
  officeIdleDays: 10, // 맡은 공사가 없는 날이 이 일수를 넘으면 사무소가 인부를 해산한다
  // 철거 자재 중 회수하는 비율, 나눠 파는 날 수
  salvageShare: 0.5,
  salvageDays: 28,
  swapMult: 3, // (AI) 땅이 꽉 찼을 때 새 후보의 수익률이 자기 건물 마지막 레벨의 이 배수를 넘으면 그 레벨을 헌다
  employedMigrate: 0.25, // 일하는 pop 의 이주 속도 (실업 pop 대비)
  harvestChance: 0.05, // 기상 조건이 한 지역에서 한 계절에 시작할 확률 (DECISIONS 7-6). 0 이어도 land.ts SCRIPTED_HARVESTS 는 걸린다
  harvestIntensity: [2, 6] as [number, number], // 강도 범위. 강도 1당 산출 −5% (HARVEST_STEP)
  tenantSlack: 0, // 0 = 끔. 소작농이 준 비율 × 이 값만큼 1인 수확이 는다 (harvest.ts tenantSlackMult, 사용자 "일단 메모만" DECISIONS 7-37)
  // 곡물이 기본가보다 싸면 남는 돈으로 식량 필요 × min(이 값, 기본가 ÷ 값 − 1) 만큼 더 산다 (market.ts, 사용자 DECISIONS 7-51). 0 = 끔
  grainSurplusCap: 0.5,
  // 소작지 재해 (land.ts quakeAt, DESIGN 4): 해마다 지역마다 확률, 못 쓰는 칸 비율, 기간(년). 0 = 끔 (시제품, 근거 없음)
  quakeChance: 0,
  quakeLoss: 0.25,
  quakeYears: 3,
  // 탐광 (land.ts prospect, DECISIONS 7-9): 처음 아는 광맥 비율, 계절마다 찾을 확률, 한 번에 느는 비율 (잠재량 대비, 10 단위)
  prospectStart: 0.3,
  prospectChance: 0.1,
  prospectFind: 0.1,
  ratioGate: 0.9, // 노동자·농부 충원 상한 = 기술자·전문가 충원율 ÷ 이 값 (labor.ts). 0 = 끔
  minRoi: 0.2, // (AI) 최소 수익률: 연 손익 ÷ 공사비
  minStaffing: 0.5, // (AI) 일손을 이만큼 모을 수 있어야 짓는다
  // (AI) 유보 기준 증설 (사용자 DECISIONS 7-27, aiBuild.ts reserveLevels): 주간 확률 = growMax × (유보 ÷ 상한 − growFrom) ÷ (1 − growFrom). 1 은 근거 없음
  reserveGrowMax: 1,
  reserveGrowFrom: 0.5,
  aiGlutSD: 1.5, // (AI) 산출의 예상 공급 ÷ 수요(methodSD)가 이 값을 넘는 주는 증설하지 않는다. 0 = 검사 없음
  aiAdminValue: 1, // (AI) 행정청 철거 판단 (aiPolicy.ts adminAverage): 0 = 마지막 1레벨, 1 = 평균 손익, 2 = 1 + 보통 세금 수준으로 환산
  aiRebuildWait: 52, // (AI) 한 지역에서 헌 생산 건물 종류를 다시 짓지 않는 주 수 (aiBuild.ts rebuildBlocked). 0 = 끔
  aiStatePremium: 1, // (AI) 왕실이 정부 건물을 채우려고 얹는 지역 웃돈의 상한 (aiPolicy.ts adjustStatePremium, DECISIONS 7-42). 0 = 끔
  aiLatentInput: 3, // (AI) 원료가 없어 막힌 더 나은 방식의 원료를 짓는다 (aiBuild.ts latentWants, DECISIONS 7-53): 0 끔, 1 보통 새 투자처럼, 2 왕실만, 3 민간도
  aiMixedMethods: 0, // 1 = 더 나은 방식을 옆에 1~2레벨 따로 짓는다 (DECISIONS 7-21 답 대기)
  needMul: {} as Partial<Record<NeedId, number>>, // 비교용 필요별 배율
  // 시작 민간 벌목장·섬유 농장 레벨 (지역 인구 10만 명당)
  startLumber: 1.2,
  startFiber: 0.4,
  startWorkshop: 3, // 왕국마다 시작 목공구 공방 레벨. 첫날 공구 공급원이 이것뿐이다 (DECISIONS 7-25)
  warmupDays: 60, // 시작 전 시장 돌리기 일수 (tick.ts warmUp). 0 = 끔
  // 가동률 탐색 (production.ts adjustOutput, DECISIONS 7-60)
  outputWeeks: 8, // 주기 (주)
  outputStep: 0.1, // 한 번에 움직이는 가동률
  outputBand: 0.25, // 공급 ÷ 수요가 1 + 이 값을 넘으면 줄인다
  startPopScale: 1, // 비교용 시작 인구 배율 (world.ts regionStarts, DECISIONS 7-35, 근거 없음)
  startPopLand: 0, // startPopScale ≠ 1 일 때 농지를 세는 인구: 0 = 줄어든 인구, 1 = 원래 인구
  crownGdpReserve: 0, // (AI) 왕실이 남길 국고 = 연간 총생산 × 이 비율. 0 = 지출 treasuryHighWeeks 주치
  treasuryKeepWeeks: 26, // 저택·금융가 금고 목표 = 공사 약정액 + 주간 배당 수입 × 이 주 수 (owners.ts releaseTreasuries). 0 = 끔
  pollTaxIncomeCap: 0.3, // (AI) 인두세가 1인당 소득의 이 비율을 넘는 세법은 고르지 않는다 (aiPolicy.ts chooseTaxLaw). 0 = 끔
  buildCostMult: 1, // 모든 건물의 공사 포인트 배율 (buildPointsOf)
  starveWeeks: 8, // > 0 이면 투입 충족 < 0.5 인 주를 센다 (Building.starvedWeeks, aiBuild.ts planTrials). 크기는 쓰지 않는다
  tradeReserve: 5_000, // 무역회사 1레벨의 유보액 (방식 단계마다 × TRADE_STEP_MULT)
};

/**
 * TUNE 덮어쓰기에 TUNE 에 없는 키가 있으면 멈춘다 (지운 키를 쓰는 옛 비교 명세가 조용히 기본값으로 도는 것을 막는다).
 * where 는 오류에 붙일 출처 (명세 이름, CLI 이름 등)
 */
export function checkTuneKeys(over: Record<string, unknown>, where = 'TUNE 덮어쓰기'): void {
  const bad = Object.keys(over).filter((k) => !Object.prototype.hasOwnProperty.call(TUNE, k));
  if (bad.length) throw new Error(`${where}: TUNE 에 없는 키 ${bad.join(', ')} (지운 키는 git 기록)`);
}

/** 비교 도구(sweep·lab·microcheck·진단 CLI)가 TUNE 을 덮는 한 길: 키를 검사(checkTuneKeys)하고 덮는다 */
export function overrideTune(over: Record<string, unknown>, where = 'TUNE 덮어쓰기'): void {
  checkTuneKeys(over, where);
  Object.assign(TUNE, over);
}

/** 무역소 건물 id */
export const TRADING_POST = 'trading_post';
/** A production line may have several technological tiers and multiple products at a tier. */
export function buildingTier(type: string, method: string): number {
  return Math.max(1,BUILDING_BY_ID[type].methods.findIndex(m=>m.id===method)+1);
}
/** 무역소 방식이 한 단계 오를 때마다 레벨당 유보액 배율 (2026-10-23 사용자 설계) */
export const TRADE_STEP_MULT = 2;
/** 무역소를 지을 때 공사비와 따로 묶는 돈: 레벨당 유보액의 이 비율. 완공되면 금고 시작 돈이 된다 (2026-10-23 사용자 설계) */
export const TRADE_ESCROW_SHARE = 0.5;
/** 무역소 방식 1레벨의 유보액: TUNE.tradeReserve × TRADE_STEP_MULT^(방식 단계) */
export function tradeReserveOf(methodId: string): number {
  const i = BUILDING_BY_ID[TRADING_POST].methods.findIndex((m) => m.id === methodId);
  return TUNE.tradeReserve * ipow(TRADE_STEP_MULT, Math.max(0, i));
}
/** 무역소 1레벨을 지을 때 묶는 돈 (방식과 상관없이 기본 유보액의 TRADE_ESCROW_SHARE) */
export function tradeEscrowPerLevel(): number {
  return TUNE.tradeReserve * TRADE_ESCROW_SHARE;
}

/** 마이크로 세계(lab/micro.ts)의 건물 종류별 배율. 본 게임에서는 비어 있다 */
export const MICRO_BUILD_SCALE: Record<string, number> = {};
/** 건물 1레벨의 공사 포인트: buildPoints × TUNE.buildCostMult, 10 단위 (마이크로 배율은 반올림 없이 곱한다) */
export function buildPointsOf(typeId: string): number {
  const base = BUILDING_BY_ID[typeId].buildPoints;
  if (!base) return 0;
  const pts = Math.max(10, Math.round((base * TUNE.buildCostMult) / 10) * 10);
  const k = MICRO_BUILD_SCALE[typeId];
  return k === undefined ? pts : pts * k;
}

// ---------------------------------------------------------------- 기상 조건

/** 기상 조건을 정하는 단위 기간 (빅토리아3와 같이 3개월) */
export const HARVEST_SEASON_DAYS = 90;
/** 강도 1당 산출 감소 (빅토리아3와 같은 −5%) */
export const HARVEST_STEP = 0.05;
/** 조건 길이는 1~이 값 계절 중 고르게 (DESIGN 11) */
export const HARVEST_MAX_SEASONS = 2;
/** 진원지의 이웃 지역마다 같은 조건이 번질 확률 (DESIGN 11) */
export const HARVEST_SPREAD = 0.5;
/** 기상 조건 종류와 산출이 깎이는 땅. 셋 다 농지(소작지·농장·목장)를 친다 */
export const HARVEST_KINDS: HarvestDef[] = [
  { id: 'drought', name: '가뭄', nameEn: 'Drought', lands: ['arable'] },
  { id: 'flood', name: '홍수', nameEn: 'Flood', lands: ['arable', 'ore'] },
  { id: 'wildfire', name: '산불', nameEn: 'Wildfire', lands: ['arable', 'forest'] },
];

/**
 * 소작 (DESIGN 4): 소작지 1칸에서 일할 수 있는 소작농 노동 인구와 1명당 하루 산출. 기상 조건 배율만 곱한다.
 * 값은 사용자 결정이다: 곡물 DECISIONS 7-24, 목재 0.2와 가구·공구 없음 7-25, 의복·술 0.05 (2026-10-25 "1은 진행").
 * 재검증 필요, 약점: 고를 때 본 20년 × 시드 1·2 에서 인구가 줄고 소작농 생활수준이 하한 근처였다
 */
export const SUBSISTENCE = {
  /** 곡물·섬유 농장 기본 방식 1레벨의 농부 수와 같다. 윗단계 농장이 들어서면 그 칸의 일자리가 준다 */
  workersPerCell: 500,
  output: { grain: 2.34, cloth: 0.05, timber: 0.2, liquor: 0.05 } as Partial<Record<GoodId, number>>,
};
/** 소작농 노동 인구 1명의 하루 산출 (기상 조건 전) = SUBSISTENCE.output, 없는 상품은 0 */
export function tenantYield(g: GoodId): number {
  return SUBSISTENCE.output[g] ?? 0;
}

export const LAND_NAMES: Record<LandType, string> = { arable: '농지', forest: '산림', ore: '광맥', plot: '공장 부지' };
export const LAND_NAMES_EN: Record<LandType, string> = { arable: 'Farmland', forest: 'Forest', ore: 'Ore veins', plot: 'Building plots' };
export const DEPOSIT_NAMES: Record<DepositId, string> = { iron: '철', coal: '석탄' };
export const DEPOSIT_NAMES_EN: Record<DepositId, string> = { iron: 'Iron', coal: 'Coal' };
/** 탐광 알림에 쓰는 광맥 이름 */
export const VEIN_NAMES: Record<DepositId, string> = { iron: '철광맥', coal: '탄맥' };
export const VEIN_NAMES_EN: Record<DepositId, string> = { iron: 'iron veins', coal: 'coal seams' };

export function regionPerk(regionId: number, typeId: string, w?: Pick<import('./types').World,'regions'>): number {
  const perks = w?.regions.find(r=>r.id===regionId)?.perks;
  if (perks) return perks[typeId] ?? 0;
  return ATLAS_REGIONS.find((r) => r.id === regionId)?.perks[typeId] ?? 0;
}

// ---------------------------------------------------------------- 지역

/**
 * 지역 티어 (발전 단계). 시작 인구·계층·경작지·시작 농장은 티어와 시드로 정한다 (world.ts regionStart).
 * 산림·광맥 잠재량(veins)·공장 부지(plot)는 지역 정의 값이다. 광맥은 처음에 잠재량 × TUNE.prospectStart 만 알려져 있다 (land.ts prospect).
 * - pop: 인구 범위 / aristocrat·gentry·skilled·expert: 총인구 대비 계층 비율 (나머지는 소작농. 기술자는 DECISIONS 7-71)
 * - arableSlack: 소작농 노동 인구를 다 앉힐 칸 × 이 배율이 경작지 / farms: 시작 민간 곡물 농장 레벨 (인구 10만 명당)
 */
interface TierDef { pop: [number, number]; aristocrat: number; gentry: number; skilled: number; expert: number; arableSlack: number; farms: number }
export const TIERS: TierDef[] = [
  { pop: [1_000_000, 1_300_000], aristocrat: 0.007, gentry: 0.01, skilled: 0.06, expert: 0.01, arableSlack: 1, farms: 0.6 },
  { pop: [700_000, 1_000_000], aristocrat: 0.015, gentry: 0.015, skilled: 0.03, expert: 0.004, arableSlack: 1.1, farms: 0.4 },
  { pop: [400_000, 700_000], aristocrat: 0.02, gentry: 0.02, skilled: 0.015, expert: 0.001, arableSlack: 1.2, farms: 0.2 },
  { pop: [200_000, 400_000], aristocrat: 0.015, gentry: 0.015, skilled: 0.01, expert: 0, arableSlack: 1.2, farms: 0 },
];
/** 티어별 지역 수 (합 = 지역 수). 각 왕국은 티어 2 이상 지역을 하나 이상 갖는다 */
export const TIER_COUNTS = [1, 2, 3, 1];
/** 티어 수치에 시드로 주는 흔들림 (±) */
export const TIER_JITTER = 0.15;
/** 지역 공장 부지(RegionDef.plot)에 시드로 주는 흔들림 (±). 10칸 단위로 맞춘다 (DECISIONS 7-55, DESIGN 11) */
export const PLOT_JITTER = 0.05;

export const REGIONS: RegionDef[] = [
  {
    id: 1, name: '벨마르 항', nameEn: 'Port Belmar', spaceport: true, neighbors: [2, 3], perks: { foodplant: 0.1, textile: 0.1, workshop: 0.1 },
    description: '',
    forest: cells(30), veins: { iron: 0, coal: 0 }, plot: 1500,
  },
  {
    id: 2, name: '강변 평야', nameEn: 'River Plain', spaceport: false, neighbors: [1, 3, 4], perks: { farm: 0.1, fiber_farm: 0.1 },
    description: '',
    forest: cells(30), veins: { iron: 0, coal: 0 }, plot: 1700,
  },
  {
    id: 3, name: '중앙 고원', nameEn: 'Central Highlands', spaceport: false, neighbors: [1, 2, 5, 6], perks: { farm: 0.05, railway: 0.1 },
    description: '',
    forest: cells(60), veins: { iron: cells(60), coal: cells(30) }, plot: 1100,
  },
  {
    id: 4, name: '남부 습지', nameEn: 'Southern Marshes', spaceport: false, neighbors: [2, 5], perks: { fiber_farm: 0.15 },
    description: '',
    forest: cells(100), veins: { iron: 0, coal: 0 }, plot: 1000,
  },
  {
    id: 5, name: '동부 삼림', nameEn: 'Eastern Forest', spaceport: false, neighbors: [3, 4, 7], perks: { lumber: 0.1, furniture: 0.1 },
    description: '',
    forest: cells(200), veins: { iron: 0, coal: cells(60) }, plot: 900,
  },
  {
    id: 6, name: '북부 광산지대', nameEn: 'Northern Mining District', spaceport: false, neighbors: [3, 7], perks: { mine: 0.1, coal_mine: 0.1, smelter: 0.1 },
    description: '',
    forest: cells(30), veins: { iron: cells(200), coal: cells(150) }, plot: 1300,
  },
  {
    id: 7, name: '회색 협곡', nameEn: 'Grey Gorge', spaceport: false, neighbors: [5, 6], perks: { mine: 0.1 },
    description: '',
    forest: cells(50), veins: { iron: cells(150), coal: cells(100) }, plot: 800,
  },
];

// Keep the original seven-region graph intact for existing saves and scenarios.
const FRONTIER: RegionDef[] = [
  {
    id: 8, name: '백송 산맥', nameEn: 'Whitepine Range', spaceport: false, neighbors: [1, 3, 6],
    perks: { lumber: 0.1, coal_mine: 0.1 }, description: '소나무 숲 아래로 탄맥이 이어지는 북쪽 산지.',
    forest: cells(150), veins: { iron: cells(40), coal: cells(130) }, plot: 850,
  },
  {
    id: 9, name: '황금 들녘', nameEn: 'Golden Fields', spaceport: false, neighbors: [2, 3, 4],
    perks: { farm: 0.1, foodplant: 0.1 }, description: '강변과 고원 사이의 곡창 지대.',
    forest: cells(45), veins: { iron: 0, coal: 0 }, plot: 1200,
  },
  {
    id: 10, name: '붉은 절벽', nameEn: 'Red Cliffs', spaceport: false, neighbors: [5, 7],
    perks: { mine: 0.1, smelter: 0.1 }, description: '철광석이 드러난 동남쪽 구릉.',
    forest: cells(70), veins: { iron: cells(170), coal: cells(40) }, plot: 1100,
  },
];
export const EXPANDED_REGIONS: RegionDef[] = [
  ...REGIONS.map(r => ({...r, neighbors: [...r.neighbors, ...FRONTIER.filter(f => f.neighbors.includes(r.id)).map(f => f.id)]})),
  ...FRONTIER,
];
export const EXPANDED_TIER_COUNTS = [1, 3, 4, 2];
// Resource profiles for additional interior settlements. Atlas supplies their
// actual names and land borders before the simulation starts.
export const ATLAS_REGIONS: RegionDef[] = [...EXPANDED_REGIONS,
  ...[2, 5, 9, 6].map((id, i) => ({
    ...EXPANDED_REGIONS[id - 1], id: 11 + i, name: `내륙 ${i + 1}`, nameEn: `Interior ${i + 1}`, neighbors: [],
  })),
];

// ---------------------------------------------------------------- 필요

/**
 * 필요. 필요량은 소비 단위 1의 하루 금액(기본가)이고, 상품 1개는 기본가만큼 채운다 (fill 을 주면 그만큼).
 * max: 그 상품이 채울 수 있는 최대 비중. appeal > 1 은 가공품(값이 내려가면 원자재 대신 돌아오는 수요)
 * gated: 왕국이 그 상품을 만들 기술을 열어야 주민이 산다 (lockedGoodsFor)
 * 예외 하나: 곡물 1개는 식량 2를 채운다 (기본가 1, DECISIONS 7-27)
 */
const opt = (good: GoodId, extra: { max?: number; appeal?: number; fill?: number; gated?: boolean } = {}) => {
  const { fill, ...rest } = extra;
  return { good, units: 1 / (fill ?? GOODS[good].basePrice), ...rest };
};
export const NEEDS: NeedDef[] = [
  { id: 'nourishment', name: '식량', nameEn: 'Basic food', options: [opt('grain', { fill: 2 }), opt('food', { appeal: 2 })] },
  { id: 'heating', name: '난방', nameEn: 'Heating', options: [opt('timber'), opt('fuel', { appeal: 2 })] },
  { id: 'clothing', name: '의복', nameEn: 'Simple clothing', options: [opt('fiber', { max: 0.5 }), opt('cloth', { appeal: 2 })] },
  { id: 'standard_clothing', name: '표준 의복', nameEn: 'Standard clothing', options: [opt('cloth')] },
  { id: 'crude_items', name: '생활용품', nameEn: 'Crude items', options: [opt('timber', { max: 0.5 }), opt('furniture', { appeal: 2 })] },
  { id: 'household', name: '가정용품', nameEn: 'Household items', options: [opt('furniture'), opt('paper', { max: 0.5, gated: true })] },
  // 사치품은 두 필요로 나눈다 (2026-10-25 사용자). 한 필요에 두면 싼 쪽이 거의 다 가져가 다른 쪽을 AI 가 짓지 않았다
  { id: 'fine_clothing', name: '고급 의복', nameEn: 'Fine clothing', options: [opt('luxury_cloth')] },
  { id: 'fine_furniture', name: '고급 가구', nameEn: 'Fine furniture', options: [opt('luxury_furniture')] },
  { id: 'fine_instruments', name: '정밀 기기', nameEn: 'Precision instruments', options: [opt('electronics', { gated: true })] },
  { id: 'meat', name: '고기', nameEn: 'Meat', options: [opt('meat')] },
  { id: 'intoxicants', name: '기호품', nameEn: 'Intoxicants', options: [opt('liquor')] },
  // 빅토리아3 Free Movement 를 따랐다 (DESIGN 5)
  { id: 'travel', name: '이동', nameEn: 'Free movement', options: [opt('transport', { gated: true })] },
];

/** 상품을 내는 방식이 요구하는 기술 (건물 표에서 읽는다). 기술 없이 낼 수 있는 방식이 있으면 빈 배열 */
export function goodTechs(g: GoodId): string[] {
  const ways = BUILDING_TYPES.flatMap((t) => t.methods.filter((m) => (m.outputs[g] ?? 0) > 0));
  return ways.some((m) => !m.tech) ? [] : [...new Set(ways.map((m) => m.tech!))];
}
/** 기술로 열리는 수요 상품 (NEEDS 의 gated 선택지) */
export const GATED_GOODS: GoodId[] = [...new Set(NEEDS.flatMap((n) => n.options.filter((o) => o.gated).map((o) => o.good)))];
/** 선택지가 다 gated 인 필요: 그 상품이 다 잠기면 필요가 통째로 없다 (needsAt) */
const GATED_NEEDS = NEEDS.filter((n) => n.options.every((o) => o.gated));
/** 잠긴 상품 목록마다, 살 수 있는 상품이 하나도 없는 필요 */
const closedBy = new WeakMap<readonly GoodId[], NeedId[]>();
function closedNeeds(locked: readonly GoodId[]): NeedId[] {
  let ids = closedBy.get(locked);
  if (!ids) closedBy.set(locked, (ids = GATED_NEEDS.filter((n) => n.options.every((o) => locked.includes(o.good))).map((n) => n.id)));
  return ids;
}
/**
 * 왕국이 아는 기술(known)로 만들 수 없는 gated 상품 (2026-11-05 사용자, DECISIONS 7-54). 주민이 사지 않는다:
 * 대체재면 다른 선택지가 몫을 맡고 (needs.ts capsOf 상한 0), 혼자 채우는 필요는 없는 필요로 본다 (needsAt)
 */
export function lockedGoodsFor(known: readonly string[], all = false): GoodId[] {
  // all (WorldConfig.households): 만드는 기술이 열리기 전의 상품은 모두 없는 것으로 본다
  return (all ? GOOD_IDS : GATED_GOODS).filter((g) => { const t = goodTechs(g); return t.length > 0 && !t.some((x) => known.includes(x)); });
}

/**
 * 상한이 있는 선택지(섬유·목재·종이)로 채울 수 있는 필요의 최대 비율: 부 TUNE.rawFullWealth 이하면 100%, TUNE.rawCapWealth 이상이면 max,
 * 그 사이는 고르게 줄어든다 (0.1 단위). 잘살수록 의복·가구를 사야 한다
 */
export function rawMax(max: number | undefined, wealth: number): number {
  if (max == null) return 1;
  const t = Math.min(1, Math.max(0, (TUNE.rawCapWealth - wealth) / Math.max(1e-9, TUNE.rawCapWealth - TUNE.rawFullWealth)));
  return max + (1 - max) * Math.round(t * 10) / 10;
}

/** 표준 의복·가정용품, 고기·사치품 필요가 생기기 시작하는 부 (needsAt, 사전이 읽는다) */
export const NEED_STANDARD_FROM = 3;
export const NEED_LUXURY_FROM = 6;
const NO_LOCK: readonly GoodId[] = [];

/**
 * 부 단계별 필요 묶음 (소비 단위 1의 하루 금액, DESIGN 5). 합계(total)는 부마다 정해져 있고, 식량을 뺀 필요가 비율대로 늘거나 줄어 합계를 맞춘다.
 * locked (왕국이 아직 못 만드는 상품, lockedGoodsFor) 로 다 잠긴 필요는 0 이고, 나머지 필요가 그 몫을 나눠 갖는다
 */
export function needsAt(wealth: number, locked: readonly GoodId[] = NO_LOCK): Record<NeedId, number> {
  const L = wealth, up = Math.max(0, L - NEED_STANDARD_FROM), rich = Math.max(0, L - NEED_LUXURY_FROM), fed = Math.max(0, L - NEED_LUXURY_FROM), over10 = Math.min(Math.max(L - 10, 0), 20);
  const out: Record<NeedId, number> = {
    nourishment: 1.5 + 0.05 * Math.min(L, 10) + 0.05 * over10,
    // 술은 부 10에서 멈춘다. 부자의 술 수요는 나중에 고급 주류로 맡긴다 (2026-10-25 사용자)
    intoxicants: TUNE.intoxLinear * Math.min(L, 10),
    // 난방은 위 단계 상품이 없어 부 10 뒤에도 천천히 는다 (부 30에서 1.5)
    heating: 0.1 * Math.min(L, 10) + 0.025 * over10,
    clothing: 0.15 * Math.min(L, 10),
    standard_clothing: 0.2 * up,
    crude_items: 0.15 * Math.min(L, 10),
    household: 0.2 * up + 0.01 * up * up,
    // 사치품 필요 (linear·quad 곡선)를 고급 의복과 고급 가구가 반씩 나눈다
    fine_clothing: 0.5 * (TUNE.luxuryLinear * rich + TUNE.luxuryQuad * rich * rich),
    fine_furniture: 0.5 * (TUNE.luxuryLinear * rich + TUNE.luxuryQuad * rich * rich),
    fine_instruments: TUNE.instrumentShare * (TUNE.luxuryLinear * rich + TUNE.luxuryQuad * rich * rich),
    travel: TUNE.travelLinear * up,
    meat: TUNE.meatLinear * fed + TUNE.meatQuad * fed * fed,
  };
  if (locked.length) for (const id of closedNeeds(locked)) out[id] = 0;
  // 식량은 그대로 두고 나머지 필요를 비율대로 맞춘다 (2026-10-25 사용자: 합계는 그대로, 구성만 바꾼다)
  const u5 = Math.max(0, L - 5), r10 = Math.max(0, L - 10), f8 = Math.max(0, L - 8);
  const total = 1.5 + 0.1 * Math.min(L, 10) + 0.1 * over10 + 0.3 * Math.min(L, 10) + 0.4 * u5 + 0.01 * u5 * u5 + 0.3 * r10 + 0.02 * r10 * r10 + 0.3 * f8 + 0.01 * f8 * f8;
  let rest = 0;
  for (const k in out) if (k !== 'nourishment') rest += out[k as NeedId];
  const room = Math.max(0, total - out.nourishment);
  if (rest > 0) for (const k in out) if (k !== 'nourishment') out[k as NeedId] *= room / rest;
  for (const k in TUNE.needMul) out[k as NeedId] *= TUNE.needMul[k as NeedId]!;
  return out;
}

export const TICKS_PER_YEAR = 360;
export const TICKS_PER_WEEK = 7;

