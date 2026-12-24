// 왕실 AI: 웃돈, 예산, 법, 복지, 학교, 연구, 행정청
import { BUILDING_BY_ID, BUILDING_TYPES, TECH_BY_ID, TICKS_PER_WEEK, TICKS_PER_YEAR, TRADING_POST, TUNE, WORKFORCE_RATIO, getMethod, regionPerk } from './data';
import { wageCostOf, disbanded, efficiency, isGovernment, regionById, researchableTechs, slots, collectionRatio } from './economy';
import { kingdomGdp } from './money';
import { paysShare, shareWage } from './ownership';
import { builderOf, officesOf } from './construction';
import { freightSurplus, managedFreight } from './tradingPosts';
import { applyCommand } from './commands';
import { applyStateWages, budgetMult, lawRevenue, taxRates } from './finance';
import { policyStatus } from './policy';
import { WAGE_LADDER, subsistenceWage } from './labor';
import { techValue, valueMethod } from './outlook';
import type { Outlook } from './outlook';
import { kingdomById } from './kingdoms';
import { BASIC_SEAT_SHARE, BASIC_YEARS, GENERATION_LOSS, HIGHER_YEARS, schooling } from './pops';
import { clamp } from './rng';
import { aiRand, keyCompany, keyStr, keyWeek } from './rng/aiRand';
import { BUDGET_STEPS, INVEST_LAWS, SKILLS, isLowerJob } from './types';
import type { BudgetItem, Building, Company, Kingdom, MethodDef, Region, Skill, TaxLaw, WelfareLaw, World } from './types';
import { welfareShortOf, welfareWeekly } from './welfare';
import { MIN_STAFFING, aiTrace, ownRegions, tradeValuation } from './ai';
import { AI_JITTER, noteDemolish, reserveRuled, latentPioneer, clearPeak } from './aiBuild';

/** 왕실 행정청·건축사무소의 레벨 가중 충원율이 이 값 아래면 일손이 모자란 것으로 본다 (adjustBudget·adjustStatePremium, 근거 없음) */
export const ADMIN_STAFFED = 0.9;

/** 왕실 건축사무소(켜진 건물, 해산한 사무소 제외)의 가동 레벨 가중 충원율. 사무소가 없으면 1 (adjustBudget) */
function officeStaffing(w: World, c: Company): number {
  let st = 0, lv = 0;
  for (const b of w.buildings) {
    if (b.companyId !== c.id || !b.active || disbanded(b) || !getMethod(b.typeId, b.methodId).construction) continue;
    const n = b.level * b.utilization;
    st += b.last.staffing * n; lv += n;
  }
  return lv > 0 ? st / lv : 1;
}

/** 왕실 행정청(징세 한도가 있는 방식, 켜진 건물)의 레벨 가중 충원율. 행정청이 없으면 1 */
function adminStaffing(w: World, c: Company): number {
  let st = 0, lv = 0;
  for (const b of w.buildings) {
    if (b.companyId !== c.id || !b.active || !getMethod(b.typeId, b.methodId).taxCapacity) continue;
    st += b.last.staffing * b.level; lv += b.level;
  }
  return lv > 0 ? st / lv : 1;
}

/** 상회 웃돈(adjustPremium)과 왕실 선구 웃돈(crownPioneerPremium)을 한 주에 움직이는 최대 폭 (시장 임금 대비 비율). 근거: DESIGN 11 aiWagePremium 행 */
export const PREMIUM_STEP = 0.1;
/** 상회·왕실 선구 웃돈 상한 (플레이어 웃돈 손잡이 setWageOffset 의 위 끝과 같다). AI 는 웃돈만 얹으므로 아래 끝은 0 */
export const PREMIUM_MAX = 1;

/**
 * 왕실이 체인을 연다 (AI 판단, TUNE.aiLatentInput 2·3, 매주): 왕실 선구 건물(latentPioneer)이 일손 기준(TUNE.minStaffing)에 못 미치는 지역은 왕실 생산 건물 임금에 웃돈을 PREMIUM_STEP 씩 얹고 (PREMIUM_MAX 까지),
 * 일손이 찼거나 선구 건물이 없는 지역은 PREMIUM_STEP 씩 내린다. 시장 임금이 같으면 새 건물은 사람을 못 뽑는다: 시드 1 7년차 r7 기술자 곳간 1명, 빈자리 약 3,800. 시장 임금 규칙은 바뀌지 않는다
 */
export function crownPioneerPremium(w: World, c: Company) {
  const short = new Set<number>(), all = new Set<number>(Object.keys(c.aiPremium ?? {}).map(Number));
  for (const b of w.buildings) {
    if (b.companyId !== c.id || b.level <= 0 || isGovernment(b.typeId) || BUILDING_BY_ID[b.typeId].auto) continue;
    if (b.last.staffing < MIN_STAFFING() && latentPioneer(w, b)) { short.add(b.regionId); all.add(b.regionId); }
  }
  const next: NonNullable<Company['aiPremium']> = {};
  for (const rid of [...all].sort((x, y) => x - y)) {
    const off = { ...(c.aiPremium?.[rid]?.off ?? emptyRecord()) };
    for (const s of SKILLS) off[s] = short.has(rid) ? Math.min(PREMIUM_MAX, off[s] + PREMIUM_STEP) : Math.max(0, off[s] - PREMIUM_STEP);
    if (SKILLS.some((s) => off[s] > 0)) next[rid] = { off, emp: emptyRecord(), vac: emptyRecord() };
  }
  if (Object.keys(next).length) c.aiPremium = next; else delete c.aiPremium;
}

