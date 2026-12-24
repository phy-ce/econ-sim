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

/** 지역 칸 수의 단위: 지도 정의(산림·광맥)의 1칸 = 건물 2레벨 (기본 방식 1레벨이 일꾼 500명이라 1,000명 시절의 두 배) */
export const LEVELS_PER_BLOCK = 2;

// ---------------------------------------------------------------- 단위
// 하루 단위. 상품 1개 = 한 사람이 하루에 쓰는 양(곡물 1 = 소비 단위 1의 하루 식량). 돈은 플로린.
// 건물 1레벨 = 기본 방식 일꾼 300~500명 (단계가 오를수록 준다). 정해 두는 숫자(이 파일의 값)는 둥글게 둔다.
/** 한 공사에 레벨당 하루 들어갈 수 있는 최대 포인트. 그 전 10 (빅토리아3 한 건물 상한)을 기준 임금 재계산(2026-11-01)의 공사 포인트 배율 약 0.35 로 줄였다 (공사 기간이 그 전과 비슷하게) */
export const MAX_POINTS_PER_LEVEL_DAY = 3.5;
const cells = (n: number) => Math.round(n * LEVELS_PER_BLOCK);
/**
 * 사람 수·상품 양·돈의 고정 문턱 (건물 규모나 경제 크기에 비례하지 않는 값). 본 게임에서는 바꾸지 않는다.
 * 마이크로 세계(src/lab/micro.ts)가 건물 숫자를 축소할 때 같이 줄인다 (사람·양은 축소 배율, 돈은 인구 비율).
 * - popMin: 이보다 작은 pop 은 지우고 소비하지 않는다 (pops.ts prunePops, market.ts), hireRoom: 빈자리가 이 인원 이하면 그날 뽑지 않는다 (labor.ts laborMarket)
 * - hireMin: 건물 하나가 하루에 뽑는 최소 인원 (labor.ts laborMarket, 자리 × HIRE_RATE 가 이보다 작을 때)
 * - shareMin: 소유 건물 1인 몫 추정에서 그 직종을 적어도 이만큼으로 센다 (economy.ts shareWage)
 * - unsuppliedQty: 대륙 공급·수요가 이 양보다 작으면 아무도 만들지 않는 상품으로 본다 (outlook.ts)
 * - baseCredit: 국채 기본 한도 (economy.ts creditLimit), mintBase: 주조 기본액 (finance.ts mintMoney), reserveBase: 회사 기본 준비금 (finance.ts reserveOf)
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
  // 곡물 기본가 1 (2026-10-25 사용자 결정 "1로 하고 농장 생산량을 거기 맞춰볼까", DECISIONS 7-27): 그 전 2. 곡물 시장가가 기본가의 0.35~0.6배에 머물렀다.
  // 농장 산출과 곡물을 쓰는 방식의 곡물 투입은 2배로 맞춰 기본가 기준 이익률·원료 비중을 지켰다. 식량 필요에서 곡물 1개는 그대로 2를 채운다 (NEEDS fill)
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
  // 빅토리아3 술 기본가 30 = 곡물 20의 1.5배 (vic3.paradoxwikis.com/Goods). 곡물 2였을 때 그 1.5배로 정했다 (2026-10-25 곡물 1로 내린 뒤에도 그대로)
  liquor: { id: 'liquor', name: '술', nameEn: 'Liquor', basePrice: 3 },
};

/**
 * 일자리 직종. 소유 직종의 임금은 국영 건물과 행정청에서만 쓴다 (민간 건물에서는 배당을 받는다).
 * 기본 임금 = 건물·방식 숫자 규칙의 기준 임금 (2026-11-01 사용자 결정 "실제 임금을 기반으로 결정했어야지", DECISIONS 7-31).
 * 노동자·농부: 모든 상품이 기본가일 때 소작농 1인 하루 소득(tenantIncomeAtBase) × 바깥 소득 배율(TUNE.wageOutside, 옛 AI 임금 바닥 배율)을 0.5 단위로 (2026-11-01 값 3.5).
 * 다른 직종은 노동자 × BASE_WAGE_RATIO (기술자 1.5, 하급 귀족 3, 전문가·자본가·상급 귀족 4, 그 전 10·15·30·40의 비율) 를 0.5 단위로. cli/methods_audit.ts 가 확인한다.
 * 그 전 값(노동자 10, 기술자 15, 전문가 40, 하급 귀족 30)은 실제 노동자 임금(1~4)의 약 3배였다.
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

/** 기본 임금의 노동자 대비 배율 (2026-11-01 전 기본 임금 10·15·40·30·40·40 의 비율 그대로) */
export const BASE_WAGE_RATIO: Record<Skill, number> = { unskilled: 1, farmer: 1, skilled: 1.5, expert: 4, gentry: 3, capitalist: 4, aristocrat: 4 };
/** 기본 임금의 단위: 0.5 (노동자 3.5 근처에서 1 단위는 반올림 오차가 최대 14%, 0.5 단위는 7%) */
export const BASE_WAGE_STEP = 0.5;
/**
 * 기준 임금의 출발점: 모든 상품이 기본가이고 다 팔릴 때 소작농 노동 인구 1명의 하루 소득 (market.ts tenantIncomePerWorker 와 같은 식).
 * 수확 가치 × (1 − 지대 TUNE.rentShare) − 토지세 3단계를 다 걷을 때의 1인당 몫 (식구 포함: landTax ÷ WORKFORCE_RATIO).
 * 지금 값: (곡물 2.34 × 1 + 의복 0.05 × 6 + 목재 0.2 × 2 + 술 0.05 × 3) × 0.95 − 0.02 ÷ 0.25 = 3.19 × 0.95 − 0.08 = 2.95.
 * 부가 patronWealth 아래라 지대를 절반만 떼면 3.03, 토지세를 안 걷으면 +0.08 (가장 높은 경우 3.11). × 1.2 = 3.54~3.73 으로 0.5 단위면 모두 3.5 다
 */
export function tenantIncomeAtBase(): number {
  let v = 0;
  for (const [g, q] of Object.entries(SUBSISTENCE.output) as [GoodId, number][]) v += q * GOODS[g].basePrice;
  return v * (1 - TUNE.rentShare) - (TUNE.landTax * TUNE.taxLevels[2]) / WORKFORCE_RATIO;
}
/** 규칙이 정하는 기본 임금 (cli/methods_audit.ts 가 SKILL_DEFS.baseWage 와 맞는지 본다) */
export function ruleBaseWage(s: Skill): number {
  return Math.round((tenantIncomeAtBase() * TUNE.wageOutside * BASE_WAGE_RATIO[s]) / BASE_WAGE_STEP) * BASE_WAGE_STEP;
}

export const CLASS_DEFS: Record<PopClass, ClassDef> = {
  peasant: { id: 'peasant', name: '소작농', nameEn: 'Tenant farmers', stratum: 'lower', description: '' },
  unskilled: { id: 'unskilled', name: '노동자', nameEn: 'Labourers', stratum: 'lower', description: '' },
  farmer: { id: 'farmer', name: '농부', nameEn: 'Farmers', stratum: 'lower', description: '' },
  skilled: { id: 'skilled', name: '기술자', nameEn: 'Skilled workers', stratum: 'middle', description: '' },
  expert: { id: 'expert', name: '전문가', nameEn: 'Experts', stratum: 'middle', description: '' },
  gentry: { id: 'gentry', name: '하급 귀족', nameEn: 'Gentry', stratum: 'middle', description: '' },
  capitalist: { id: 'capitalist', name: '자본가', nameEn: 'Capitalists', stratum: 'upper', description: '' },
  aristocrat: { id: 'aristocrat', name: '상급 귀족', nameEn: 'High nobility', stratum: 'upper', description: '' },
};


// ---------------------------------------------------------------- 기술 트리

const tech = (id: string, name: string, nameEn: string, tier: number, requires: string[], description: string, descriptionEn: string): TechDef =>
  ({ id, name, nameEn, cost: TECH_COST[tier], requires, description, descriptionEn });
/**
 * 단계별 연구 포인트 (예전 연구비 12:24:40:70 비율 그대로). 연구 포인트는 왕국 고등 졸업자 비율로 정한다 (finance.ts researchPoints).
 * (옛 문해력 규칙에서 고른 값) 값 배율 ×1·×1.5 × 문해력 1%당 1·2·3 비교 (20년 × 시드 1·2, 2026-10-22-research): ×1.5와 3이 기술 전부를 23~30년(가운데 27년)에 열어 지금 속도(19~33년, 27년)와 같다
 */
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
/** 소유한 건물 1레벨마다 소유 건물에 생기는 소유주 자리 (기본 방식 1레벨이 일꾼 500명이라 1,000명 시절 10의 절반) */
export const OWNER_SEATS_PER_LEVEL = 5;
/** 방식 사다리: 한 단계 오를 때마다 레벨당 이익 배율 (2026-10-22 사용자 결정, cli/methods_audit.ts 와 사전이 읽는다) */
export const STEP_PROFIT_MULT = 2;
/** 공사 포인트 = 기본 방식 하루 이익(기본가·기본 임금) × 이 계수, 50 단위 (cli/methods_audit.ts 가 확인, DESIGN 11 "공사 포인트 계수") */
export const BUILD_POINT_FACTOR = 0.15;

