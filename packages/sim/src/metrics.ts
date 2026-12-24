import { ownershipAssets } from './policy';
import { BUILDING_BY_ID, GOOD_IDS, GOODS, TRADING_POST, WORKFORCE_RATIO } from './data';
import { companyById, isGovernment, slots, wagesAt } from './economy';
import { kingdomGdp } from './money';
import { builderOf, officesOf, constructionEstimate } from './construction';
import { harvestCondition } from './land';
import { subsistenceWage } from './labor';
import { basketCostAt } from './needs';
import { workforce } from './pops';
import { kingdomOf } from './kingdoms';
import { kingdomSchooled } from './finance';
import { round2 } from './rng';
import { roundAll } from './round';
import { POP_CLASSES, wealthOf } from './types';
import type { BudgetItem, Building, Company, GoodId, Kingdom, Pop, PopClass, World } from './types';

// 주요 지표: 매달(30일) 한 번 왕국별·상품별 숫자를 기록한다. 화면, CLI, 비교 실행이 모두 이 기록을 읽는다.

/** 기록 간격과 보관 개수 (30년) */
export const METRICS_EVERY = 30;
const METRICS_CAP = 360;
/** 일자리·고용을 세는 직종 (소유 직종과 하급 귀족은 뺀다) */
const WORKER_JOBS = ['unskilled', 'farmer', 'skilled', 'expert'] as const;

export interface KingdomMetrics {
  /** 인구 (부양가족 포함), 직종별 인구 */
  pop: number;
  popBy: Record<PopClass, number>;
  /** 소작농 비율, 실업 pop 비율 */
  peasantShare: number;
  joblessShare: number;
  /** 직종별 인구 가중 평균: 부 단계, 생활수준, 식량 충족, 연 증감률(%) */
  wealthBy: Record<PopClass, number>;
  solBy: Record<PopClass, number>;
  foodBy: Record<PopClass, number>;
  growthBy: Record<PopClass, number>;
  /** 연 GDP, 지난주 국정 수지: 세입, 민간 공사 수수료(건축사무소 매출, 국고 수입 아님, 지표용), 행정청·학교 운영비(임금 + 원료, 건축사무소 빠짐), 국채 이자. researchPts = 지난주 연구 포인트 */
  gdp: number;
  revenueWeek: number;
  feesWeek: number;
  govSpendWeek: number;
  researchPts: number;
  /** 노동 인구 가운데 기초·고등 졸업자 (%) */
  basicPct: number;
  higherPct: number;
  interest: number;
  /** 징수율 */
  taxRatio: number;
  /** 정책 단계 (세금·국영 임금·복지 수준), 임금 지수 */
  policy: Record<BudgetItem, number>;
  wageIndex: number;
  /** 돈: 국고, 국채, 민간 상회 현금, 저택·금융가 금고 합(pool = manorCash + financeCash), 가계 저축 */
  treasury: number;
  debt: number;
  privateCash: number;
  pool: number;
  manorCash: number;
  financeCash: number;
  /** 저택·금융가 자산 (주간 산출 가치, policy.ts ownershipAssets) 과 세법·투자법 */
  assetsManor: number;
  assetsFinance: number;
  taxLaw: string;
  investLaw: string;
  savings: number;
  /** 건설: 사무소 레벨, 하루 포인트, 대기 포인트, 대기 일수, 공사 수 */
  officeLevels: number;
  pointsPerDay: number;
  queuePoints: number;
  backlogDays: number;
  projects: number;
  /** 건물 레벨 합 (소작지·소유 건물 제외): 왕실, 민간, 건물 종류별 */
  levelsState: number;
  levelsPrivate: number;
  /** 민간 레벨 중 저택·금융가가 가진 레벨 */
  levelsManor: number;
  levelsFinance: number;
  levelsBy: Record<string, number>;
  /** 건물 종류별: 일꾼, 일자리, 하루 손익 합(이동평균), 적자 건물 레벨 */
  typeBy: Record<string, TypeMetrics>;
  /** 이번 달 착공 레벨: '건물|s'(왕실) '건물|p'(민간) '건물|d'(철거) */
  starts: Record<string, number>;
  /** 국영 임금 (정부 건물의 노동자, 기술자), 아는 기술 수 */
  wageUnskilled: number;
  wageSkilled: number;
  techs: number;
  /** 노동 시장 (직종별): 임금 판단의 근거 데이터 */
  labor: Record<typeof WORKER_JOBS[number], LaborMetrics>;
  /** 소작농 노동 인구 1명의 하루 수확 가치 (시장가, 인구 가중) */
  peasantIncome: number;
  /** 노동 인구 1명이 식구(노동 인구 1 + 부양가족)와 부 5로 사는 하루 생활비 (지역 가격, 인구 가중) */
  livingCost5: number;
  /** 생산 건물(소작지·소유·정부 건물 제외) 합계: 일꾼 1명당 하루 부가가치(매출 − 원료), 부가가치 중 임금 비율 */
  valueAddedPerWorker: number;
  wageShare: number;
}