/**
 * 민간 AI 상회의 지역 웃돈 (AI 판단, 2026-11-02 wt-wagelag A1, 매주). 지역마다 그 상회 생산 건물(정부·소유·소작 건물 제외)을 보고, 직종마다:
 * - 목표 = 바깥 소득 × switchPremium ÷ 시장 임금 − 1 (0~PREMIUM_MAX). 바깥 소득: 노동자·농부는 그 지역 소작 1인 소득, 위 직종은 한 칸 아래 직종(WAGE_LADDER)이
 *   이 상회 그 지역에서 받는 임금 (사람이 옮겨 오려면 지금 소득의 switchPremium 배를 넘어야 한다: labor.ts switchShare)
 * - 그 지역 이익(profitEma 합)이 0 이하면 PREMIUM_STEP 만큼 내린다 (0까지)
 * - 웃돈이 목표보다 크면 (시장 임금이 따라왔거나 소작 소득이 내렸다) 목표까지 PREMIUM_STEP 씩 내린다
 * - 빈자리가 있고 지난 점검보다 고용이 줄었거나 빈자리가 늘었으면 (사람이 빠진다) 목표까지 PREMIUM_STEP 씩 올린다. 그 밖에는 그대로
 * 그 지역 이 상회 임금 = 시장 임금 × (1 + 웃돈) (economy.ts wagesAt). 시장 임금 규칙(labor.ts updateMarketWages)은 바뀌지 않는다
 */
export function adjustPremium(w: World, c: Company) {
  const byRegion = new Map<number, Building[]>();
  for (const b of w.buildings) {
    if (b.companyId !== c.id || b.level <= 0) continue;
    const def = BUILDING_BY_ID[b.typeId];
    if (def.auto || def.ownership || isGovernment(b.typeId)) continue;
    const list = byRegion.get(b.regionId);
    if (list) list.push(b); else byRegion.set(b.regionId, [b]);
  }
  const prev = c.aiPremium ?? {};
  const next: NonNullable<Company['aiPremium']> = {};
  for (const rid of [...byRegion.keys()].sort((a, b) => a - b)) {
    const r = regionById(w, rid);
    const market = r.wages;
    if (!market) continue;
    const old = prev[rid];
    const off = old ? { ...old.off } : emptyRecord();
    const emp = emptyRecord(), vac = emptyRecord();
    let profit = 0;
    for (const b of byRegion.get(rid)!) {
      profit += b.profitEma;
      for (const s of SKILLS) {
        if (paysShare(b, s)) continue;
        emp[s] += b.employed[s];
        vac[s] += Math.max(0, slots(b, s) - b.employed[s]);
      }
    }
    const tenant = subsistenceWage(w, r);
    const paid = {} as Record<Skill, number>;
    for (const s of SKILLS) {
      const below = WAGE_LADDER[s];
      const outside = below ? paid[below] : tenant;
      const target = market[s] > 0 ? clamp((outside * TUNE.switchPremium) / market[s] - 1, 0, PREMIUM_MAX) : 0;
      const leaving = vac[s] > 1e-6 && !!old && (emp[s] < old.emp[s] - 1e-6 || vac[s] > old.vac[s] + 1e-6);
      if (profit <= 0) off[s] = Math.max(0, off[s] - PREMIUM_STEP);
      else if (off[s] > target) off[s] = Math.max(target, off[s] - PREMIUM_STEP);
      else if (leaving) off[s] = Math.min(target, off[s] + PREMIUM_STEP);
      paid[s] = market[s] * (1 + off[s]);
    }
    next[rid] = { off, emp, vac };
  }
  c.aiPremium = next;
}

/** TUNE.aiStatePremium: 일손이 모자란 정부 건물이 데려올 때 맞추는 국영 임금 ÷ 바깥 소득. switchPremium(1.1)보다 커야 사람이 옮겨 온다 (1.25 면 하루 1.25%, labor.ts switchShare). 근거 없음 */
export const STATE_HIRE_PULL = 1.25;

/**
 * AI 왕실의 국영 건물 지역 웃돈 (TUNE.aiStatePremium, 매주). 지역마다 그 왕실의 정부 건물(행정청·건축사무소·학교: 켜져 있고 해산하지 않은 것)을 보고, 직종마다:
 * - 바깥 소득 = 그 지역 시장 임금과 다음 중 큰 쪽: 노동자·농부는 소작 1인 소득, 하급 귀족은 그 지역 저택의 하급 귀족 1인 몫 (ownership.ts shareWage). TUNE.manorShares 이면 저택 자리 소득이 0 이라 시장 임금이다.
 *   (TUNE.manorShares 0 일 때: 세습 관료제 행정청의 하급 귀족은 저택 몫과 비교해 떠난다: 저택 이익이 오르면 1년차에 국영 임금의 1.5~3배가 된다 (10년 × 시드 1·2, main b1bd1fa, HANDOFF 0-1102e))
 * - 그 직종 충원율(고용 ÷ 자리)이 ADMIN_STAFFED 아래면 웃돈을 데려올 목표(바깥 소득 × STATE_HIRE_PULL ÷ 웃돈 전 국영 임금 − 1)까지 바로 올린다
 * - 차 있으면 지킬 목표(바깥 소득 ÷ 웃돈 전 국영 임금 − 1: 사람은 바깥 소득이 지금 소득의 switchPremium 배를 넘어야 떠난다)까지 PREMIUM_STEP 씩 내린다
 * - 두 목표 모두 0 ~ TUNE.aiStatePremium (이 값이 웃돈 상한이다). 웃돈 전 국영 임금 = 시장 임금 × 단계 배율
 * 정부 건물이 없는 지역의 웃돈은 지운다. 바꾼 웃돈은 바로 그 왕국 국영 임금에 넣는다 (finance.ts applyStateWages)
 */