/**
 * 산업 유형 (2026-10-22 사용자 요청 "20%에 맞춘다고 너무 획일화", cli/methods_audit.ts 와 사전이 읽는다).
 * 이익률 20%와 단계 ×2는 모든 유형이 같고, 기본 방식의 일꾼 수·숙련 비율·원료 비중이 유형마다 다르다.
 * 근거: 빅토리아3 기본 방식은 일꾼 수와 1인당 부가가치가 비슷하고 원료비/매출이 농장·벌목 0%, 광산 약 25%, 경공업 50~60%, 중공업 63~77%로 다르다
 * (vic3.paradoxwikis.com/List_of_production_methods, /Goods, docs/VIC3_REFERENCE.md "기본 방식의 원료 비중"). 값은 비교 실행 전이다 (DESIGN 11).
 * - 1차: 일꾼이 많고 원료는 공구뿐 (농부만 쓰는 농장은 숙련 0)
 * - 가공: 원료가 매출의 절반 (목장은 농부만 쓴다)
 * - 중공업: 원료가 매출의 60%, 기술자가 많다
 * - 숙련(사치품): 원료가 적고 기술자가 많다
 * - 운송 (2026-10-25 사용자 "철도는 그냥 숫자를 조절하면 되는거아님?"): 가공처럼 원료가 매출의 절반이고 1레벨이 100명이다.
 *   300명이던 짐마차 1레벨이 운송 3,550을 내서 5년 실행의 대륙 운송 수요(하루 600~1,600)보다 컸다 (운송은 지역 밖으로 못 나가 한 레벨이 시장을 넘친다)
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

// 레벨당 하루 값 (2026-10-22 사용자 결정, cli/methods_audit.ts 로 확인). 1레벨은 땅 1칸이자 공사 단위다.
// - 기본 방식(1단계)은 기본가·기본 임금에서 이익률 20% (±1.5%p). 일꾼·숙련 비율·원료 비중은 산업 유형(INDUSTRIES)을 따른다
//   (일꾼 1차 500, 그 밖 300; 숙련 비율 ±5%p, 농부만 쓰는 농장·목장은 0; 원료/매출 범위 안).
// - 한 단계 오를 때마다 레벨당 이익이 2배 (2단계 = 1단계 × 2, 3단계 × 4, ±10%). 윗단계 원료 비중은 유형 범위 ±10%p 안.
// - 단계가 오를수록 일꾼 합계는 줄고 (1차 500 → 350 → 200, 가공 300 → 200 → 150, 중공업 300 → 200, 숙련 300 → 200),
//   기술자·전문가 비율과 공구·철·석탄·정밀 기기 같은 상위 원료는 는다. 산출(레벨당)도 는다.
// - 전문가는 증기 시대 방식(증기기관이 선행인 기술)과 사치품 방식에만, 레벨당 20명까지 (대륙 전문가 약 1천 명, 거의 다 금융가에 있다).
// - 농사와 벌목의 기본 방식(곡물 재배, 섬유 재배, 수작업 벌목)은 맨손이고 2단계부터 공구를 쓴다 (2026-12-24 사용자, DECISIONS 7-77. 빅토리아3 1단계 밀 농장·벌목장도 투입이 없다).
//   그 밖의 기본 방식은 공구를 10~30 쓴다 (빅토리아3 광산 기본 방식 Picks and Shovels가 공구를 쓴다, VIC3_REFERENCE "생산 방식의 공구"). 지금은 모두 10이다:
//   기준 임금 재계산(2026-11-01)으로 레벨당 매출이 약 0.35배가 되어 광산 공구 30(300)이 1차 원료 상한 5%를 넘었다 (그 전 광산 30).
//   목공구 공방만 0: 공구로 공구를 만들면 시작이 막힌다). 소작지는 공구를 내지 않는다 (2026-10-23 사용자 결정, SUBSISTENCE).
// - 혼합 방식 (2026-11-05 사용자, 산출이 둘인 방식 = 사치품 방식): 일반품과 사치품을 양의 비율대로 함께 내고, 윗단계일수록 사치품 쪽으로 간다.
//   기본가 이익은 같은 기술의 일반 방식과 같게 (±10%), 원료/매출은 일반(가공)과 사치품(숙련) 범위를 값 비중으로 섞은 범위 안.
//   산출은 사치품을 먼저 적는다: 사다리(첫 산출 상품)가 일반 방식과 갈린다 (lab/metrics.ts methodTier, cli/methods_audit.ts)
// - 숫자는 둥글게: 일자리 10 단위(합 50 단위), 1,000 이상인 양은 50 단위, 그 아래는 10 단위.
// 공사 포인트 = 기본 방식 하루 이익 × 0.15 (50 단위). 목조 건설 포인트당 약 4,560이라 기본 방식은 약 1.9년에 회수한다.
// 기준 임금 재계산(2026-11-01, 기본 임금 약 0.35배): cli/rebasewage.ts 로 일꾼은 그대로 두고 원료·산출을 약 0.35배로 다시 셌다 (방식 36개, 공사 포인트 15곳).
// 공사 포인트가 약 0.35배가 되어 건축사무소 포인트(0.7·1.4·2.1)·원료, 레벨당 하루 최대 포인트(3.5), 학교·행정청·사무소 포인트도 0.35배로 맞췄다 (같은 사무소 레벨이 같은 건물 수를 짓게).
// 계수 비교는 TUNE.buildCostMult 0.67·1·1.33(= 0.1·0.15·0.2)으로 했다: 시드 1·2에서 0.15가 가장 높고 1~4에서는 0.2가 높다 (DESIGN 11 "공사 포인트 계수", 값은 그대로).
// 가공·중공업은 원료가 매출의 절반 이상이라 레벨당 매출과 이익이 커서 공사 포인트도 크다 (1차 50, 가공 100, 제철소·정밀 기기 공장 200).
export const BUILDING_TYPES: BuildingTypeDef[] = [
  {
    // 빈 농지에 자동으로 생긴다. 소작농이 일하고, 산출은 소작농과 지주의 현물이 된다 (SUBSISTENCE 참고)
    id: 'subsistence', name: '소작지', nameEn: 'Tenant farms', land: 'arable', buildPoints: 0, auto: true,
    methods: [m({ id: 'subsistence', name: '자급 농사', nameEn: 'Subsistence farming', workers: {}, inputs: {}, outputs: {} })],
  },
  {
    // 소유 건물 (빅토리아3 Manor House / Financial District). 지역마다 자동으로 생긴다.
    // 농지·산림·광산 건물은 저택이, 공장 부지 건물은 금융가가 소유하고, 배당은 거기서 일하는 귀족·자본가의 소득이 된다.
    // 소작지 지대도 저택이 받는다. 크기는 지역의 그 직종 인원과 소유한 건물 레벨에 맞춰 저절로 바뀐다.
    // 저택에는 하급 귀족 자리도 같은 수만큼 있다. 저택 수입은 몫으로 나눈다: 귀족 1명 1몫, 하급 귀족 1명 TUNE.gentryShare 몫
    // (빅토리아3 저택의 귀족 10몫·성직자 1몫과 같은 방식)
    id: 'manor', name: '저택', nameEn: 'Manor houses', land: 'plot', buildPoints: 0, auto: true, ownership: 'aristocrat',
    methods: [m({ id: 'manor', name: '영지 관리', nameEn: 'Estate management', workers: { aristocrat: OWNERSHIP_SEATS, gentry: OWNERSHIP_SEATS }, inputs: {}, outputs: {} })],
  },
  {
    id: 'finance', name: '금융가', nameEn: 'Financial district', land: 'plot', buildPoints: 0, auto: true, ownership: 'capitalist',
    // 금융가 = 투자 펀드: 지분을 산 pop 이 배당을 받는다. 일하는 사람은 전문가 (보장 임금 + 성과급, finance.ts payFinance). 자본가 계층은 없다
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
    // 곡물을 사료로 먹여 고기를 낸다. 곡물이 쌀수록 남는다. 가공 유형이지만 농부만 쓴다 (숙련 0)
    id: 'ranch', name: '목장', nameEn: 'Livestock ranch', land: 'arable', buildPoints: 100, industry: 'processing',
    methods: [
      m({ id: 'ranch_basic', name: '가축 사육', nameEn: 'Livestock raising', workers: farmJobs(300), inputs: { tools: 10, grain: 1800 }, outputs: { meat: 230 } }),
    ],
  },
  {
    // 1단계는 맨손이고 2단계부터 공구를 쓴다 (2026-12-24 사용자, DECISIONS 7-77. 농장도 같다)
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
    // 곡물을 빚어 술을 낸다 (빅토리아3 식품 공업의 증류 방식, 호밀 농장의 곡물 → 술. VIC3_REFERENCE "술과 기호품").
    // 숫자는 식료품 공장과 같은 꼴(가공: 300명, 원료가 매출의 절반)이고 산출만 술 기본가 3에 맞췄다. 단식 증류는 기술 없이 짓는다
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
    // 목탄 제련은 목재를, 코크스 제련은 석탄을 땐다 (철 1당 연료 값 2.3 → 2.1)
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
    // 목재를 눌러 종이를 낸다 (빅토리아3 Paper Mills, Pulp Pressing: 목재 30 → 종이 40). 전문 관료제 행정청과 가정용품 필요가 쓴다. 인쇄술이 있어야 짓는다 (사용자 2026-11-05)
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
    // 짐마차는 말 먹이(곡물)와 마차(목재)를, 증기 철도는 공구 대신 정밀 기기와 석탄을 쓴다.
    // 산업 유형 운송(100명, 2026-10-25): 옛 가공 300명 숫자(짐마차 270/30, 곡물 2,600·목재 1,300 → 운송 3,550)의 약 1/3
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
    // 무역소 (2026-10-23 사용자 승인 설계): 이 지역에서 사서 이웃 지역에 판다 (market.ts addTraderOrders). 투입·산출 상품이 없고, 일꾼은 장사를 굴리는 사람들이다
    // (운송 노동은 운송 조합이 따로 만든다). 금고(Building.cash)가 그날 이 지역에서 살 수 있는 돈이고, 레벨 × 방식의 레벨당 유보액(tradeReserveOf)을 넘는 돈은
    // 건물 매출로 회사에 넘어가 다른 건물처럼 임금·배당에 쓰인다. 이익률 규칙 밖 (산출이 없다, cli/methods_audit.ts 예외).
    // 공사 포인트 50: 이익 규칙(기본 방식 하루 이익 × BUILD_POINT_FACTOR)을 쓸 수 없어, 기본 방식 인건비(하급 귀족 10 × 30 + 노동자 90 × 10 = 1,200)에
    // 이익률 20% 건물의 이익/인건비 비(0.2 ÷ 0.8 = 0.25)를 곱한 300 × 0.15 = 45 를 50 단위로 올렸다. 비교 실행은 하지 않았다 (DESIGN 8 무역소 공사).
    // 기준 임금 재계산(2026-11-01) 뒤 같은 식은 (10 × 10.5 + 90 × 3.5) × 0.25 × 0.15 = 16 이지만 50 단위의 가장 작은 값 50 을 그대로 쓴다 (근거 없음)
    id: 'trading_post', name: '무역회사', nameEn: 'Trading post', land: 'plot', buildPoints: 50,
    methods: [
      m({ id: 'trade_house', name: '상단', nameEn: 'Merchant house', workers: { gentry: 10, unskilled: 90 }, inputs: {}, outputs: {} }),
      m({ id: 'trade_ledger', name: '장부 상회', nameEn: 'Ledger firm', tech: 'printing', workers: { gentry: 10, skilled: 30, unskilled: 40 }, inputs: {}, outputs: {} }),
      m({ id: 'trade_company', name: '무역 회사', nameEn: 'Trading company', tech: 'steam_rail', workers: { expert: 10, skilled: 20, unskilled: 20 }, inputs: {}, outputs: {} }),
    ],
  },
  {
    // 정부 건물: 왕실만 짓고 국고가 임금을 낸다. 땅을 쓰지 않는다 (행정청도 같다). 1인당 하루 인건비(기본 임금): 가정교사 1,050 ÷ 2천 = 0.53, 공립 4,500 ÷ 1만 = 0.45.
    // 공사 포인트 300: 이익이 없어 규칙 밖. 그 전 800 을 기준 임금 재계산(2026-11-01)의 공사 포인트 배율 약 0.35 로 줄여 50 단위로 (행정청 400 → 150, 사무소 200 → 50 도 같다)
    id: 'school', name: '학교', nameEn: 'School', buildPoints: 300, stateOnly: true,
    methods: [
      m({ id: 'school_tutor', name: '귀족 가정교사', nameEn: 'Noble tutors', workers: { gentry: 100 }, inputs: {}, outputs: {}, seats: 2_000 }),
      m({ id: 'school_basic', name: '공립 학교', nameEn: 'Public school', tech: 'printing', workers: jobs(500, 500), inputs: {}, outputs: {}, seats: 10_000 }),
    ],
  },
  {
    // 이익 규칙 밖 (포인트당 비용 = (임금 + 원료) ÷ 포인트): 목조 3,190 → 0.7점 (포인트당 약 4,560), 비계 2,740 → 1.4점 (약 1,960), 철골 3,100 → 2.1점 (약 1,480).
    // 기준 임금 재계산(2026-11-01): 다른 건물의 공사 포인트가 약 0.35배가 되어 포인트(2·4·6)와 원료를 0.35배로 줄였다. 일꾼은 그대로라 포인트당 비용(그 전 4,425·1,925·1,460)과
    // 건물 1레벨을 짓는 데 드는 사무소 레벨·일꾼·목재(목재도 0.35배로 나온다)가 그 전과 거의 같다. 포인트는 둥근 수 규칙(0.5 단위)에서 벗어난다 (0.7·1.4·2.1)
    // 일꾼 300 → 250 → 150명, 숙련 비율 10 → 24 → 47% (2026-12-24 사용자가 고른 E안에 세 단계를 맞춤, DECISIONS 7-79. 그 전 500 → 400 → 300명). 정부 건물 중 이것만 공장 부지를 쓴다 (빅토리아3 건설 부문만 주마다 레벨 상한이 있다)
    id: 'builder', name: '건축사무소', nameEn: 'Construction office', land: 'plot', buildPoints: 50,
    methods: [
      m({ id: 'build_manual', name: '목조 건설', nameEn: 'Timber building', workers: jobs(270, 30), inputs: { tools: 10, timber: 530, fiber: 90 }, outputs: {}, construction: 0.7 }),
      m({ id: 'build_scaffold', name: '목재 비계', nameEn: 'Timber scaffolding', tech: 'scaffolding', workers: jobs(190, 60), inputs: { tools: 30, timber: 280, ore: 70 }, outputs: {}, construction: 1.4 }),
      m({ id: 'build_steel', name: '철골 건축', nameEn: 'Iron frames', tech: 'steel_frame', workers: jobs(80, 50, 20), inputs: { tools: 30, metal: 160 }, outputs: {}, construction: 2.1 }),
    ],
  },
  {
    // 세금은 행정청이 감당하는 인구만큼만 걷힌다 (1레벨 50만 명, 전문 관료제는 3배).
    // 1레벨 임금(기본): 세습 하급 귀족 50 × 10.5 = 525, 전문 기술자 100 × 5.5 = 550 + 종이 70 × 4 = 280 (한도당 비용은 전문이 약 절반).
    // 종이 70: 종이 공장 1레벨(960)을 몇 레벨이 나눠 쓰는 크기. 기준 임금 재계산(2026-11-01)으로 종이 공장 산출이 2,650 → 960 이 되어 그 전 200 도 같은 비율(약 7.5%)로 줄였다
    // (종이 공장 산출에 비해 줄이면 종이 공급이 끊겨 방식이 오간다, 2026-10-21 비교)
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
 * 조정값 (테스트로 여러 값을 비교하는 손잡이). 시작 전에 바꾸면 그 판 전체에 적용된다.
 * - rentShare: 지대 = 소작지 수확 중 먼저 떼어 바로 파는 비율. 대금은 그 지역 저택으로 (3단계, DECISIONS 7-18)
 * - nobleEconPer: 저택 상급 귀족 자리 1 (노동 인구)당 저택이 가진 주간 경제 규모 (기본가: 가진 레벨 산출 가치 + 소작지 수확, nobleSeats 'econ')
 * - patronWealth, patronShare: 소작농 부가 patronWealth 아래면 귀족이 지대의 patronShare 를 돌려준다
 * - growthEq: 신분별로 출생과 사망이 같아지는 생활수준 (이보다 높으면 인구가 는다)
 * - wageOutside: 기본 임금 규칙의 배율 (ruleBaseWage: 기본가일 때 소작 1인 소득 × 이 값). 옛 AI 임금 판단(adjustWages, 2026-11-02 wt-simplify 1-E 에서 지움)의 바닥 배율이었다.
 *   lab 지표의 "임금 ÷ 바닥"도 이 값으로 잰다
 * - adminScale: 행정청 1레벨이 감당하는 인구 배율 (기본 50만 명 × 이 값)
 * - adminStart: 시작 행정청이 감당하는 인구 / 왕국 인구
 * - investWage: AI가 새로 지을지 판단할 때 쓰는 임금의 바닥 = 기본 임금 × 이 값 (0이면 지금 임금만 본다). 지역 시장 임금(Region.wages)이 아직 없을 때만 쓴다 (outlook.ts longRunWages)
 * - localBias: 저택·금융가가 자기 지역 공사에 돈을 낼 마음과, 민간 상회가 그 돈으로 그 지역에 지을 때 수익률에 곱하는 가산점 (1 + localBias)
 * - ownerTilt: 저택은 땅 건물(농지·산림·광맥), 금융가는 그 밖의 건물을 좋아한다 (AI 성향). 좋아하지 않는 종류에 낼 마음의 배율
 * - privatizeMargin, privatizePayback: 민영화 레벨을 사는 조건 (AI): 금고 ≥ 레벨 값 × privatizeMargin, 레벨 값 ÷ 그 레벨의 1년 이익 ≤ privatizePayback 년
 * - firmBufferWeeks: 민간 상회가 배당 전에 남기는 운영 자금 = 주간 (임금 + 원료) × 이 주 수 (임금·원료가 판매 대금보다 먼저 나간다)
 * - settleCap: 1 = 민간 공사 완공 정산에서 약정 몫보다 레벨을 더 받은 저택·금융가는 금고에 있는 돈까지만 낸다 (production.ts giveLevels, 이슈 #10).
 *   0 = 금고를 보지 않고 다 뺀다 (금고가 음수가 될 수 있다, 915ab53 까지의 동작). 2026-11-02 기본 1 (근거: DESIGN 11, 보고서 2026-11-02-fix10)
 * - wageTargetSpeed, wageTargetSpan: 지역·직종 시장 임금(labor.ts updateMarketWages)이 맞는 임금 쪽으로 날마다 거리 × wageTargetSpeed 만큼 움직인다 (가격과 같은 꼴).
 *   맞는 임금 = 오려는 사람이 자리 수가 되는 가장 낮은 임금 (시작 임금 규칙 ~ 바깥 소득 × wageTargetSpan 안, 더 올려도 올 사람이 없으면 거기서 멈춤, labor.ts clearingWage).
 *   오려는 사람 = 재직자 + 자격 있는 실업자 + 다른 자리에서 일하는 자격자 × switchShare(지금 소득, 시장 임금) ÷ switchMax.
 *   (회사 임금표와 AI 임금 판단 wageMarket 0·wageCeil·wageLossCut, 하루 고정 속도 wageTarget 0·wageMarketRate·wageMarketRateUp, 비교용 쏠림 wageTarget 1 은 2026-11-02 wt-simplify 1-E 에서 지웠다)
 * - switchRate, switchPremium, switchMax: 일하는 사람은 소득이 switchPremium 배 넘게 나은 자리로 옮긴다. 하루에 옮기는 비율은
 *   switchPremium 배일 때 switchRate 이고 소득 배율의 차이에 비례해 늘어 switchMax 에서 멈춘다 (labor.ts switchShare)
 * - cashBufferDays: 팝이 금고(저택·금융가)로 보내지 않고 들고 있는 돈 (생활비 + 세금의 며칠분)
 * - peasantKeepWeeks: 소작농이 들고 있는 저축 상한 (생활비 + 세금의 주 수). 넘는 돈은 그 지역 저택 금고로 간다
 * - manorTargetMult: 저택이 거두는 양을 앉은 귀족의 필요로 묶는다 (market.ts manorNeed). 0 이면 끔 (peasantKeepWeeks 를 넘는 몫을 다 거둔다).
 *   0 보다 크면 저택은 앉은 귀족 1몫의 하루 몫(shareWage)이 목표(그 지역 민간 전문가 임금 × manorTargetMult)에 모자란 만큼 × 앉은 몫 합까지만 하루에 거둔다
 * - manorGentrySeats: 저택의 하급 귀족 자리 = 상급 귀족 자리 × manorGentrySeats ÷ 100. 0 이면 끔 (일자리 없는 하급 귀족이 다 앉는다, 저택 레벨이 그만큼 커진다). manorShares 1 이면 효과 없음 (하급 귀족은 저택에 앉지 않는다)
 * - manorShares: 1 = 저택 지분 (귀족만 가지는 지분 회사, 사고·팔고·되사고·사람을 따라간다). 0 = 앉은 귀족 몫 (finance.ts payHolders·updateManorShares·sellManorUnits, market.ts nobleInvest)
 * - manorBuyScope: 귀족이 지분을 사는 저택의 범위 ('world' 어느 저택이든, 'kingdom' 같은 왕국, 'region' 자기 지역). 수익률이 가장 높은 곳을 산다 (AI 판단)
 * - manorInvestSplit: 1 = 귀족이 저택 지분과 금융가 지분을 수익률 비율로 나눠 산다, 0 = 수익률이 높은 쪽에 다 산다 (AI 판단)
 * - absenteeShare: 저택·금융가가 자기 지역 밖 건물에서 받는 배당 중 그 건물 지역 저택으로 가는 비율 (0 = 끔)
 * - nobleChoice: 1 = 귀족이 지분을 고를 때 새 돈의 기대 수익률로 본다 (finance.ts ownerViews: 새 레벨 수익률, 금고·짓는 공사, 저택 지대 × 52 를 자산에, 1레벨 미리 넣기)
 *   그리고 소유 건물 금고 목표는 적어도 좋아하는 종류 1레벨 공사비 (finance.ts treasuryTarget). 0 = 지난 배당 ÷ 지분 값 (AI 판단)
 * - manorNavRentWeeks: > 0 이면 저택 지분 값의 자산에 주간 지대 × 이 값을 더한다 (finance.ts ownerAssets, AI 판단 ownerViews 도 같은 주 수). 0 = 끔
 * - manorNavBuilds: 1 = 저택 지분 값의 자산에 짓고 있는 공사에 이미 낸 돈을 더한다. 0 = 끔
 * - manorSellCap: > 0 이면 저택 하나가 하루에 파는 새 지분 = 받은 배당·지대 이동평균(하루) × 이 값까지 (market.ts manorRanks, AI 판단). 0 = 끔
 * - lawSteer: 1 = AI 왕국의 금융가 자산 비율이 투자법 다음 단계 기준에 못 미치면 민간 공사 돈줄을 금융가 먼저로 (policy.ts lawSteer, AI 판단). 0 = 끔
 * - landTax, pollTax, incomeTax: 세금 수준 3단계(보통)의 토지세(소작농 1인당 하루), 인두세(소작농을 뺀 1인당 하루), 소득세율(소작농을 뺀 소득).
 *   세 세율을 같은 배율로 비교했다 (빅토리아3 보통 단계 기준 ×1·×1.5·×2·×2.5, 20년 × 시드 1~4). ×2는 ×1보다 건물 레벨이
 *   10년차 약 50%, 20년차 약 13% 많고 실업이 낮다 (×1은 세금 단계를 1~5 모두 쓰지만 건물이 가장 적다). ×2.5는 노동자 생활수준이 가장 낮다
 * - taxLevels: 세금 수준 1~5단계가 세법의 모든 세율에 곱하는 배율
 * - officeTargetDays: 건축사무소를 늘려 공사 대기를 이 일수 안으로 맞춘다
 * - officeUseFull: 사무소 포인트 중 이 비율 이상을 공사에 실제로 쓰고 있어야 사무소를 늘린다
 * - startsPerWeek: AI 회사 하나가 한 주에 새로 넣는 공사 수 상한
 * - luxuryLinear, luxuryQuad: 사치품 필요 = linear × (부 − 6) + quad × (부 − 6)², 고급 의복·고급 가구가 반씩
 * - meatLinear, meatQuad: 고기 필요 = linear × (부 − 6) + quad × (부 − 6)²
 * - travelLinear: 이동 필요 = travelLinear × (부 − NEED_STANDARD_FROM). 왕국이 운송을 만들 기술을 열어야 생긴다 (needsAt, lockedGoodsFor)
 * - instrumentShare: 정밀 기기 필요 = instrumentShare × 사치품 곡선 (고급 의복·고급 가구는 0.5 씩). 왕국이 정밀 기기를 만들 기술을 열어야 생긴다
 * - intoxLinear: 기호품(술) 필요 = intoxLinear × min(부, 10). 식량에서 떼지 않고 따로 더한다 (묶음 합은 needsAt 의 total)
 * - shrinkWeeks: AI 철거까지 적자 주 수. 정부 건물은 마지막 레벨의 장기 손익이 이 주 수 동안 계속 마이너스면 철거를 시작하고(reviewLevels, 무역소는 tradeShrinkWeeks),
 *   유보 기준 생산 건물은 유보 자산 0·주간 적자가 이 주 수 이어지면 1레벨 헌다(reserveLevels). 둘 다 26이던 reserveShrinkWeeks 를 2026-11-02 wt-simplify 1-F 에서 합쳤다
 * - reserveWeeks: 건물 유보 자산 상한 = 레벨 × 지금 방식의 레벨당 주간 산출 가치(기본가) × 이 주 수. 이익의 35%를 여기까지 쌓고, 적자는 여기서 먼저 뺀다 (finance.ts settleReserve).
 *   레벨당 고정 50,000(농지 0.5주, 공장 0.2~0.3주치)과 0.25·0.5·1·2·4주 비교 (10년 거름, 20년 × 시드 1·2·3): 0.5주가 산출 비례 중 20년차 연 총생산(2,580 / 1주 2,423 / 고정 2,745)·
 *   건물 레벨(2,636 / 2,370 / 2,491)·노동자 생활수준(3.75 / 3.63 / 3.92)이 가장 낫고 철거(15~20년차 210 / 231 / 201)가 가장 적다. 4주는 10년차 총생산이 크게 준다(888 / 1,140)
 * - officeShrinkWeeks: 건축사무소에 빈 레벨이나 남는 포인트가 이 주 수 동안 이어지면 AI가 그만큼 헌다 (빈 레벨은 그동안 한 번도 사람이 차지 않은 것만)
 * - adminFillRetry: (AI) 원료 없는 방식으로 도는 행정청이 원료 충족률 기억(fillEma)을 매주 1 쪽으로 되돌리는 비율
 * - officeIdleDays: 맡은 공사가 없는 날이 이 일수를 넘으면 사무소가 인부를 해산한다 (그동안은 임금을 주며 붙잡아 둔다)
 *   두 값은 20년 × 시드 1·2로 비교했다 (하나씩 바꿈, DECISIONS.md 7-4의 표). 철거 26주는 10~20년차 하루 사용 포인트가 69로 52주(98)보다 크게 적고,
 *   78주는 3~10년차 정부 건물 부지 몫이 26.5%(52주 24%)이고 한 지역 40% 이상 표본이 76(52주 51)이다.
 *   유예 3·7·10·14·21·28일 중 10일이 레벨을 지키면서(10~20년차 평균 858, 시드 1~4) 40% 이상 표본이 거의 없고(2) 헐린 사무소 레벨이 가장 적다
 * - salvageShare, salvageDays: 철거한 레벨 자재 중 회수하는 비율, 회수 자재를 나눠 파는 날 수
 * - swapMult: 땅이 꽉 찼을 때 새 후보 수익률이 자기 건물 마지막 레벨 수익률의 이 배수를 넘으면 그 레벨을 헌다
 * - employedMigrate: 일하는 pop 의 이주 속도 (실업 pop 대비 비율)
 * - qualRate: 자격이 쌓이는 속도 배율
 * - schoolValue: AI 왕실이 보는 학교 자리 1개의 기본 하루 가치 (공립 학교 인건비는 자리당 0.45).
 *   실제 가치는 × (1 + 왕국 숙련 일자리 부족)이고, 필요한 자리(schoolWanted)까지만 센다 (ai.ts seatValue)
 * - schoolTarget: AI 왕실이 기술자·전문가 일자리 1개마다 두려는 졸업자 수. 모자랄 만큼 학교를 짓는다
 * - schoolTaxMax: AI 왕실은 세금 수준이 이 단계 이하일 때만 새 학교를 짓는다 (운영비를 낼 세금 칸을 남긴다)
 * - govWageLevels: 국영 임금 수준 1~5단계의 배율. 국영 임금 = 그 지역 시장 임금 × 이 배율 (AI 왕실은 × (1 + 국영 웃돈))
 * - researchBase, researchPerHigher: 주간 연구 포인트 = researchBase + researchPerHigher × 왕국 노동 인구의 고등 졸업자 비율(%). 돈은 들지 않는다 (finance.ts researchPoints)
 * - welfareLevels: 복지 수준 1~5단계의 목표 생활수준. 복지법이 덮는 pop 중 생활수준이 이보다 낮은 pop 의 소득을 목표 소득까지 채운다 (welfare.ts)
 * - welfareWeeks: (AI) 복지를 올리거나 켜는 조건: 국고 ≥ (복지를 뺀 주간 국정 지출 + 그 복지의 주간 예상액, 복지 상한을 넘지 않는다) × 이 주 수. 이 주 수의 절반 아래로 줄면서 국고가 줄면 내린다
 * - doneWageMax: 기술을 다 연 AI 왕국이 풂 조건에서 국영 임금을 올리는 상한 단계 (임금 지수 1 이하일 때만)
 * - treasuryLowWeeks, treasuryHighWeeks: AI 왕실은 국고가 주간 국정 지출의 low 주치보다 적으면 조이고 high 주치를 넘으면 푼다.
 *   왕실 공사(사무소 증설 포함)도 high 주치를 넘는 돈으로만 한다. high 39·52·78·104 비교 (세율 ×2, 20년 × 시드 1~4): 52는 78보다
 *   건물 레벨이 약 20~30% 많고 소작농 비율이 낮다. 39는 10년차 실업 13%, 20년 인구가 가장 적다. 104는 건물이 가장 적다
 * - startTreasuryWeeks: 왕실 시작 국고 = 시작 정부 건물을 다 돌리는 주간 운영비(시작 임금, 기본가) × 이 주 수
 * - taxLaw: 시작 세법 ('land' 토지세 / 'poll' 인두세 / 'income' 소득세, 하나만)
 * - lawDays: 세법·투자법을 바꾸는 데 걸리는 날 수
 * - lawPoll, lawIncome: 인두세·소득세로 바꿀 수 있는 금융가 자산 비율 (금융가 ÷ (저택 + 금융가), economy.ts ownershipAssets)
 * - investUpper, investMiddle, investLower: 투자법을 전문가까지·기술자까지·노동자·농부까지 넓힐 수 있는 금융가 자산 비율
 * - financeWage, financeBonus, financeStaff: 금융가 전문가의 보장 임금(하루), 성과급(금융가가 받은 배당의 비율, 인원대로), 가진 레벨 1당 전문가 자리
 * - startLumber, startFiber: 시작 민간 벌목장·섬유 농장 레벨 (지역 인구 10만 명당). 소작지가 목재·섬유를 조금만 내서 건축사무소가 첫날부터 쓸 목재가 있어야 한다
 * - startPopScale, startPopLand: 비교용 시작 인구 배율 (world.ts regionStarts). 지역 시작 인구(계층마다)에 startPopScale 을 곱한다. 시작 생산 건물·회사 시작 돈은 원래 인구로 센다 (부지는 인구와 상관없다).
 *   startPopLand 0 = 소작지(경작지)도 줄어든 소작 노동 인구로 센다, 1 = 원래 인구로 센다 (같은 땅에 사람만 적다). 행정청은 줄어든 인구로 센다 (지금 규칙)
 * - startWorkshop: 왕국마다 시작 민간 목공구 공방 레벨 (건축사무소가 있는 지역). 소작지가 공구를 내지 않아(7-25) 첫날 공구 공급원이 이것뿐이다
 * - rawFullWealth, rawCapWealth: 원자재로 의복·생활용품을 다 채울 수 있는 부 상한, 원래 상한(max)이 되는 부 (rawMax)
 * - harvestChance: 기상 조건이 한 지역에서 한 계절(90일)에 새로 시작할 확률 (0이면 무작위 기상 조건이 없다. 실험이 넣은 economy.ts SCRIPTED_HARVESTS 는 그래도 걸린다)
 * - harvestIntensity: 강도 범위 [최소, 최대]. 강도 1당 산출 −5% (HARVEST_STEP)
 *   확률 0.03·0.05·0.1 × 강도 [2,6]·[4,8] 비교 (20년 × 시드 1·2): 0.03이 장기 생활수준 손실이 가장 작았고, 둥근 값 0.05를 쓴다.
 *   강도 [4,8]은 지역 최저 식량이 기아선 0.4 근처까지 간다. 숫자는 DECISIONS 7-6
 * - quakeChance, quakeLoss, quakeYears: 소작지 재해 (시제품, 기본 끔). 해마다 지역마다 quakeChance 확률로 지진·홍수가 나서 그 지역 소작지 칸의 quakeLoss(반올림)가
 *   quakeYears 년 동안 소작농을 받지 못한다 (economy.ts quakeAt, production.ts updateSubsistence). 넘친 소작농은 지금 규칙대로 실업이 되어 일자리·이주를 찾는다
 * - prospectStart: 시작할 때 알려진 광맥 = 잠재량(REGIONS veins) × 이 비율 (10 단위로 반올림)
 * - prospectChance: 탐광. 계절(90일)마다 지역·자원마다 남은 잠재량이 있으면 이 확률로 광맥을 찾는다
 * - prospectFind: 한 번 찾을 때 늘어나는 광맥 = 잠재량 × 이 비율 (10 단위로 반올림, 최소 10, 남은 잠재량까지)
 * - tradeReserve: 무역소 1레벨의 유보액 R (방식 단계마다 × TRADE_STEP_MULT). 금고 상한 = 레벨 × 유보액, 공사에 묶는 돈 = 레벨 × R × TRADE_ESCROW_SHARE
 */