interface TypeMetrics {
  employed: number;
  slots: number;
  profit: number;
  lossLevels: number;
}

interface LaborMetrics {
  /** 고용 가중 평균 임금, 고용 인원, 일자리 수, 그 직종 실업 노동 인구 */
  wage: number;
  employed: number;
  slots: number;
  jobless: number;
}

export interface GoodMetrics {
  /** 지역 평균 가격 / 기본가, 대륙 합계 공급·수요·판매 (하루, 이동평균) */
  ratio: number;
  supply: number;
  demand: number;
  sold: number;
}

export interface MetricPoint {
  tick: number;
  kingdoms: Record<number, KingdomMetrics>;
  goods: Record<GoodId, GoodMetrics>;
  /** 지역 격차: 가장 잘사는 지역 / 가장 못사는 지역 평균 생활수준 */
  regionGap: number;
  /** 상인 조합 현금 */
  traders: number;
  /** 기상 조건이 걸린 지역 수 (없으면 기록하지 않는다 = 0) */
  harvestRegions?: number;
}

const r0 = (x: number) => Math.round(x);
const byClass = (f: (s: PopClass) => number) => Object.fromEntries(POP_CLASSES.map((s) => [s, f(s)])) as Record<PopClass, number>;

/** 인구 묶음: 인구·직종·부·생활수준·식량·증가율·실업·저축 */
function popTotals(pops: Pop[]) {
  const n = byClass(() => 0), wealth = byClass(() => 0), sol = byClass(() => 0), food = byClass(() => 0), growth = byClass(() => 0);
  let pop = 0, jobless = 0, savings = 0;
  for (const p of pops) {
    pop += p.size; savings += p.savings; n[p.prof] += p.size;
    if (p.work === 0) jobless += p.size;
    wealth[p.prof] += wealthOf(p) * p.size; sol[p.prof] += p.sol * p.size; food[p.prof] += p.food * p.size; growth[p.prof] += p.growth * p.size;
  }
  const avg = (m: Record<PopClass, number>) => byClass((s) => (n[s] > 0 ? round2(m[s] / n[s]) : 0));
  return {
    pop: r0(pop), popBy: byClass((s) => r0(n[s])),
    peasantShare: pop > 0 ? round2(n.peasant / pop) : 0, joblessShare: pop > 0 ? round2(jobless / pop) : 0,
    wealthBy: avg(wealth), solBy: avg(sol), foodBy: avg(food), growthBy: avg(growth), savings: r0(savings),
  };
}

/** 저택·금융가 금고 합 (mine = 그 왕국의 모든 건물) */
function ownerCash(mine: Building[]) {
  let manorCash = 0, financeCash = 0;
  for (const b of mine) if (b.typeId === 'manor') manorCash += b.cash ?? 0; else if (b.typeId === 'finance') financeCash += b.cash ?? 0;
  return { pool: r0(manorCash + financeCash), manorCash: r0(manorCash), financeCash: r0(financeCash) };
}