export function adjustStatePremium(w: World, c: Company) {
  const k = w.kingdoms.find((x) => x.governmentId === c.id);
  if (!k) return;
  const emp = new Map<number, Record<Skill, number>>(), cap = new Map<number, Record<Skill, number>>();
  for (const b of w.buildings) {
    if (b.companyId !== c.id || b.level <= 0 || !b.active || disbanded(b) || !isGovernment(b.typeId)) continue;
    let e = emp.get(b.regionId), n = cap.get(b.regionId);
    if (!e || !n) { emp.set(b.regionId, (e = emptyRecord())); cap.set(b.regionId, (n = emptyRecord())); }
    for (const s of SKILLS) { const sl = slots(b, s); if (sl > 0) { n[s] += sl; e[s] += b.employed[s]; } }
  }
  const mult = budgetMult(k, 'wages');
  const prev = c.statePremium ?? {};
  const next: Record<number, Record<Skill, number>> = {};
  for (const rid of [...cap.keys()].sort((a, b) => a - b)) {
    const r = regionById(w, rid);
    const market = r.wages;
    if (!market) continue;
    const off = prev[rid] ? { ...prev[rid] } : emptyRecord();
    const e = emp.get(rid)!, n = cap.get(rid)!;
    let tenant = -1, manor: Building | undefined | null = null;
    for (const s of SKILLS) {
      if (!(n[s] > 0)) { off[s] = 0; continue; }
      let outside = market[s];
      if (isLowerJob(s)) { if (tenant < 0) tenant = subsistenceWage(w, r); outside = Math.max(outside, tenant); }
      else if (s === 'gentry') {
        if (manor === null) manor = w.buildings.find((x) => x.regionId === rid && x.typeId === 'manor');
        if (manor) outside = Math.max(outside, shareWage(manor, 'gentry'));
      }
      const base = market[s] * mult;
      if (!(base > 0)) { off[s] = 0; continue; }
      // 모자라면 바로 데려올 목표로 (바깥 소득 × STATE_HIRE_PULL), 차 있으면 지킬 목표(바깥 소득과 같은 국영 임금)까지 PREMIUM_STEP 씩 내린다
      const hire = clamp((outside * STATE_HIRE_PULL) / base - 1, 0, TUNE.aiStatePremium);
      const keep = clamp(outside / base - 1, 0, TUNE.aiStatePremium);
      if (e[s] / n[s] < ADMIN_STAFFED) off[s] = Math.max(off[s], hire);
      else if (off[s] > keep) off[s] = Math.max(keep, off[s] - PREMIUM_STEP);
    }
    if (SKILLS.some((s) => off[s] > 0)) next[rid] = off;
  }
  c.statePremium = next;
  applyStateWages(w, k);
}

function emptyRecord(): Record<Skill, number> {
  const o = {} as Record<Skill, number>;
  for (const s of SKILLS) o[s] = 0;
  return o;
}

/** 국고가 주간 국정 지출(expenseEma)의 몇 주치인가. 지출이 없으면 무한 */
function treasuryWeeks(c: Company, k: Kingdom): number {
  const spend = k.expenseEma ?? 0;
  return spend > 0 ? c.cash / spend : Infinity;
}

/**
 * 왕실이 남겨 둘 국고 (AI): 기본은 국정 지출 TUNE.treasuryHighWeeks 주치.
 * TUNE.crownGdpReserve > 0 이면 왕국 연간 총생산 × 그 비율 (지출이 커지거나 줄어도 경제 크기에 맞춘 기준)
 */
export function crownKeep(w: World, k: Kingdom): number {
  return TUNE.crownGdpReserve > 0 ? TUNE.crownGdpReserve * kingdomGdp(w, k.id) : TUNE.treasuryHighWeeks * (k.expenseEma ?? 0);
}

/** 국고가 넉넉한가 (풂): 남겨 둘 국고(crownKeep)를 넘는다 */
export function treasuryRich(w: World, c: Company, k: Kingdom): boolean {
  return TUNE.crownGdpReserve > 0 ? c.cash > crownKeep(w, k) : treasuryWeeks(c, k) > TUNE.treasuryHighWeeks;
}

/** 국고가 조이는 중인가: 빚이 있거나 지출 TUNE.treasuryLowWeeks 주치보다 적다 (TUNE.crownGdpReserve > 0 이면 남겨 둘 국고의 절반보다 적다) */
export function treasuryTight(w: World, c: Company, k: Kingdom): boolean {
  if (c.debt > 0) return true;
  return TUNE.crownGdpReserve > 0 ? c.cash < crownKeep(w, k) / 2 : treasuryWeeks(c, k) < TUNE.treasuryLowWeeks;
}

/**
 * 정책 단계 (AI 왕국, 4주마다 한 칸). 기준은 국고가 주간 국정 지출의 몇 주치인가와, 지난 점검보다 늘었는가다.
 * 단계는 한 줄 사다리로 움직인다 (후함 → 긴축): 국영 임금 4 → 세금 1~5 → 국영 임금 2·1. 연구는 돈이 들지 않아 사다리에 없다.
 * - 조임 (빚이 있거나 TUNE.treasuryLowWeeks 주치 미만이고, 지난 점검보다 줄었다): 긴축 쪽으로 한 칸.
 *   학교는 적자 때문에 헐지 않는다: 사다리를 끝까지(국영 임금 1단계) 내려가고도 빚을 지며 줄 때만 학교를 줄인다 (shrinkSchools)
 * - 회복 (빚 없고 low 주치 이상, 줄지 않았다): 보통(3) 아래로 내린 국영 임금을 한 칸씩 되돌린다
 * - 풂 (TUNE.treasuryHighWeeks 주치 초과, 줄지 않았다): 세금을 내린다.
 * - 기술을 다 연 왕국: 풂 조건에서 임금 지수가 1 이하면 국영 임금을 TUNE.doneWageMax 단계까지 올리고,
 *   임금 지수가 1을 넘으면 보통(3)으로 되돌린다. 그 밖에는 국영 임금을 보통 위로 올리지 않는다
 * - 행정청 일손 (wt-wagelag A2, 오버홀 07 A4): 행정청과 건축사무소 충원율 중 낮은 쪽이 ADMIN_STAFFED 아래인 동안 국영 임금을 내리지 않고,
 *   그 점검에서는 다른 손잡이보다 먼저 국영 임금을 한 칸 올린다 (5까지). 행정청 일꾼은 국영 임금을 받으므로, 국고가 조일 때 임금을 깎으면 징수율이 더 떨어진다.
 *   (징수율 하한 aiAdminFloor 를 보던 갈래 aiAdminWage 1 과 끄는 갈래 0 은 2026-11-02 wt-simplify 1-E, 하한 자체는 1-G 에서 지웠다)
 * - 복지 (cutWelfare·raiseWelfare): 조임에서는 복지를 가장 먼저 줄인다 (단계를 1까지, 빚이 있으면 그다음 복지법을 끈다). 조이지 않는데 국고가 줄며
 *   TUNE.welfareWeeks 의 절반 주치 아래면 복지 단계를 내린다. 다른 손잡이를 움직이지 않은 점검에서는 복지를 켜거나 올린다 (raiseWelfare)
 */