export const TUNE = {
  /** 저택의 하급 귀족 1명 몫 (귀족 1명 = 1). 0.1·0.25·0.5 비교 (10년, 20년 × 시드 1·2, 두 번): 0.1은 하급 귀족 생활수준이 가장 낮고, 0.25와 0.5는 총생산·레벨 순서가 실행마다 바뀐다. 상급 귀족 생활수준을 덜 깎는 0.25 */
  gentryShare: 0.25,
  rentShare: 0.05,
  patronWealth: 2,
  patronShare: 0.5,
  growthEq: { lower: 1, middle: 5, upper: 5 },
  wageOutside: 1.2,
  switchRate: 0.005,
  switchPremium: 1.1,
  switchMax: 0.05,
  // 지역 시장 임금 (2026-11-01 사용자 승인 "지역 임금 규칙 검증", docs/overhaul/LABOR_MARKET.md 1단계 (가), 2026-11-02 기본): 지역·직종마다 시장 임금 하나를 모든 임금 건물이 준다
  // (AI 회사는 웃돈 ai.ts adjustPremium·crownPioneerPremium 을 얹을 수 있다). 시장 임금은 맞는 임금 쪽으로 움직인다 (2026-11-02 사용자 "수요-공급 차에 따라서 숫자가(하한/상한 수렴값은 존재함) 변하게",
  // DECISIONS 7-43 확인 2026-11-02, labor.ts updateMarketWages). 스위치 wageMarket·wageTarget 과 옛 갈래의 키(wageMarketRate·wageMarketRateUp)는 2026-11-02 wt-simplify 1-E 에서 지웠다.
  // 목표 임금까지 거리 중 하루에 움직이는 비율 (가격 PRICE_SPEED 0.03 과 같은 꼴). 후보 0.03 / 0.05 / 0.1 (보고서 2026-11-02-wagespeed), 0.2 (2026-11-02-wagespan). 근거: DESIGN 11
  wageTargetSpeed: 0.1,
  // 맞는 임금의 위 끝 = 바깥 소득(outsideWage, switchPremium 포함) × 이 값. 2 는 옮기는 비율이 최대(switchMax)가 되는 소득 배율
  // (1 + switchMax ÷ switchRate × (switchPremium − 1) = 2, labor.ts switchShare)에서 왔다. 후보 1.5 / 2 / 3, 보고서 2026-11-02-wagespan. 근거: DESIGN 11
  wageTargetSpan: 2,
  adminScale: 0.3,
  adminStart: 1,
  investWage: 0.75,
  localBias: 0.5,
  ownerTilt: 0.5,
  firmBufferWeeks: 2,
  settleCap: 1,
  privatizeMargin: 2,
  privatizePayback: 10,
  cashBufferDays: 10,
  peasantKeepWeeks: 8,
  // 저축을 부에 넣기 (2026-11-01 마이크로 시제품 microA D2, 세계 규칙, 사용자 결정 대기 DECISIONS 7-37): wealthSavWeeks > 0 이면 하층(소작농·노동자·농부)의 부 단계를 정하는 소득(market.ts updateWealth)에
  // max(0, 저축 − 생활비 × wealthSavBuffer 주) ÷ wealthSavWeeks 주를 더한다 (모든 pop 에 넣던 비교 갈래 wealthSavLower 0 은 2026-11-02 wt-simplify 1-C 에서 지웠다).
  // wealthSavWeeks 0 = 끔. 2026-11-02 사용자 "all 의 나머지를 넣어서" 로 기본 52 (버퍼 8, 하층만 = D2, DECISIONS 7-38, 근거: DESIGN 11)
  wealthSavWeeks: 52,
  wealthSavBuffer: 8,
  manorTargetMult: 0, // 비교 전 (0 = 끔, 후보 2·3)
  manorGentrySeats: 0, // 비교 전 (0 = 끔, 후보 100·50·25)
  // 저택 지분 (2026-11-02 사용자 결정, docs/overhaul/MANOR_SHARES.md 1단계, DECISIONS 7-44): 1 = 저택은 금융가처럼 지분 회사다. 지분(Pop.fund, 같은 건물 id 공간)은 상급·하급 귀족만 가지고,
  // 저택 수입(배당·지대)은 지분 수대로 나눈다 (어디서 일하든). 귀족은 남는 현금으로 수익률(받은 배당 이동평균 ÷ 지분 값, 디버프 반영)이 가장 높은 저택(어느 지역·왕국이든)이나 자기 지역 금융가 지분을 사고,
  // 현금이 생활비 cashBufferDays 일치 아래면 저택 지분을 지분 값에 저택에 판다. 귀족이 아니게 된 pop 의 저택 지분은 저택이 매주 되산다. 하급 귀족은 저택에 앉지 않고,
  // 노동자·농부·소작 자리에 가지 못한다 (일자리가 없으면 실업으로 배당에 산다). 0 = 앉은 귀족 몫 (옛 동작).
  // 2026-11-02 기본 1 (아래 고침 셋과 함께, 20년 × 시드 1·2 × salt 0..3, wt-manor 97c1bc5: 대륙 세전 총생산 10·15·20년차 603/816/1,095, 대조(끔) 615/868/1,200, 고침 없이 켬 520/571/671. 근거 DESIGN 11)
  manorShares: 1,
  // 귀족이 지분을 살 수 있는 저택 (AI 판단, 2026-11-02 사용자 "수익률 계산. 단 디버프가 적용된 최종 가격으로 AI 가 판단함"): 'world' 어느 지역·왕국이든, 'kingdom' 같은 왕국, 'region' 자기 지역만
  manorBuyScope: 'world' as 'world' | 'kingdom' | 'region',
  // 귀족이 저택과 금융가를 함께 살 수 있을 때 (AI 판단, manorShares 1 일 때만 돈다): 1 = 수익률 비율로 나눠 산다, 0 = 수익률이 높은 한 곳에 다 산다.
  // 2026-11-02 기본 1 (20년 × 시드 1·2 × salt 0..3, wt-manor 743c8c6: 5·10·15·20년차 세전 총생산 평균 512/520/571/671 대 0 의 498/497/536/622, salt 띠는 겹침. 근거 DESIGN 11)
  manorInvestSplit: 1,
  // 부재 지주 몫 (2026-11-02 사용자 결정 "다른 지역 배당 디버프", DECISIONS 7-44): 저택·금융가가 자기 지역 밖 건물에서 받는 배당의 이 비율은 그 건물 지역의 저택으로 간다 (finance.ts payDividends). 0 = 끔
  // 저택 지분 값에 지대를 넣는다 (2026-11-05 사용자 결정, MANOR_SHARES.md 2단계, DECISIONS 7-44): 자산 += 주간 지대 × manorNavRentWeeks. 0 = 끔.
  // 26·52·104 와 짓는 공사 넣기를 비교해 52 (근거 DESIGN 11, 보고서 2026-11-05-manornav). manorNavBuilds 1 = 짓고 있는 공사에 낸 돈도 자산이다 (finance.ts ownerAssets, 기본 끔: 시드 2개 비교에서 뚜렷이 나아지지 않아 규칙을 늘리지 않는다)
  manorNavRentWeeks: 52,
  manorNavBuilds: 0,
  absenteeShare: 0, // 끔: manorShares 켬(97c1bc5) 뒤 10%·20% 다시 비교 안 함, DECISIONS 7-44 결정 대기 4
  // 저택 지분 고침 (AI 판단, wt-manor 2026-11-02, 진단 .tmp/manor-diag/RESULT.md: 지분을 켜면 금융가가 차가운 시작에 갇혀 투자법이 넓어지지 않는다). 0 = 끔 (4509ec3 전 동작, samecheck 같음).
  // manorSellCap 0 / 0.5 / 1 비교에서 0.5 (20년 8회 모두 왕국 2 투자법이 5년차 기술자·10년차 노동자, 20년차 대륙 세전 총생산 최솟값이 가장 높음. 근거 DESIGN 11)
  nobleChoice: 1,
  manorSellCap: 0.5,
  lawSteer: 1,
  pollTax: 0.1, // 인두세: 소작농을 뺀 1인당 하루 (세금 수준 3단계 기준). 후보 비교는 DESIGN 11 `pollTax` 행
  incomeTax: 0.3,
  officeTargetDays: 30,
  officeUseFull: 0.9,
  startsPerWeek: 3,
  luxuryLinear: 0.5,
  luxuryQuad: 0.03,
  meatLinear: 0.3,
  meatQuad: 0.01,
  travelLinear: 0.2, // 이동 필요 = 이 값 × (부 − NEED_STANDARD_FROM). 합계 안에서 나눈다 (DESIGN 11)
  instrumentShare: 0.5, // 정밀 기기 필요 = 이 값 × 사치품 곡선. 합계 안에서 나눈다 (DESIGN 11)
  intoxLinear: 0.1, // 기호품(술) 필요 = 이 값 × min(부, 10). 식량에서 떼지 않고 따로 더한다 (DESIGN 11 "기호품", 재검증 필요 (조건 바뀜: 소작 산출 ×0.9, aiBuildNow 1, 2026-10-23), 재검증 필요 (조건 바뀜: 2026-11-05 이동·정밀 기기가 묶음 몫을 나눠 갖는다, 5장))
  qualRate: 0.25,
  // 저택 상급 귀족 자리 규칙 (DECISIONS 7-17. production.ts nobleSeatsOf, pops.ts matchNobles). 'econ' 이 지금 규칙(nobleEconPer, nobleAdjust), 나머지 값과 키는 비교용. aristStart 는 시작 귀족 배율
  nobleSeats: 'econ' as 'fit' | 'owned' | 'income' | 'land' | 'pop' | 'econ',
  nobleEconPer: 16000,
  nobleSeatsPerLevel: 10,
  nobleSeatsPerCell: 2,
  nobleIncome: 100,
  nobleSeatsLand: 2,
  noblePerMille: 2,
  nobleAdjust: 0.01,
  aristStart: 0.2,
  schoolValue: 3,
  schoolTarget: 2, // DECISIONS 7-72
  schoolTaxMax: 4,
  taxLaw: 'land' as TaxLaw,
  landTax: 0.02, // 토지세: 소작농 1인당 하루 (세금 수준 3단계)
  lawDays: 180,
  lawPoll: 0.1,
  lawIncome: 0.3,
  investUpper: 0.05,
  investMiddle: 0.1,
  investLower: 0.15,
  financeWage: 14, // 전문가 기본 임금과 같게 (2026-11-07 사용자, DESIGN 11장)
  financeBonus: 0.02, // 2·5·10% 비교 (2026-11-07 사용자, DESIGN 11장)
  financeStaff: 1, // 가진 레벨 1당 전문가. 1레벨이 일꾼 1,000명에서 약 500명으로 줄어 2의 절반
  rawFullWealth: 5,
  rawCapWealth: 10,
  taxLevels: [0.6, 0.8, 1, 1.2, 1.4],
  govWageLevels: [0.7, 0.85, 1, 1.15, 1.3],
  researchBase: 100,
  researchPerHigher: 50, // DECISIONS 7-72
  welfareLevels: [2, 2.5, 3, 3.5, 4],
  welfareWeeks: 40, // 26·39·52·78 (시드 1·2), 30·40·50 (시드 1~3) 비교: 40이 11~20년차 총생산·노동자 생활수준이 가장 높다. 30은 10년차 총생산이 1/3 줄고, 50은 40과 비슷하다
  // 복지 예산 상한 (이슈 #9, DECISIONS 7-47, 2026-11-05 사용자 결정 2). 하루 복지 지급 ≤ 지난주 세입 ÷ 7 × welfareCap × 복지 단계 ÷ 5
  // (welfareCap 2 이면 단계마다 세입의 40%, 단계 5 = 세입의 200%). 모자라면 같은 비율로 줄인다 (welfare.ts welfareCapDaily). 0 = 끔. 후보 비교는 DESIGN 11 `welfareCap` 행
  welfareCap: 2,
  // 복지 차례 채우기 (DECISIONS 7-47, 비교용 스위치 · 기본 0 = 끔 = 같은 비율). 1 이면 돈(상한·국고)이 필요보다 적은 날 생활수준이 낮은 pop 부터 다 채운다 (welfare.ts rationWelfare)
  welfareFill: 0,
  treasuryLowWeeks: 26,
  treasuryHighWeeks: 52, // 1년치
  // 기술을 다 연 AI 왕국의 국영 임금 상한 단계. 3(끔)·4·5 비교 (20년 × 시드 1·2): 4가 20년차 총생산 2190→2761, 지역 격차 1.87→1.34, 기술자 생활수준 5.45→5.88. 5는 격차가 다시 커진다.
  // 연구가 돈이 들지 않게 된 뒤 다시 3·4 비교 (40년 × 시드 1·2): 25~40년 총생산이 4에서 약 13% 높다 (DESIGN 11)
  doneWageMax: 4,
  startTreasuryWeeks: 26,
  tradeShrinkWeeks: 52, // 무역소만: 26·52·104 비교에서 고른 값 (10년 × 시드 1·2·5, 이슈 #7, DESIGN 11장)
  shrinkWeeks: 26, // 유보 기준 철거도 이 값 (2026-10-25 사용자 "26주로 늘려서", 그 전 4주. 그때 reserveShrinkWeeks)
  reserveWeeks: 0.5,
  officeShrinkWeeks: 52, // 26주는 공사가 크게 줄고(10~20년차 하루 사용 포인트 69), 78주는 부지 몫과 40% 이상 지역이 늘어난다
  adminFillRetry: 0.02,
  officeIdleDays: 10, // 사무소 새 규칙에서 3·7·10·14·21·28일 비교 (DECISIONS.md 7-4). 10일이 레벨을 지키며 한 지역 40% 이상이 거의 없고 철거가 가장 적다
  salvageShare: 0.5,
  salvageDays: 28,
  swapMult: 3,
  employedMigrate: 0.25,
  harvestChance: 0.05, // 계절마다 지역마다 5% (측정에서 가장 나았던 0.03에 가장 가까운 둥근 값, DECISIONS 7-6)
  harvestIntensity: [2, 6] as [number, number], // 빅토리아3 가뭄과 같은 범위 (−10~−30%)
  // 소작지 재해 (2026-11-01 사용자 "소작지가 지진 같은 것에 의해 변동이 있게 해서 노동자로 보내볼까", 시제품, DESIGN 4): 0 = 끔.
  // 후보 확률 0.02 / 0.05, 손실 10% / 25%, 기간 1 / 3년 (docs/overhaul/QUAKE_SPECS.json). 비교 전, 근거 없음
  // 소작지 여유 (2026-11-01 마이크로 시제품 microB S3, 세계 규칙, 사용자 결정 대기 DECISIONS 7-37): > 0 이면 소작지 1인 수확 × (1 + tenantSlack × clamp(1 − 채움 ÷ 기준 채움, 0, 1)).
  // 기준 채움 = 켜진 뒤 첫 수확 날 그 지역 채움 (Region.tenantFill0). 시작 상태에서 1배라 중립이고, 모두 떠나면 1 + tenantSlack 배 (market.ts tenantSlackMult).
  // 0 = 끔. 후보 0.5 (마이크로 시제품의 α). 2026-11-02 사용자 "소작지 수확 체감은 일단 메모만" 으로 끈 채 둔다 (DECISIONS 7-38, DESIGN 11)
  tenantSlack: 0,
  // 곡물 S/D 1.3 세계 규칙 후보 (이슈 #11, 2026-11-02 wt-grainrule, docs/overhaul/GRAIN_RULES.md, DECISIONS 7-51 결정 2026-11-02). ①~④ 는 0 = 끔 (실험 스위치로 남김, ⑦ 만 기본 켬).
  // ① wageFloorWeeks > 0: 노동자·농부 임금 아래 끝(시장 임금의 바닥, startWage·outsideWage)에 쓰는 소작 1인 소득을 그 주 수의 지수 이동평균으로 잰다 (Region.tenantAvg).
  //    사람이 옮기는 판단(누가 오려는가)은 지금 소작 소득 그대로다 (labor.ts moveRegionWages). 후보 52 / 104
  wageFloorWeeks: 0,
  // ② tenantSellRef > 0: 소작농이 식구가 쓰고 남은 수확을 min(1, (값 ÷ 기본가) ÷ tenantSellRef) 만큼만 판다. 나머지는 팔지 않고 사라진다(먹거나 묵혀 썩힌다, 소득 아님). 지대 몫은 다 판다 (market.ts harvest). 후보 1 / 0.8
  tenantSellRef: 0,
  // ③ grainEatElast > 0: 곡물값이 기본가 아래면 곡물 1개가 채우는 식량이 (값 ÷ 기본가)^grainEatElast 배로 준다 (싸면 더 먹는다. 값의 탄력성 −e 의 수요). 기본가 이상이면 그대로.
  //    가계 구매·현물 쓰기·소작 판매·생활비 모두 같은 배율 (market.ts grainEatMult). 후보 0.5 / 1
  grainEatElast: 0,
  // ④ tenantKindSigma 1: 소작 1인 소득(임금 바닥의 기준)에서 직접 먹은 현물도 팔린 비율(sellThrough)로 할인해 잰다 (market.ts tenantIncomePerWorker). 0 = 지금 (현물은 제값)
  tenantKindSigma: 0,
  // ⑦ 싼 곡물과 인구 (2026-11-02 사용자 "싸면 더 사먹고 인구도 그만큼 더 늘게 하면안됨?", DECISIONS 7-51, 세계 규칙, 기본 켬): 곡물이 기본가보다 싸면 가계가 묶음을 다 사고
  //    남는 돈으로 곡물을 식량 필요(곡물로 채울 양) × min(grainSurplusCap, 기본가 ÷ 값 − 1) 만큼 더 사 먹는다 (필요량은 그대로, 필요 주문이 다 찬 뒤 남는 곡물만, market.ts collectOrders·clearMarkets).
  //    더 먹은 비율(Pop.foodSurplus) × surplusGrowth 가 해마다 인구 증가율에 더해진다 (pops.ts growthWith). 0 = 끔.
  //    고른 값: cap 0.25 / 0.5 / 1 × surplusGrowth 0.05, surplusGrowth 0.025 / 0.05 × cap 0.5 를 20년 × 시드 1·2 × salt 0..3 (main 3222e73) 로 비교. 근거: DESIGN 11
  grainSurplusCap: 0.5,
  surplusGrowth: 0.05,
  quakeChance: 0,
  quakeLoss: 0.25,
  quakeYears: 3,
  prospectStart: 0.3,
  prospectChance: 0.1, // 0.05·0.1·0.2 비교 (20년 × 시드 1~4, DECISIONS 7-8): 0.1과 0.2는 결과가 거의 같고 0.2는 10년차에 광맥이 거의 다 찾아진다
  prospectFind: 0.1,
  ratioGate: 0.9, // 지금 규칙 (30년 × 시드 1~4 비교, DESIGN 11): 노동자·농부 충원 상한 = 기술자·전문가 충원율 ÷ 이 값 (labor.ts ratioGate). 0 이면 끈다
  minRoi: 0.2,
  minStaffing: 0.5,
  // 유보 기준 AI (2026-10-25 사용자 요청 "유보액을 기준으로 건물을 늘리고 줄였으면 좋겠는데. + 신규투자", DECISIONS 7-27, DESIGN 10·11): 생산 건물은 유보 자산으로 늘리고(증설 확률, 아래) 줄이며
  // (바닥난 채 적자가 shrinkWeeks 주면 1레벨 철거), 새 투자는 값이 기본가 1.25배 이상 4주(가)이거나 굶는 건물의 투입재(나)인 상품을 내는 건물이 없는 곳에 1레벨 (ai.ts reserveLevels·planTrials).
  // 옛 전망 AI 의 생산 건물 짓기·철거(aiReserveRule 0, 발전 투자 devShare·devLoss, 증설 가동률 문턱 expandUtilMin)는 2026-11-02 wt-simplify 1-D 에서 지웠다.
  // 유보 기준 AI 증설 확률 (2026-10-25 사용자 "확률분포로"): 주마다 확률 = reserveGrowMax × (유보 ÷ 상한 − reserveGrowFrom) ÷ (1 − reserveGrowFrom), 0~reserveGrowMax (0 이면 늘리지 않는다).
  // 처음 값 0.25 (가득 차면 주에 25%, 근거 없음). 2026-11-02 사용자 "all 의 나머지를 넣어서" 로 1 (가득 차면 매주, 근거: DESIGN 11). 찬 주가 4주 이어질 때 늘리던 그 전 규칙(reserveGrowMax 0)은 wt-simplify 1-D 에서 지웠다
  reserveGrowMax: 1,
  reserveGrowFrom: 0.5,
  // 유보 기준 증설의 과잉 검사 (오버홀 03 5-1, 0b′, AI 판단): > 0 이면 증설 전에 그 지역 그 방식 산출의 예상 공급 ÷ 수요(economy.ts methodSD, 산출이 여럿이면 기본가 값 가중 평균. 상품마다 projectedSD:
  // 공급 이동평균 + 모든 회사의 공사 중 레벨 산출, ÷ 수요 이동평균)가 이 값을 넘는 주는 증설하지 않는다. 0 = 검사 없음 (그 전과 같음).
  // 후보 1.25 / 1.5 / 1.75 와 0 을 비교 중 (docs/overhaul/0BP_5-1_SPECS.json), 근거 없음
  aiGlutSD: 1.5,
  // 행정청 철거 판단 (이슈 #4, 2026-11-02 wt-admin4, AI 판단): 1 = AI 왕실은 행정청 1레벨을 마지막 한 칸(징수율 곡선 끝 기울기 × 걷을 세금)이 아니라
  // 평균(행정청 전체가 걷는 세금 ÷ 징세 한도 × 1레벨 한도 − 1레벨 비용)으로 보고 헐며, 왕국의 마지막 행정청 레벨은 남긴다 (ai.ts adminAverage·reviewLevels).
  // 2 = 1 + 걷을 세금을 보통 세금 수준(3단계)으로 환산. 짓기 판단은 그대로 (마지막 한 칸). 0 = 끔 (그 전과 같음).
  // 2026-11-02 기본 1 (0·1·2 비교, 20년 × 시드 1·2 × salt 0..3, 근거: DESIGN 11, 보고서 2026-11-02-admin4)
  aiAdminValue: 1,
  // 다시 짓기 기다림 (이슈 #7, AI 판단, ai.ts rebuildBlocked): > 0 이면 AI 는 어느 AI 회사가 한 지역에서 한 생산 건물 종류(정부 건물·무역소 제외)의 철거를 명령한 뒤
  // 이 주 수 동안 그 지역에 그 종류를 짓지도 늘리지도 않는다 (Region.demoAt). 0 = 끔. 2026-11-02 기본 52 (wt-churn7, 후보 26·52·104, 근거: DESIGN 11)
  aiRebuildWait: 52,
  // 넘침 퇴출 (2026-11-02 이슈 #11 F3, AI 판단, ai.ts trimExit): > 0 이면 매주 지역·상품마다 예상 공급 ÷ 수요(projectedSD, 산출이 하나인 방식은 증설 검사와 같은 값)가 이 값 이상이고,
  // 그 상품을 내는 AI 생산 건물 중 레벨당 손익이 가장 나쁜 것을 1레벨 헐어도 (그 레벨 산출을 공급에서, 그 일꾼 식구가 사던 양을 수요에서 뺀) 예상 공급 ÷ 수요가
  // 증설 문턱 aiGlutSD 이상이면 1레벨 헌다. 헌 뒤 TRIM_WAIT_WEEKS 주는 그 지역 그 상품을 다시 헐지 않는다. 0 = 끔 (그 전과 같음).
  // 끈 채로 둔다: 20년 × 시드 1·2 × salt 0..3 에서 aiGlutSD 1.2 와 함께 켜면 곡물 S/D 는 0.02~0.17 내려갔지만 0.9~1.25 안에 다 남지 않았고 20년차 세전 총생산이 절반이었다 (근거: DESIGN 11)
  aiTrimSD: 0,
  // 넘침 퇴출을 시작하는 주 (0일부터): 시작 세계의 소작 판매가 1년차 S/D 를 부풀린다 (진단 .tmp/wt/grain11/.tmp/grain11/RESULT.md 1장). 근거: DESIGN 11
  aiTrimFrom: 52,
  // 넘침 퇴출이 듣지 않는 곳 쉬기 (주): > 0 이면 철거 뒤 기다림이 끝난 주에 예상 공급 ÷ 수요가 헐 때보다 내려가지 않았으면 그 지역 그 상품을 이 주 수만큼 더 쉰다. 0 = 끔.
  // 후보 0 / 52: 52 는 마이크로 시드 1 에서 농장이 0 까지 헐리는 것을 막았지만 본 게임 20년에서 곡물 S/D 가 더 높아 0 (근거: DESIGN 11)
  aiTrimPause: 0,
  // 왕실 국영 건물의 지역 웃돈 (2026-11-02 wt-admin, AI 판단): > 0 이면 AI 왕실이 매주 지역마다 그 지역 정부 건물(행정청·건축사무소·학교)의 직종 충원율이
  // ADMIN_STAFFED 아래면 웃돈을 바로 바깥 소득 × STATE_HIRE_PULL 에 맞추고, 차 있으면 바깥 소득과 같은 국영 임금까지 PREMIUM_STEP 씩 내린다 (웃돈 0 ~ 이 값, 이 값 = 웃돈 상한).
  // 바깥 소득 = 그 지역 시장 임금과 다음 중 큰 쪽: 노동자·농부는 소작 1인 소득, 하급 귀족은 그 지역 저택의 하급 귀족 1인 몫 (manorShares 1 이면 0) (ai.ts adjustStatePremium, Company.statePremium,
  // 그 지역 국영 임금 = 시장 임금 × 단계 배율 × (1 + 웃돈), finance.ts applyStateWages). 0 = 끔. 2026-11-02 기본 1 (후보 1·2·3 비교, 총생산이 가장 높은 1, 근거: DESIGN 11, 보고서 2026-11-02-admin)
  aiStatePremium: 1,
  // 잠재 수요 새 투자 (2026-11-05 사용자 방향, AI 판단, ai.ts latentWants): 기술로 열린 방식이 원료가 없어서만 막혔고 더 나으면, 왕국에 없는 그 원료를 새 투자 대상으로 본다.
  // 0 = 끔, 1 = 민간·왕실이 보통 새 투자처럼, 2 = 왕실만 (국고로 짓고 웃돈으로 사람을 데려온다, crownPioneerPremium), 3 = 민간도 짓고 왕실은 2 처럼.
  // 2026-11-05 기본 3 (0·2·3 비교 20년 × 시드 1·2 × salt 0..3, 1 은 salt 0 만, 근거: DESIGN 11, 보고서 2026-11-05-ironchain). 이 조건에서 1~10년 누계는 +6.3% (8개 중 7개), 16~20년 누계는 −1.7% (4개), 20년차 총생산은 1,901 대 2,003 이었다
  aiLatentInput: 3,
  aiMixedMethods: 0, // 1 = 건물 전체를 바꿀 수 없을 때 같은 지역에 더 나은 방식 1~2레벨을 따로 짓는다 (세계 규칙이 바뀌어 사용자 결정 필요, DECISIONS 7-21)
  needMul: {} as Partial<Record<NeedId, number>>,
  startLumber: 1.2, // 1레벨이 일꾼 500명이 되어 1,000명 시절 0.6·0.2의 두 배
  startFiber: 0.4,
  startWorkshop: 3, // 1·2·3 비교 (DESIGN 11)
  warmupDays: 60, // 시작 전 시장 돌리기 일수 (tick.ts warmUp, DESIGN 11장). 0 = 끔
  outputWeeks: 8, // 생산량 탐색 주기 (주, production.ts adjustOutput, DESIGN 11장)
  outputStep: 0.1, // 한 번에 움직이는 가동률
  outputBand: 0.25, // 공급 ÷ 수요가 1 + 이 값을 넘으면 줄인다
  // 시작 인구 배율 (2026-11-01 사용자 "노동자 공급을 받아 주면서 임금을 유지할 만큼의 산업 성장이 일어나지 않는 것 같은데. 초기 인구를 좀 줄여볼까?", 비교용).
  // 1 = 지금 세계 (비트 동일). 후보 0.75 / 0.5 × startPopLand 0 / 1 (docs/overhaul/POP_SPECS.json). 비교 중, 근거 없음
  startPopScale: 1,
  startPopLand: 0,
  // AI 수정 비교 (2026-10-22, 기본값 = 지금 동작). crownGdpReserve: 왕실이 남길 국고 = 연간 총생산 × 이 비율 (0 = 지출 treasuryHighWeeks 주치)
  crownGdpReserve: 0,
  // 넘는 금고 돌려주기 (2026-10-25, finance.ts releaseTreasuries): 저택·금융가 금고 목표 = 공사 약정액 + 주간 배당 수입 × 이 주 수. 넘으면 매주 넘는 돈의 25%를 주인에게. 0 = 끔
  treasuryKeepWeeks: 26,
  // AI 세법 (2026-10-25, ai.ts chooseTaxLaw): 인두세(1인당 하루)가 소작농을 뺀 1인당 하루 소득의 이 비율을 넘는 세법은 고르지 않는다 (지금 그 세법이면 세입을 0으로 본다). 0 = 끔
  pollTaxIncomeCap: 0.3,
  // 공사 포인트 배율 (회수 기간 손잡이, 2026-10-22). 모든 건물의 공사 포인트 = buildPoints × 이 값 (10 단위로 둥글게). 비용과 공사 일수가 같이 준다. 1·0.75·0.5 비교 (40년 × 시드 1~4): 0.75·0.5는 네 시드 중 둘이 무너져 1
  buildCostMult: 1,
  // 0 보다 크면 투입 충족 < 0.5 인 주를 Building.starvedWeeks 로 센다 (ai.ts planTrials 가 RESERVE_STREAK 로 읽는다, 0 = 끔). 값의 크기는 더 쓰지 않는다 (DESIGN 11장)
  starveWeeks: 8,
  // 무역소 1레벨의 유보액 R (기본 방식, 장부 상회 2R, 무역 회사 4R). 금고가 이것을 넘으면 넘는 돈을 주인에게 보낸다.
  // 5,000: b1550a5 에서 상인(자본 1억)의 하루 교역 매입액을 20년 × 시드 1로 재어 1·5·10·20년차 평균 49,901 / 97,885 / 170,275 / 211,009 (네 해 평균 약 132,000)이었고,
  // 시작 무역소 3곳(왕국마다 1레벨)의 금고 합(3R)이 그 약 1/10 이 되게 둥글게 골랐다 (사용자 지시 규칙). 5,000·2만·5만 비교(20년 × 시드 1·2)는 DESIGN 11 `tradeReserve` 행
  tradeReserve: 5_000,
};