/** 건물 레벨(국영·민간·저택 몫·금융가 몫·종류별)과 종류별 고용·이익. ownerType = 소유 건물 id → 종류 (다른 왕국 것도) */
function levelTotals(works: Building[], ownerType: Map<number, string>) {
  const levelsBy: Record<string, number> = {}, typeBy: Record<string, TypeMetrics> = {};
  let levelsState = 0, levelsPrivate = 0, levelsManor = 0, levelsFinance = 0;
  for (const b of works) {
    for (const [id, nl] of Object.entries(b.owners ?? {})) if (ownerType.get(Number(id)) === 'manor') levelsManor += nl; else levelsFinance += nl;
    levelsBy[b.typeId] = (levelsBy[b.typeId] ?? 0) + b.level;
    const tm = (typeBy[b.typeId] ??= { employed: 0, slots: 0, profit: 0, lossLevels: 0 });
    for (const s of WORKER_JOBS) { tm.employed += b.employed[s]; tm.slots += slots(b, s); }
    tm.profit += b.profitEma;
    if (b.profitEma < 0) tm.lossLevels += b.level;
    if (b.stateOwned) levelsState += b.level; else levelsPrivate += b.level;
  }
  for (const m of Object.values(typeBy)) { m.employed = r0(m.employed); m.slots = r0(m.slots); m.profit = r0(m.profit); }
  return { levelsState, levelsPrivate, levelsManor, levelsFinance, levelsBy, typeBy };
}

/** 노동 시장: 직종마다 평균 임금·고용·일자리·실업자 */
function laborTotals(w: World, works: Building[], pops: Pop[]): KingdomMetrics['labor'] {
  const labor = {} as KingdomMetrics['labor'];
  for (const s of WORKER_JOBS) {
    let paid = 0, emp = 0, cap = 0;
    for (const b of works) {
      const c = companyById(w, b.companyId);
      emp += b.employed[s]; cap += slots(b, s); paid += b.employed[s] * (c ? wagesAt(c, b.typeId, w, b.regionId)[s] : 0);
    }
    const idle = pops.filter((p) => p.prof === s && p.work === 0).reduce((a, p) => a + workforce(p), 0);
    labor[s] = { wage: emp > 0 ? round2(paid / emp) : 0, employed: r0(emp), slots: r0(cap), jobless: r0(idle) };
  }
  return labor;
}

/** 소작 소득(소작농 가중)·부 5 생활비(인구 가중), 생산 건물의 일꾼 1인 부가가치와 임금 몫 */
function incomeTotals(w: World, k: Kingdom, works: Building[], pops: Pop[]) {
  let pi = 0, pw = 0, lc = 0, lw = 0, va = 0, wages = 0, workers = 0;
  for (const r of w.regions) {
    if (r.kingdomId !== k.id) continue;
    const here = pops.filter((p) => p.regionId === r.id);
    const peas = here.filter((p) => p.prof === 'peasant' && p.work !== 0).reduce((a, p) => a + workforce(p), 0);
    pi += subsistenceWage(w, r) * peas; pw += peas;
    const people = here.reduce((a, p) => a + p.size, 0);
    lc += basketCostAt(r, 1 / WORKFORCE_RATIO, 5) * people; lw += people;
  }
  for (const b of works) {
    if (isGovernment(b.typeId)) continue;
    va += b.last.revenue - b.last.inputCost; wages += b.last.wageCost;
    workers += b.employed.unskilled + b.employed.farmer + b.employed.skilled + b.employed.expert;
  }
  return {
    peasantIncome: pw > 0 ? round2(pi / pw) : 0, livingCost5: lw > 0 ? round2(lc / lw) : 0,
    valueAddedPerWorker: workers > 0 ? round2(va / workers) : 0, wageShare: va > 0 ? round2(wages / va) : 0,
  };
}

/** 왕국의 건축사무소와 밀린 공사 */
function buildTotals(w: World, gov: Company | undefined) {
  const builder = gov && builderOf(w, gov), est = gov && constructionEstimate(w, gov, 'farm');
  const queue = builder ? w.constructions.filter((x) => { const o = companyById(w, x.companyId); return !!o && builderOf(w, o) === builder; }) : [];
  const queuePoints = queue.reduce((a, x) => a + x.required - x.points, 0);
  return {
    officeLevels: (builder ? officesOf(w, builder) : []).reduce((a, b) => a + b.level, 0),
    pointsPerDay: round2(est?.pointsPerDay ?? 0), queuePoints: r0(queuePoints),
    backlogDays: est && est.pointsPerDay > 0 ? r0(queuePoints / est.pointsPerDay) : 0, projects: queue.length,
  };
}