export function adjustBudget(w: World, c: Company) {
  const k = w.kingdoms.find((x) => x.governmentId === c.id);
  if (!k || w.tick % (TICKS_PER_WEEK * 4) !== 0) return;
  const net = c.cash - c.debt;
  const losing = k.netLast != null && net < k.netLast;
  k.netLast = net;
  const b = k.budget;
  let step: [BudgetItem, number] | null = null;
  // 기술을 다 연 왕국: 국영 임금을 보통 위로 TUNE.doneWageMax 단계까지 올릴 수 있다 (임금 지수 1 이하, 국고 넉넉할 때)
  const done = !c.research.current && researchableTechs(c).length === 0;
  // 행정청·건축사무소 충원율 중 낮은 쪽이 ADMIN_STAFFED 아래면 국영 임금을 내리지 않고(cut = false) 먼저 한 칸 올린다
  const guard = Math.min(adminStaffing(w, c), officeStaffing(w, c)) < ADMIN_STAFFED;
  const cut = !guard;
  if (guard && b.wages < BUDGET_STEPS) {
    step = ['wages', b.wages + 1];
  } else if (treasuryTight(w, c, k)) {
    if (losing && !cutWelfare(w, c, k)) {
      if (b.wages > 3 && cut) step = ['wages', b.wages - 1];
      else if (b.tax < BUDGET_STEPS) step = ['tax', b.tax + 1];
      else if (b.wages > 1 && cut) step = ['wages', b.wages - 1];
      else if (c.debt > 0) shrinkSchools(w, c);
    }
  } else if (!losing) {
    const rich = treasuryRich(w, c, k);
    if (b.wages > 3 && (k.wageIndex ?? 1) > 1 && cut) step = ['wages', b.wages - 1];
    else if (b.wages < 3) step = ['wages', b.wages + 1];
    else if (done && rich && b.wages < TUNE.doneWageMax && (k.wageIndex ?? 1) <= 1) step = ['wages', b.wages + 1];
    else if (rich && b.tax > 1) step = ['tax', b.tax - 1];
    else raiseWelfare(w, c, k);
  } else if (k.welfareLaw !== 'none' && b.welfare > 1 && c.cash < (TUNE.welfareWeeks / 2) * (k.expenseEma ?? 0)) {
    // 조이지는 않지만 국고가 줄며 복지 기준의 절반 주치 아래: 복지를 한 칸 내린다
    step = ['welfare', b.welfare - 1];
  }
  if (step) applyCommand(w, c.id, { type: 'setBudget', item: step[0], value: step[1] });
}

/** 복지를 받을 수 있는 법 (끄기 'none' 제외) */
const WELFARE_ON: WelfareLaw[] = ['poor', 'wage', 'universal'];

/** 조임: 바뀌는 중인 복지법을 거두고, 복지 단계를 1까지 내리고, 빚이 있으면 복지법을 끈다. 무엇을 했으면 true */
function cutWelfare(w: World, c: Company, k: Kingdom): boolean {
  const pending = k.lawChange?.welfare;
  if (pending && pending.to !== 'none') { applyCommand(w, c.id, { type: 'setWelfareLaw', law: k.welfareLaw }); return true; }
  if (k.welfareLaw === 'none') return false;
  if (k.budget.welfare > 1) { applyCommand(w, c.id, { type: 'setBudget', item: 'welfare', value: k.budget.welfare - 1 }); return true; }
  // 복지법은 빚을 질 때만 끈다 (지출 몇 주치가 모자란 것만으로 끄면 180일 전환 동안 다시 켜고 끄기를 되풀이한다)
  if (!pending && c.debt > 0) { applyCommand(w, c.id, { type: 'setWelfareLaw', law: 'none' }); return true; }
  return false;
}

/** 복지법을 바꾸는 기준: 다른 법이 모자란 사람을 이 배수 넘게 더 돕고, 마지막으로 바꾼 지 WELFARE_COOLDOWN 틱이 지났을 때 */
export const WELFARE_SWITCH = 1.5;
export const WELFARE_COOLDOWN = 2 * TICKS_PER_YEAR;

/**
 * 복지 켜기·올리기 (AI 왕실, 다른 손잡이를 움직이지 않은 점검에서). 감당 = 국고 ≥ (복지를 뺀 주간 국정 지출 + 그 법·단계의 주간 복지 예상액) × TUNE.welfareWeeks.
 * 법마다 감당할 수 있는 가장 높은 단계에서 목표 소득에 모자란 사람(모자란 비율로 가중)을 세어 가장 많은 법을 고른다.
 * - 복지법이 없으면: 가장 나은 법으로 바꾸기 시작하고 복지 단계를 1로 둔다 (켜진 뒤 한 칸씩 올린다)
 * - 복지법이 있으면: 마지막으로 바꾼 지 WELFARE_COOLDOWN 이 지났고 다른 법이 지금 법의 WELFARE_SWITCH 배를 넘게 돕는다면 그 법으로 바꾼다.
 *   아니면 다음 단계를 감당할 수 있고 그 단계에 모자란 사람이 있으면 한 칸 올린다
 */