/**
 * TUNE 덮어쓰기에 TUNE 에 없는 키가 있으면 멈춘다 (2026-11-02 wt-simplify, docs/overhaul/SIMPLIFY_AUDIT.md 3-3).
 * 지운 키를 쓰는 옛 비교 명세가 오류 없이 기본값으로 도는 것을 막는다. where 는 오류에 붙일 출처 (명세 이름, CLI 이름 등)
 */
export function checkTuneKeys(over: Record<string, unknown>, where = 'TUNE 덮어쓰기'): void {
  const bad = Object.keys(over).filter((k) => !Object.prototype.hasOwnProperty.call(TUNE, k));
  if (bad.length) throw new Error(`${where}: TUNE 에 없는 키 ${bad.join(', ')} (지운 키는 docs/DECISIONS.md 4-1·7-46)`);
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
/** 무역소 방식이 한 단계 오를 때마다 레벨당 유보액 배율 (기본 R, 장부 상회 2R, 무역 회사 4R. 2026-10-23 사용자 설계) */
export const TRADE_STEP_MULT = 2;
/** 무역소를 지을 때 공사비와 따로 내는 돈: 레벨당 유보액(TUNE.tradeReserve)의 이 비율. 공사에 묶였다가 완공되면 금고 시작 돈이 된다 (2026-10-23 사용자 설계) */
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

/** 마이크로 세계(lab/micro.ts)의 건물 종류별 배율 typeScale 을 공사 포인트에도 곱한다 (lab 이 채우고 비운다. 본 게임에서는 비어 있다) */
export const MICRO_BUILD_SCALE: Record<string, number> = {};
/** 이 건물 1레벨의 공사 포인트: 표의 buildPoints × TUNE.buildCostMult, 10 단위 (공사·견적·자재·화면이 모두 이것을 쓴다). 마이크로 typeScale 이 있으면 그 배율 (반올림 없이) */
export function buildPointsOf(typeId: string): number {
  const base = BUILDING_BY_ID[typeId].buildPoints;
  if (!base) return 0;
  const pts = Math.max(10, Math.round((base * TUNE.buildCostMult) / 10) * 10);
  const k = MICRO_BUILD_SCALE[typeId];
  return k === undefined ? pts : pts * k;
}

// ---------------------------------------------------------------- 기상 조건

/** 기상 조건을 정하는 단위 기간 (빅토리아3는 3개월마다 검사한다) */
export const HARVEST_SEASON_DAYS = 90;
/** 강도 1당 산출 감소 (빅토리아3와 같은 −5%) */
export const HARVEST_STEP = 0.05;
/** 조건 길이는 1~이 값 계절 중 고르게. 2·4 비교: 걸린 지역-시간이 같으면 결과가 같아 조정값으로 두지 않는다 (확률이 같은 일을 한다) */
export const HARVEST_MAX_SEASONS = 2;
/** 진원지의 이웃 지역마다 같은 조건이 번질 확률. 0·0.5 비교: 걸린 지역-시간이 같으면 결과가 같아 조정값으로 두지 않는다 */
export const HARVEST_SPREAD = 0.5;
/** 기상 조건 종류와 산출이 깎이는 땅. 셋 다 농지(소작지·농장·목장)를 친다 */
export const HARVEST_KINDS: HarvestDef[] = [
  { id: 'drought', name: '가뭄', nameEn: 'Drought', lands: ['arable'] },
  { id: 'flood', name: '홍수', nameEn: 'Flood', lands: ['arable', 'ore'] },
  { id: 'wildfire', name: '산불', nameEn: 'Wildfire', lands: ['arable', 'forest'] },
];

/**
 * 소작: 소작지 1칸(레벨)에서 일할 수 있는 소작농(노동 인구)과 노동 인구 1명당 하루 산출.
 * 한 줄 규칙: 소작농은 산출에서 식구가 그날 쓸 만큼 남기고 나머지를 판다 (market.ts splitHarvest). 지대는 수확의 5%(TUNE.rentShare)를 먼저 떼어 팔고 대금은 그 지역 저택으로, 판 돈은 소작농 것이고 토지세는 토지세법일 때 1인당 정액으로 따로 낸다 (DESIGN 4).
 * 산출은 아래 output 값이다. 가구·공구·섬유는 내지 않는다. 배율 없이 이 값이 그대로 실제 산출이다 (기상 조건 배율만 곱한다).
 *   사용자 결정 (2026-10-23 "가구랑 공구는 산출없애고 목재는 0.2 의복은 0.2로 조정", DECISIONS 7-25): 그 전 실제 산출(기본 산출 × TUNE.tenantOutput 0.9)
 *   곡물 2.34·술 0.225·의복 0.09·목재 0.27·가구 0.072·공구 0.002에서 가구·공구를 없애고 의복·목재를 0.2로 바꿨다. 곡물·술은 그대로라 배율(tenantOutput)은 없앴다.
 *   비교 (main 41a40e6 대 이 값, 보고서 2026-10-23-tenantgoods, DESIGN 11 "소작 산출")는 결정 뒤에 본 결과다.
 * 곡물·술의 출발점 (식구 = 소비 단위 2.5, 부 5 기준, DESIGN 4장): 식량·기호품 필요 × 2.5 × 1.2 = 곡물 2.6·술 0.25에 옛 배율 0.9를 곱한 값.
 *   술 0.1·0.25·0.5 비교 (DESIGN 11 "기호품", 보고서 2026-10-23-liquor, 재검증 필요 (조건 바뀜: 소작 산출 ×0.9, aiBuildNow 1, 2026-10-23)). 빅토리아3 자급 농장도 술을 낸다 (VIC3_REFERENCE "술과 기호품").
 * 옛 근거는 이 결정으로 대체됐다: 의복·목재·가구를 필요의 절반으로 둔 근거와 1/4이 생활수준을 떨어뜨린다는 관찰 (DECISIONS 7-15),
 *   공구 0.002로 첫날 공구를 대던 근거 (0.001·0.002·0.005 비교). 시작 공방 없이 공구를 0으로 두면 첫날 대륙에 공구가 없어 공구를 쓰는 기본 방식과 목조 건설이 멈췄다 (wt-tenantgoods 5749499, 20년 × 시드 1·2: 공방 0레벨, 20년차 총생산 main 706 / 10, DESIGN 4 "공구 0에서 본 것"). 그래서 왕국마다 시작 목공구 공방(TUNE.startWorkshop)을 둔다 (DECISIONS 7-25 (나)).
 * 기본 방식 건물 일꾼 1명 산출은 소작농의 곡물 약 2배, 의복 약 43배, 목재 12배다 (기준 임금 재계산 2026-11-01 뒤. 그 전 곡물 약 5.5배)
 */
export const SUBSISTENCE = {
  /**
   * 소작지 1칸 = 소작농 500명. 곡물·섬유 농장 기본 방식 1레벨(농부 500명)과 같다. 위 방식은 사람이 적어(쇠 농기구 350명, 농업 기계 200명, 목장 300명)
   * 그 방식의 농장이 들어서면 그 칸의 일자리가 준다. 가동률·충원율이 1보다 낮으면 실제 일자리는 더 적다 (가동률 24~61%인 기본 방식 섬유 농장은 칸마다 120~300명)
   */
  workersPerCell: 500,
  // 의복·술 0.05 (2026-10-25 사용자 "1은 진행", 그 전 0.2·0.225). 비교: wt-reserveai d7e1735, 20년 × 시드 1·2 (보고서 2026-10-25-tenant20).
  // 20년 평균 연 총생산(시드 1/2) 지금 130/131, 0.15 125/133, 0.1 127/141, 0.05 162/187. 평균 레벨 552/500, 513/521, 552/482, 587/613.
  // 0.05에서 의복·술 값이 1~3년차 기본가 0.8~1.3배(지금 0.25배 하한). 약점: 모든 후보에서 인구가 20년에 4.97 → 4.2M, 소작농 생활수준 1.0(하한)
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
 * 지역 티어 (발전 단계). 시작 인구·계층 구성·경작지·시작 농장은 티어와 시드로 정한다 (world.ts regionStart).
 * 산림과 광맥 잠재량(veins)은 지역마다 고정(지형)이다. 공장 부지(plot)도 지역 정의 값이고 시드는 ±PLOT_JITTER 만 흔든다 (인구와 묶지 않는다). 광맥은 처음에 잠재량 × TUNE.prospectStart 만 알려져 있고 나머지는 탐광으로 찾는다 (economy.ts prospect). 비율은 총인구 대비, farms 는 인구 10만 명당 레벨이다.
 * - pop: 인구 범위 / aristocrat·gentry·skilled·expert: 계층 비율 (나머지는 소작농)
 * - arableSlack: 소작농 노동 인구를 다 앉힐 칸 × 이 배율이 경작지 / farms: 시작 민간 곡물 농장 레벨
 * farms 는 1레벨이 일꾼 1,000명에서 약 500명이 될 때(2026-10-22) 두 배로 했다
 */
export interface TierDef { pop: [number, number]; aristocrat: number; gentry: number; skilled: number; expert: number; arableSlack: number; farms: number }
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
/** 지역 공장 부지(RegionDef.plot)에 시드로 주는 흔들림 (±). 흔든 값은 10칸 단위로 맞춘다. 근거는 DESIGN 11 */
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
 * 예외 하나: 곡물 1개는 식량 2를 채운다 (기본가 1). 곡물 기본가를 2에서 1로 내리면서 먹는 양은 그대로 두었다 (2026-10-25, DECISIONS 7-27)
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
  // 사치품은 고급 의복·고급 가구 두 필요로 나눈다 (2026-10-25 사용자 "이걸 합치면안되지"). 한 필요에 두면 대체 지수 10 때문에 싼 쪽이 거의 다 가져가,
  // 공급이 없는 쪽은 값이 상한에 붙고 수요가 0이 되어 AI가 짓지 않았다. 빅토리아3는 한 필요(Luxury Items)지만 상품마다 최대 몫 0.5·최소 0.1이 있다 (VIC3_REFERENCE)
  { id: 'fine_clothing', name: '고급 의복', nameEn: 'Fine clothing', options: [opt('luxury_cloth')] },
  { id: 'fine_furniture', name: '고급 가구', nameEn: 'Fine furniture', options: [opt('luxury_furniture')] },
  { id: 'fine_instruments', name: '정밀 기기', nameEn: 'Precision instruments', options: [opt('electronics', { gated: true })] },
  { id: 'meat', name: '고기', nameEn: 'Meat', options: [opt('meat')] },
  { id: 'intoxicants', name: '기호품', nameEn: 'Intoxicants', options: [opt('liquor')] },
  // 이동 필요: 빅토리아3 Free Movement (Transportation, 부 10부터, 표준 의복·가정용품과 같은 부. vic3.paradoxwikis.com/Needs)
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
 * 주민 수요 조건 (사용자 2026-11-05 "그 국가에서 그걸 생산할 수 있는 기술이 뚫려야 비로소 수요가 발생"): 왕국이 아는 기술(known)로 만들 수 없는 gated 상품.
 * 잠긴 상품은 주민이 사지 않는다. 대체재면 다른 선택지가 몫을 맡고 (market.ts capsOf 상한 0), 혼자 채우는 필요는 없는 필요로 본다 (needsAt)
 */
export function lockedGoodsFor(known: readonly string[], all = false): GoodId[] {
  // all (WorldConfig.households): 만드는 기술이 열리기 전의 상품은 모두 없는 것으로 본다
  return (all ? GOOD_IDS : GATED_GOODS).filter((g) => { const t = goodTechs(g); return t.length > 0 && !t.some((x) => known.includes(x)); });
}

/**
 * 상한이 있는 선택지(섬유·목재·종이)로 채울 수 있는 필요의 최대 비율 (옵션의 max): 부 TUNE.rawFullWealth 이하면 100%, TUNE.rawCapWealth 이상이면 max,
 * 그 사이는 고르게 줄어든다. 가난할 때는 섬유·목재·종이로 다 채우고, 잘살수록 의복·가구를 사야 한다. 0.1 단위로 끊는다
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
 * 부 단계별 필요 묶음 (소비 단위 1의 하루 금액). 묶음 값은 대략 부 × 0.75.
 * 식량은 1.5 + 0.05 × 부(30까지), 기호품(술)은 TUNE.intoxLinear × 부(10까지)로 식량에서 떼지 않고 따로 더한다. 합계는 아래 total 이고, 식량 밖 필요가 비율대로 늘거나 줄어 합계를 맞춘다.
 * 난방·의복·생활용품은 부 10까지 늘고 멈춘다.
 * 표준 의복과 가정용품은 부 NEED_STANDARD_FROM 부터 생기고, 가정용품은 부가 오를수록 더 빨리 는다. 고기와 사치품(고급 의복·고급 가구, 반씩)은 부 NEED_LUXURY_FROM 부터 생긴다.
 * 이동은 부 NEED_STANDARD_FROM 부터 부에 비례해 (TUNE.travelLinear), 정밀 기기는 부 NEED_LUXURY_FROM 부터 사치품 곡선의 TUNE.instrumentShare 로 는다.
 * locked (왕국이 아직 못 만드는 상품, lockedGoodsFor) 로 다 잠긴 필요는 0 이고, 합계는 그대로라 나머지 필요가 그 몫을 나눠 갖는다
 */
export function needsAt(wealth: number, locked: readonly GoodId[] = NO_LOCK): Record<NeedId, number> {
  const L = wealth, up = Math.max(0, L - NEED_STANDARD_FROM), rich = Math.max(0, L - NEED_LUXURY_FROM), fed = Math.max(0, L - NEED_LUXURY_FROM), over10 = Math.min(Math.max(L - 10, 0), 20);
  const out: Record<NeedId, number> = {
    // 2026-10-25 사용자 요청 (부가 오를 때 식량 외 수요가 너무 천천히 는다): 식량은 부 10 뒤 0.1 → 0.05씩, 술은 식량에서 떼지 않고 따로 더한다
    nourishment: 1.5 + 0.05 * Math.min(L, 10) + 0.05 * over10,
    // 술은 부 10에서 멈춘다. 부자의 술 수요는 나중에 고급 주류(와인 등)로 맡긴다 (사용자 2026-10-25)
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
  // 묶음 합계는 부마다 정해져 있다 (2026-10-25 사용자 "그렇게 해봐": 합계는 그대로, 구성만 바꾼다). 합계 = 그 전(main) 곡선의 합.
  // 식량은 위 값 그대로 두고, 나머지 필요를 위 비율대로 늘리거나 줄여 합계를 맞춘다. 잘살수록 식량 몫이 줄고 나머지 몫이 는다
  const u5 = Math.max(0, L - 5), r10 = Math.max(0, L - 10), f8 = Math.max(0, L - 8);
  const total = 1.5 + 0.1 * Math.min(L, 10) + 0.1 * over10 + 0.3 * Math.min(L, 10) + 0.4 * u5 + 0.01 * u5 * u5 + 0.3 * r10 + 0.02 * r10 * r10 + 0.3 * f8 + 0.01 * f8 * f8;
  let rest = 0;
  for (const k in out) if (k !== 'nourishment') rest += out[k as NeedId];
  const room = Math.max(0, total - out.nourishment);
  if (rest > 0) for (const k in out) if (k !== 'nourishment') out[k as NeedId] *= room / rest;
  // 비교 실행용 필요량 배율 (기본은 비어 있다)
  for (const k in TUNE.needMul) out[k as NeedId] *= TUNE.needMul[k as NeedId]!;
  return out;
}

/** 신분별 기대 생활수준 (정치 시스템용) */

export const TICKS_PER_YEAR = 360;
export const TICKS_PER_WEEK = 7;