function kingdomMetrics(w: World, k: Kingdom, assets: { manor: number; finance: number } | undefined, ownerType: Map<number, string>): KingdomMetrics {
  const gov = companyById(w, k.governmentId), last = k.lastBudget;
  const pops = w.pops.filter((p) => kingdomOf(w, p.regionId) === k.id);
  const mine = w.buildings.filter((b) => kingdomOf(w, b.regionId) === k.id), works = mine.filter((b) => !BUILDING_BY_ID[b.typeId].auto);
  const schooled = kingdomSchooled(w, k.id);
  const { savings, ...people } = popTotals(pops);
  return {
    labor: laborTotals(w, works, pops), ...incomeTotals(w, k, works, pops), ...people,
    gdp: r0(kingdomGdp(w, k.id)), revenueWeek: r0(last?.revenue ?? 0), feesWeek: r0(last?.fees ?? 0),
    govSpendWeek: r0((last?.wages ?? 0) + (last?.goods ?? 0)), researchPts: round2(gov?.research.points ?? 0),
    basicPct: round2(schooled.basic * 100), higherPct: round2(schooled.higher * 100), interest: r0(last?.interest ?? 0),
    taxRatio: k.taxRatio ?? 0, policy: { ...k.budget }, wageIndex: k.wageIndex ?? 0,
    treasury: r0(gov?.cash ?? 0), debt: r0(gov?.debt ?? 0), privateCash: r0(k.privateIds.reduce((a, id) => a + (companyById(w, id)?.cash ?? 0), 0)), ...ownerCash(mine),
    assetsManor: assets?.manor ?? 0, assetsFinance: assets?.finance ?? 0, taxLaw: k.taxLaw, investLaw: k.investLaw, savings,
    ...buildTotals(w, gov), ...levelTotals(works, ownerType),
    starts: k.startsMonth ?? {},
    wageUnskilled: round2(gov?.stateWages?.unskilled ?? 0), wageSkilled: round2(gov?.stateWages?.skilled ?? 0), techs: gov?.research.known.length ?? 0,
  };
}

/** 가장 잘사는 지역 ÷ 가장 못사는 지역 (인구 가중 평균 생활수준) */
function regionSolGap(w: World): number {
  const sols: number[] = [];
  for (const r of w.regions) {
    let s = 0, n = 0;
    for (const p of w.pops) if (p.regionId === r.id) { s += p.sol * p.size; n += p.size; }
    if (n > 0) sols.push(s / n);
  }
  return sols.length && Math.min(...sols) > 0 ? round2(Math.max(...sols) / Math.min(...sols)) : 0;
}

export function recordMetrics(w: World) {
  if (w.tick % METRICS_EVERY !== 0) return;
  const kingdoms: Record<number, KingdomMetrics> = {};
  const owned = ownershipAssets(w);
  const ownerType = new Map(w.buildings.filter((b) => b.typeId === 'manor' || b.typeId === 'finance').map((b) => [b.id, b.typeId] as const));
  for (const k of w.kingdoms) kingdoms[k.id] = kingdomMetrics(w, k, owned.kingdoms.find((x) => x.kingdomId === k.id), ownerType);
  for (const k of w.kingdoms) k.startsMonth = {};
  const goods = {} as Record<GoodId, GoodMetrics>;
  for (const g of GOOD_IDS) {
    let ratio = 0, supply = 0, demand = 0, sold = 0;
    for (const r of w.regions) { const m = r.market[g]; ratio += m.price / GOODS[g].basePrice; supply += m.supplyEma; demand += m.demandEma; sold += m.volumeEma; }
    goods[g] = { ratio: round2(ratio / Math.max(1, w.regions.length)), supply: r0(supply), demand: r0(demand), sold: r0(sold) };
  }
  const harvestRegions = w.regions.filter((r) => harvestCondition(w, r.id)).length;
  let postCash = 0;
  for (const b of w.buildings) if (b.typeId === TRADING_POST) postCash += b.cash ?? 0;
  const point: MetricPoint = { tick: w.tick, kingdoms, goods, regionGap: regionSolGap(w), traders: r0(postCash), ...(harvestRegions ? { harvestRegions } : {}) };
  // 지표는 화면에 그대로 나가는 기록이라 모든 숫자를 소수 둘째 자리로 맞춘다 (round.ts)
  roundAll(point);
  (w.metrics ??= []).push(point);
  if (w.metrics.length > METRICS_CAP) w.metrics.splice(0, w.metrics.length - METRICS_CAP);
}