function raiseWelfare(w: World, c: Company, k: Kingdom) {
  if (k.lawChange?.welfare) return;
  const paid = k.lastBudget?.welfare ?? 0;
  const base = Math.max(0, (k.expenseEma ?? 0) - paid);
  const afford = (law: WelfareLaw, s: number) => c.cash >= TUNE.welfareWeeks * (base + welfareWeekly(k, law, s));
  const best = (law: WelfareLaw) => {
    for (let s = BUDGET_STEPS; s >= 1; s--) if (afford(law, s)) return { s, v: welfareShortOf(k, law, s) };
    return { s: 0, v: 0 };
  };
  let pick: WelfareLaw | null = null, top = 0;
  for (const law of WELFARE_ON) { const x = best(law); if (x.v > top) { top = x.v; pick = law; } }
  if (k.welfareLaw === 'none') {
    if (!pick) return;
    applyCommand(w, c.id, { type: 'setWelfareLaw', law: pick });
    if (k.budget.welfare !== 1) applyCommand(w, c.id, { type: 'setBudget', item: 'welfare', value: 1 });
    return;
  }
  const cooled = k.welfareTick == null || w.tick - k.welfareTick >= WELFARE_COOLDOWN;
  if (cooled && pick && pick !== k.welfareLaw && top > best(k.welfareLaw).v * WELFARE_SWITCH) {
    applyCommand(w, c.id, { type: 'setWelfareLaw', law: pick });
    return;
  }
  const next = k.budget.welfare + 1;
  if (next <= BUDGET_STEPS && afford(k.welfareLaw, next) && welfareShortOf(k, k.welfareLaw, next) > 0) {
    applyCommand(w, c.id, { type: 'setBudget', item: 'welfare', value: next });
  }
}

/** 사다리를 다 쓰고도 빚을 지며 줄 때: 가장 큰 학교를 왕실 학교 전체 레벨의 1/4(최소 1)만큼 철거 대기에 올린다 */
function shrinkSchools(w: World, c: Company) {
  const list = w.buildings.filter((b) => b.companyId === c.id && getMethod(b.typeId, b.methodId).seats && !w.constructions.some((k) => k.targetBuildingId === b.id));
  const left = (b: Building) => b.level - (b.shrinking ?? 0);
  const total = list.reduce((a, b) => a + left(b), 0);
  const big = list.reduce<Building | null>((x, b) => (!x || left(b) > left(x) ? b : x), null);
  const n = Math.min(Math.max(1, Math.round(total * 0.25)), big ? left(big) : 0);
  // 손익이 나아 보여도 취소하지 않는다 (reviewLevels 는 swap 표시가 붙은 철거를 되돌리지 않는다)
  if (big && n > 0 && !applyCommand(w, c.id, { type: 'demolish', buildingId: big.id, levels: n })) { big.swap = true; noteDemolish(w, big); aiTrace.on?.(w, c, 'schoolShrink', big.typeId, big.methodId, -n, undefined, big.regionId); }
}

/** 세법을 바꾸는 기준: 다른 세법의 예상 세입이 지금의 이 배수를 넘을 때, 마지막으로 바꾼 지 LAW_COOLDOWN 틱이 지났을 때 */
export const LAW_SWITCH = 1.2;
export const LAW_COOLDOWN = TICKS_PER_YEAR;

/** 왕국에서 소작농을 뺀 1인당 하루 소득 (incomeEma 합 ÷ 인원 합) */
export function perCapitaIncome(w: World, kingdomId: number): number {
  let inc = 0, n = 0;
  for (const p of w.pops) {
    if (p.prof === 'peasant' || p.size <= 0 || regionById(w, p.regionId).kingdomId !== kingdomId) continue;
    inc += Math.max(0, p.incomeEma); n += p.size;
  }
  return n > 0 ? inc / n : 0;
}

/** 세법 (AI 왕국, 4주마다): 지금 세금 수준으로 두 세법이 걷을 세금(lawRevenue)을 비교해 더 걷히는 쪽으로 바꾼다 */
export function chooseTaxLaw(w: World, c: Company) {
  const k = w.kingdoms.find((x) => x.governmentId === c.id);
  if (!k || w.tick % (TICKS_PER_WEEK * 4) !== 0) return;
  // 바꾸기가 끝날 때 실패했으면 LAW_COOLDOWN 동안 그 법은 다시 시작하지 않는다
  const failed = (kind: 'tax' | 'invest') => k.lawFail?.[kind] != null && w.tick - k.lawFail[kind]! < LAW_COOLDOWN;
  const st = policyStatus(w, k.id);
  // 기술로 열리고 조건이 맞는 세법 중 예상 세입이 가장 큰 것이 지금의 LAW_SWITCH 배를 넘으면 바꾸기 시작한다
  if (!k.lawChange?.tax && !(k.lawTick != null && w.tick - k.lawTick < LAW_COOLDOWN) && !failed('tax')) {
    // TUNE.pollTaxIncomeCap: 인두세가 1인당 소득의 그 비율을 넘는 세법은 고르지 않고, 지금 그 세법이면 세입을 0으로 본다 (저축에서 걷히지 않게)
    const tooHeavy = (law: TaxLaw) => TUNE.pollTaxIncomeCap > 0 && taxRates(k, law).poll > TUNE.pollTaxIncomeCap * perCapitaIncome(w, k.id);
    let best: TaxLaw = k.taxLaw, top = tooHeavy(k.taxLaw) ? 0 : lawRevenue(w, k, k.taxLaw) * LAW_SWITCH;
    for (const o of st.tax.options) {
      if (!o.eligible || o.id === k.taxLaw || tooHeavy(o.id)) continue;
      const v = lawRevenue(w, k, o.id);
      if (v > top) { top = v; best = o.id; }
    }
    if (best !== k.taxLaw) applyCommand(w, c.id, { type: 'setTaxLaw', law: best });
  }
  // 투자법: 열리고 조건이 맞으면 한 칸씩 넓힌다 (지분을 살 사람이 늘어 금융가가 커진다)
  if (!k.lawChange?.invest && !failed('invest')) {
    const next = INVEST_LAWS[INVEST_LAWS.indexOf(k.investLaw) + 1];
    if (next && st.invest.options.find((o) => o.id === next)?.eligible) applyCommand(w, c.id, { type: 'setInvestLaw', law: next });
  }
}

/** 지역 학교 자리: 학교 레벨(공사 중 포함) × 방식의 자리. 가동률과 무관하게 지은 만큼 센다 */
export function schoolSeats(w: World, regionId: number): number {
  let n = 0;
  for (const b of w.buildings) if (b.regionId === regionId) n += b.level * (getMethod(b.typeId, b.methodId).seats ?? 0);
  for (const k of w.constructions) if (k.regionId === regionId) n += (k.levels ?? 1) * (getMethod(k.typeId, k.methodId).seats ?? 0);
  return n;
}

/** 학교 판단 재료 (틱마다 한 번 센다): 지역마다 필요한 자리, 왕국 숙련 일자리 부족 */
interface SchoolNeed { tick: number; seats: Map<number, number>; shortage: Map<number, number> }
const schoolNeedCache = new WeakMap<World, SchoolNeed>();
/** 학교가 자격을 주는 직종 */
const LETTERED: Skill[] = ['skilled', 'expert'];
/** 모자란 졸업자를 이 햇수 안에 채울 만큼 짓는다 */
const SCHOOL_HORIZON = 5;

/**
 * 필요한 자리: 왕국 기술자·전문가 일자리(공사 중 포함) × TUNE.schoolTarget 을 둘 졸업자 수로 보고, 지역마다 노동 인구 몫만큼 나눈다.
 * 지금 졸업자에서 SCHOOL_HORIZON 해의 세대교체를 뺀 것이 그보다 적으면, 그 차이를 그동안 졸업시킬 정원이 필요하다.
 * 왕국 숙련 부족 0..1 = 기술자·전문가 빈자리 ÷ 그 자리 전체 (민간 건물의 배당 자리는 빼고)
 */
function schoolNeed(w: World): SchoolNeed {
  const hit = schoolNeedCache.get(w);
  if (hit && hit.tick === w.tick) return hit;
  const kingdomOf = new Map(w.regions.map((r) => [r.id, r.kingdomId] as const));
  const jobs = new Map<number, { skilled: number; expert: number; vacant: number; people: number }>(w.kingdoms.map((k) => [k.id, { skilled: 0, expert: 0, vacant: 0, people: 0 }]));
  for (const b of w.buildings) {
    const k = jobs.get(kingdomOf.get(b.regionId) ?? -1);
    if (!k) continue;
    for (const s of LETTERED) {
      if (paysShare(b, s)) continue;
      const n = slots(b, s);
      if (!(n > 0)) continue;
      k[s as 'skilled' | 'expert'] += n;
      k.vacant += Math.max(0, n - b.employed[s]);
    }
  }
  const shortage = new Map<number, number>();
  for (const [id, k] of jobs) { const n = k.skilled + k.expert; shortage.set(id, n > 0 ? k.vacant / n : 0); }
  for (const x of w.constructions) {
    const k = jobs.get(kingdomOf.get(x.regionId) ?? -1);
    if (!k) continue;
    const m = getMethod(x.typeId, x.methodId);
    for (const s of LETTERED) k[s as 'skilled' | 'expert'] += (m.workers[s] ?? 0) * (x.levels ?? 1);
  }
  const now = schooling(w), seats = new Map<number, number>();
  for (const [id, s] of now) { const k = jobs.get(kingdomOf.get(id) ?? -1); if (k) k.people += s.workforce; }
  const keep = 1 - GENERATION_LOSS * SCHOOL_HORIZON;
  for (const [id, s] of now) {
    const k = jobs.get(kingdomOf.get(id) ?? -1);
    if (!k || !(k.people > 0)) { seats.set(id, 0); continue; }
    const part = (s.workforce / k.people) * TUNE.schoolTarget;
    const basic = ((k.skilled + k.expert) * part - s.basic * keep) * BASIC_YEARS / (BASIC_SEAT_SHARE * WORKFORCE_RATIO * SCHOOL_HORIZON);
    const higher = (k.expert * part - s.higher * keep) * HIGHER_YEARS / ((1 - BASIC_SEAT_SHARE) * WORKFORCE_RATIO * SCHOOL_HORIZON);
    seats.set(id, Math.max(0, basic, higher));
  }
  const out = { tick: w.tick, seats, shortage };
  schoolNeedCache.set(w, out);
  return out;
}
const schoolWanted = (w: World, r: Region): number => schoolNeed(w).seats.get(r.id) ?? 0;

/** 학교 자리 1개의 하루 가치 (AI 왕실) = TUNE.schoolValue × (1 + 왕국 숙련 부족) */
function seatValue(w: World, r: Region): number {
  return TUNE.schoolValue * (1 + (schoolNeed(w).shortage.get(r.kingdomId) ?? 0));
}

/**
 * 학교 levels 레벨(방식 m)의 하루 손익 (AI 판단용) = 공익 − 인건비.
 * 공익 = 목표 자리(schoolWanted)까지 모자란 자리 중 이 레벨이 채우는 자리 × seatValue. others: 이 레벨을 뺀 지역 자리.
 * 학교는 늘 다 가동하므로 인건비는 레벨 전부다 (valueMethod 처럼 가동률을 고르지 않는다)
 */
export function schoolValuation(w: World, c: Company, r: Region, m: MethodDef, levels: number, others: number): { wageCost: number; profit: number } {
  const add = levels * (m.seats ?? 0);
  const benefit = Math.min(add, Math.max(0, schoolWanted(w, r) - others)) * seatValue(w, r);
  const wageCost = wageCostOf(m, c.stateWages ?? c.wages, c.state) * levels;
  return { wageCost, profit: benefit - wageCost };
}

/** 연구 고르기 (AI 왕실): 진행 중인 연구가 없으면 늘 하나 고른다 (연구는 돈이 들지 않는다) */
export function planResearch(w: World, c: Company, o: Outlook) {
  const r = c.research;
  if (!r.current) {
    const direct = new Map(Object.keys(TECH_BY_ID).map((id) => [id, techValue(w, o, c, id)] as const));
    if (w.config.atlasTiers && !r.known.includes('navigation')) {
      for (const port of ownRegions(w,c)) {
        if (!port.tradeLinks?.port) continue;
        const post = w.buildings.find(b => b.regionId === port.id && b.typeId === TRADING_POST);
        if (post) direct.set('navigation', (direct.get('navigation') ?? 0) + Math.max(0, freightSurplus(w,port,post,'harbor')));
      }
    }
    // 학교를 여는 기술: 자기 왕국에서 목표 자리(schoolWanted)까지 모자란 자리의 가치 (seatValue)
    let uncovered = 0;
    for (const reg of ownRegions(w, c)) uncovered += Math.max(0, schoolWanted(w, reg) - schoolSeats(w, reg.id)) * seatValue(w, reg);
    for (const t of BUILDING_TYPES) for (const m of t.methods) if (m.seats && m.tech) direct.set(m.tech, (direct.get(m.tech) ?? 0) + uncovered);
    const memo = new Map<string, number>();
    const deep = (id: string): number => {
      if (memo.has(id)) return memo.get(id)!;
      memo.set(id, 0);
      let v = direct.get(id) ?? 0;
      for (const t of Object.values(TECH_BY_ID)) if (t.requires.includes(id)) v = Math.max(v, deep(t.id) * 0.5);
      memo.set(id, v);
      return v;
    };
    // 점수 흔들기는 (회사, 기술, 주) 키의 AI 난수 (rng/aiRand.ts: 다른 명령이 난수를 밀지 않는다), 폭 1 ± AI_JITTER
    const ranked = researchableTechs(c).map((id) => ({ id, s: ((deep(id) + 1) / TECH_BY_ID[id].cost) * (1 - AI_JITTER + aiRand(w, 'research', keyCompany(c.id), keyStr(id), keyWeek(w.tick)) * 2 * AI_JITTER) })).sort((a, b) => b.s - a.s);
    if (ranked.length) applyCommand(w, c.id, { type: 'setResearch', techId: ranked[0].id });
  }
}

/** 왕국 사무소 레벨 합 (철거 대기 뺌) */
function officeLevels(w: World, c: Company): number {
  let n = 0;
  for (const x of officesOf(w, builderOf(w, c))) n += x.level - (x.shrinking ?? 0);
  return n;
}

/** 건축사무소가 남기는 하루 포인트: 지금 능력 − 공사에 실제로 쓰인 양(buildUsed) − 이미 철거 대기에 오른 레벨의 몫 */
function officeSpare(w: World, c: Company, pointsPerDay: number): number {
  let pending = 0;
  const builder = builderOf(w, c);
  for (const x of officesOf(w, builder)) if (x.shrinking) pending += getMethod(x.typeId, x.methodId).construction! * x.shrinking * x.utilization * efficiency(x);
  return pointsPerDay - (builder.buildUsed ?? 0) - pending;
}

/** 건축사무소의 빈 레벨: 일하는 사람이 없는 레벨 수 (맡은 공사가 없어 인부를 해산한 사무소는 0) */
function officeEmpty(b: Building): number {
  return b.idle ? 0 : Math.floor(b.level * (1 - b.last.staffing) + 1e-9);
}

/**
 * 내 건물 마지막 1레벨의 장기 하루 손익: 짓기 판단(valueMethod)과 같은 계산이고, 이미 도는 레벨이라 전망에 더하지 않는다.
 * 건축사무소는 손익 대신 포인트 사용량과 일손으로 본다: 빈 레벨이 있거나 그 레벨을 빼도 쓰던 포인트를 다 낼 수 있으면 −1,
 * 아니면 +1 (마지막 1레벨은 남긴다)
 */
export function levelValue(w: World, c: Company, o: Outlook, b: Building, pointsPerDay: number): number {
  const m = getMethod(b.typeId, b.methodId);
  if (m.construction) {
    const perLevel = m.construction * b.utilization * efficiency(b);
    if (pointsPerDay - perLevel <= 0) return 1;
    return officeEmpty(b) >= 1 || officeSpare(w, c, pointsPerDay) > perLevel ? -1 : 1;
  }
  const r = regionById(w, b.regionId);
  if (m.seats) return schoolValuation(w, c, r, m, 1, schoolSeats(w, r.id) - m.seats).profit;
  // 무역소: 이 건물 전체 손익 − 한 레벨 적을 때의 손익
  if (b.typeId === TRADING_POST) return tradeValuation(w, c, r, m, b.level, b).profit - tradeValuation(w, c, r, m, b.level - 1, b).profit;
  // TUNE.aiAdminValue: 왕실 행정청은 마지막 한 칸이 아니라 평균으로 본다
  if (TUNE.aiAdminValue && c.state && m.taxCapacity) return adminAverage(w, c, o, b, r, m);
  return valueMethod(w, o, r, c, b.typeId, m, 1, true).profit;
}

/**
 * TUNE.aiAdminValue ≥ 1 (이슈 #4, wt-admin4): 왕실 행정청 1레벨의 평균 하루 손익 = 행정청 전체가 걷는 세금 ÷ 왕국 징세 한도 × 이 방식 1레벨 한도 − 1레벨 비용.
 * 걷는 세금 = 걷을 세금(taxOwed, 징수율 전) × 징수율. 한도가 0 이면 곡선의 첫 기울기(1 ÷ 인구)로 본다. 비용 = 짓기 판단과 같은 인건비 + 원료비 (valueMethod, 1레벨).
 * 마지막 한 칸(징수율 곡선의 끝 기울기)으로 보면 세금 수준을 내리거나 세금 기반이 줄 때 한 칸씩 계속 마이너스가 되어 행정청이 0 까지 줄었다.
 * 2 = 걷을 세금을 보통 세금 수준(3단계, 배율 1)으로 환산한다 (taxOwed ÷ 지금 세금 수준 배율)
 */
function adminAverage(w: World, c: Company, o: Outlook, b: Building, r: Region, m: MethodDef): number {
  const k = kingdomById(w, r.kingdomId);
  const v = valueMethod(w, o, r, c, b.typeId, m, 1, true);
  const cost = (v.wageCost + v.inputCost) / v.utilization;
  const n = k.taxDue ?? 0, cap = k.taxCapacity ?? 0;
  if (!(n > 0)) return -cost;
  const perCap = cap > 1e-9 ? collectionRatio(cap, n) / cap : 1 / n;
  const owed = (k.taxOwed ?? 0) / (TUNE.aiAdminValue >= 2 ? Math.max(1e-9, budgetMult(k, 'tax')) : 1);
  return owed * perCap * m.taxCapacity! * TUNE.adminScale * (1 + regionPerk(b.regionId, b.typeId, w)) - cost;
}

/** 왕실 행정청 레벨 (철거 대기 뺀 것, TUNE.aiAdminValue: 마지막 레벨은 남긴다) */
function adminLevels(w: World, c: Company): number {
  let n = 0;
  for (const x of w.buildings) if (x.companyId === c.id && getMethod(x.typeId, x.methodId).taxCapacity) n += x.level - (x.shrinking ?? 0);
  return n;
}

/**
 * 철거 판단 (짓기와 같은 주, 같은 전망): 마지막 레벨 손익이 TUNE.shrinkWeeks 주(무역소는 TUNE.tradeShrinkWeeks 주) 연속 마이너스면 레벨의 1/4(최소 1)을 철거 대기에 올린다.
 * TUNE.aiAdminValue: 왕실 행정청은 마지막 한 칸 대신 평균 손익(adminAverage)으로 보고, 왕국의 마지막 행정청 레벨은 남긴다.
 * 건물이 적자를 유보 자산으로 메우는 동안은 세지 않는다 (유보 자산이 바닥나야 센다).
 * 건축사무소는 TUNE.officeShrinkWeeks 주를 보고, 그동안 한 번도 사람이 차지 않은 레벨(일하던 주의 최고 충원율 staffPeak 로 센다)과
 * 남는 포인트 몫(많아야 1/4) 중 큰 쪽을 헌다. 쉬다가 다시 뽑는 중이라 비어 있는 레벨은 헐지 않는다. 왕국의 마지막 사무소 레벨은 남긴다.
 * 손실 때문에 헐리는 중인 건물이 다시 이익을 내면 철거를 취소한다. 증설 공사 중인 건물은 보지 않는다
 */
export function reviewLevels(w: World, c: Company, o: Outlook, pointsPerDay: number) {
  for (const b of w.buildings) {
    if (b.companyId !== c.id || BUILDING_BY_ID[b.typeId].auto) continue;
    // 생산 건물은 유보 자산으로 늘리고 줄인다 (reserveLevels)
    if (reserveRuled(b) || managedFreight(w,b)) continue;
    if (b.typeId === TRADING_POST && b.level === 1 &&
      (w.constructions.some(k => k.funders?.[b.id]) || w.buildings.some(x => x.owners?.[b.id]))) continue;
    if (w.constructions.some((k) => k.targetBuildingId === b.id)) { b.negWeeks = 0; clearPeak(b); continue; }
    const v = levelValue(w, c, o, b, pointsPerDay);
    if (b.shrinking) {
      if (v > 0 && !b.swap) b.shrinking = 0;
      clearPeak(b);
      continue;
    }
    b.swap = false;
    // 적자를 유보 자산으로 메우는 동안은 철거 주 수를 세지 않는다
    const covered = b.profitEma < 0 && !!b.reserve;
    b.negWeeks = v < 0 && !covered ? (b.negWeeks ?? 0) + 1 : 0;
    const m = getMethod(b.typeId, b.methodId);
    if (!m.construction) {
      if (b.negWeeks >= (b.typeId === TRADING_POST ? TUNE.tradeShrinkWeeks : TUNE.shrinkWeeks)) {
        let n = Math.max(1, Math.round(b.level * 0.25));
        // TUNE.aiAdminValue: 왕국의 마지막 행정청 레벨은 남긴다 (세법이 바뀌어 세금 기반이 돌아올 때 0 에서 다시 짓지 않게)
        if (TUNE.aiAdminValue && c.state && m.taxCapacity) n = Math.min(n, adminLevels(w, c) - 1);
        if (n >= 1 && !applyCommand(w, c.id, { type: 'demolish', buildingId: b.id, levels: n })) { noteDemolish(w, b); aiTrace.on?.(w, c, 'shrink', b.typeId, b.methodId, -n, undefined, b.regionId); }
        b.negWeeks = 0;
      }
      continue;
    }
    if (b.negWeeks === 0) clearPeak(b);
    else if (!b.idle) b.staffPeak = Math.max(b.staffPeak ?? 0, b.last.staffing);
    if (b.negWeeks >= TUNE.officeShrinkWeeks) {
      const quarter = Math.max(1, Math.round(b.level * 0.25));
      const spare = Math.min(quarter, Math.floor(officeSpare(w, c, pointsPerDay) / (m.construction * b.utilization * efficiency(b))));
      const empty = b.staffPeak == null ? 0 : Math.floor(b.level * (1 - b.staffPeak) + 1e-9);
      const n = Math.min(Math.max(empty, spare), officeLevels(w, c) - 1);
      if (n >= 1 && !applyCommand(w, c.id, { type: 'demolish', buildingId: b.id, levels: n })) { noteDemolish(w, b); aiTrace.on?.(w, c, 'officeShrink', b.typeId, b.methodId, -n, undefined, b.regionId); }
      b.negWeeks = 0;
      clearPeak(b);
    }
  }
}
