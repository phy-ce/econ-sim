import { BUILDING_BY_ID, GOODS, TICKS_PER_WEEK, TICKS_PER_YEAR, TRADING_POST, TUNE, getMethod, tradeReserveOf } from './data';
import { wageCostOf, availableMethods, companyById, estimateMethod, isGovernment, regionById, wagesAt, sellsShares } from './economy';
import { paysDividend, paysShare } from './ownership';
import { withEstimateCache, constructionEstimate } from './construction';
import { investInFreight, managedFreight } from './tradingPosts';
import { applyCommand } from './commands';
import { funderWeight, ownerBuildings, treasuryFree } from './owners';
import { privatizeLevel } from './production';
import { longRunWages, marketOutlook } from './outlook';
import type { Outlook } from './outlook';
import { STAFFING_HORIZON, labourPool, laborAvailability, takeFromPool } from './staffing';
import { workforce } from './pops';
import { SKILLS } from './types';
import type { Building, Company, GoodId, MethodDef, Region, World } from './types';
import { crownPioneerPremium, adjustPremium, adjustStatePremium, adjustBudget, chooseTaxLaw, schoolSeats, schoolValuation, planResearch } from './aiPolicy';
import { planConstruction, countHotPrices, clearWeeks, switchMethod } from './aiBuild';

export { STAFFING_HORIZON, laborAvailability } from './staffing';

// AI: 국영과 민간이 같은 판단을 쓴다. 다른 점은 자금원(국고 / 저택·금융가 금고)과 자기 왕국 땅에만 짓는다는 것뿐이다.

/** 건설 판단 기준: 연간 이윤 / 공사비 (5년 안에 회수) */
export const MIN_ROI = () => TUNE.minRoi;
export const SWITCH_COOLDOWN = TICKS_PER_WEEK * 3;
/** 방식 고르기: 투입재마다 대륙 공급(이동평균)이 필요의 이 비율 미만이면 그 방식을 고르지 않는다 (근거 없음) */
export const INPUT_SUPPLY_MIN = 0.5;
/** 무역소 방식 바꾸기: 새 방식의 하루 손익이 지금보다 이 비율 넘게 커야 바꾼다 */
const SWITCH_MARGIN = 0.05;
/** 생산 방식 바꾸기: 레벨당 하루 손익이 지금보다 이 비율 + SWITCH_FLOOR 넘게 커야 바꾼다 (근거 없음, DESIGN 11장) */
export const SWITCH_GAIN = 0.05, SWITCH_FLOOR = 0.01;
/** 행정청 방식 바꾸기: 한도 × 원료 충족이 지금보다 이 비율 넘게 커야 바꾼다 */
export const ADMIN_SWITCH_GAIN = 0.1;
/** 공사 하나의 레벨 수 후보 (큰 것부터). 1레벨이 일꾼 500명이 되어(2026-10-22) 1,000명 시절 [5, 2, 1]의 두 배 (1은 남는 땅 한 칸용) */
export const CHUNKS = [10, 4, 2, 1];
/** 사무소를 한 번에 늘리는 레벨: 지금 사무소의 1/4 (최소 4, 1,000명 시절 2의 두 배) */
export const OFFICE_BLOCK = 4;
export const OFFICE_GROWTH = 0.25;
/** TUNE.aiMixedMethods: 옆에 새 방식으로 짓는 건물의 공사 하나 레벨 상한 (계획: 1~2레벨) */
export const MIXED_LEVELS = 2;
/** 짓기 기준: 공사 기간 안에 일자리의 이 비율 이상을 채울 사람이 있어야 한다 (건축사무소는 대신 채울 수 있는 레벨 수 officeStaffable 을 본다) */
export const MIN_STAFFING = () => TUNE.minStaffing;
/** 새 건물이 사람을 뽑는 주 수: 유보 철거가 이 동안의 적자를 세지 않는다. 넘침 퇴출도 쓰고, 방식을 막 바꾼 건물의 굶음 판단도 이 주 수를 쓴다 (TUNE.aiLatentInput) */
export const RAMP_WEEKS = 8;

/**
 * 진단용 (cli/builddiag.ts): AI가 공사를 넣고(levels > 0), 헐고(< 0), 방식을 바꿀 때 그 길(path)과 함께 부른다.
 * path: pick 보통 후보, govInputs 왕실 원료 확보, office 건축사무소, shrink 철거, swap 땅 바꾸기 철거, switchIn·switchOut 방식 바꾸기,
 * reserve 유보 자산이 찬 건물 증설, reserveShrink 유보 자산이 바닥난 적자 건물 철거, trial 새 투자 1레벨, latentTrial 잠재 수요 새 투자 (reserveLevels·planTrials),
 * officeShrink 건축사무소 철거, schoolShrink 빚 때문에 학교 철거.
 * 철거 길은 모두 regionId 를 넘긴다 (cli/churndiag.ts 가 철거 원인을 건물에 붙인다).
 * 시뮬레이션 상태를 바꾸지 않는다 (비어 있으면 아무것도 하지 않는다)
 */
export const aiTrace: { on?: (w: World, c: Company, path: string, typeId: string, methodId: string, levels: number, o?: Outlook, regionId?: number) => void } = {};

export function runAi(w: World) {
  if (!w.config.ai) return;
  countHotPrices(w);
  const outlook = marketOutlook(w);
  investInFreight(w);
  // 이번 주 방식 바꾸기가 함께 쓰는 일손 곳간 (지역, 직종): 한 건물이 바꾸며 더 뽑을 사람을 빼 두어, 같은 사람을 여러 건물이 세지 않는다
  const switchPools = new Map<string, number>();
  for (const c of w.companies) {
    if (c.isPlayer) continue;
    // 왕실은 세법과 정책 단계(정부 건물의 국영 임금 포함)를 정한다. 생산 건물 임금은 민간과 왕실 모두 지역 시장 임금이고, 웃돈은 민간 adjustPremium, 왕실 crownPioneerPremium 이 얹는다
    if (c.state) { chooseTaxLaw(w, c); adjustBudget(w, c); }
    // TUNE.aiStatePremium: 왕실은 정부 건물 일손이 모자라는 지역에 국영 임금 웃돈을 얹는다 (adjustStatePremium)
    if (c.state && TUNE.aiStatePremium) adjustStatePremium(w, c);
    // 임금은 지역 시장 임금이 정한다 (labor.ts updateMarketWages). AI 는 자리(증설·철거)만 정한다. 가동률은 건물이 정한다 (production.ts adjustOutput).
    // 민간 상회는 사람이 빠지는 지역에 웃돈을 얹는다 (adjustPremium)
    if (!c.state) adjustPremium(w, c);
    else if (TUNE.aiLatentInput >= 2 && !c.isPlayer) crownPioneerPremium(w, c);
    manageBuildings(w, c, outlook, switchPools);
    if (c.state) planResearch(w, c, outlook);
    withEstimateCache(() => planConstruction(w, c, outlook));
  }
  withEstimateCache(() => buyLevels(w));
}

/**
 * 민영화 레벨 사기 (저택·금융가 AI, 매주): 민영화가 켜진 왕실 건물마다 1레벨까지 판다.
 * 레벨 값 = max(공사비 × 0.5, 공사비 + 그 레벨의 1년 이익) (적자면 공사비보다 싸고, 반값 아래로는 내려가지 않는다).
 * 사는 조건: 금고(약정 뺀 돈) ≥ 값 × TUNE.privatizeMargin, 값 ÷ 1년 이익 ≤ TUNE.privatizePayback 년.
 * 사는 곳은 마음(funderWeight: 같은 지역, 좋아하는 종류)이 큰 곳부터. 한 소유 건물은 한 주에 1레벨만 산다
 */
export function privatizePrice(w: World, gov: Company, b: Building): { price: number; yearProfit: number } {
  const cost = constructionEstimate(w, gov, b.typeId).cost;
  const yearProfit = b.level > 0 ? (b.profitEma * TICKS_PER_YEAR) / b.level : 0;
  return { price: Math.max(cost * 0.5, cost + yearProfit), yearProfit };
}

function buyLevels(w: World) {
  const bought = new Set<number>();
  for (const k of w.kingdoms) {
    const gov = companyById(w, k.governmentId);
    if (!gov) continue;
    const forSale = w.buildings.filter((b) => b.companyId === gov.id && b.privatize && b.level >= 1 && !b.shrinking && sellsShares(b.typeId)
      && !w.constructions.some((x) => x.targetBuildingId === b.id));
    if (forSale.length === 0) continue;
    const owners = ownerBuildings(w, k.id);
    for (const b of forSale) {
      const { price, yearProfit } = privatizePrice(w, gov, b);
      if (!Number.isFinite(price) || price <= 0 || yearProfit <= 0 || price / yearProfit > TUNE.privatizePayback) continue;
      const buyer = owners.filter((o) => !bought.has(o.id)).map((o) => ({ o, free: treasuryFree(w, o), wt: funderWeight(o, b.regionId, b.typeId) }))
        .filter((x) => x.free >= price * TUNE.privatizeMargin).sort((a, c) => c.wt - a.wt || c.free - a.free || a.o.id - c.o.id)[0];
      if (!buyer) continue;
      bought.add(buyer.o.id);
      privatizeLevel(w, b, buyer.o, price);
    }
  }
}

export const ownRegions = (w: World, c: Company) => w.regions.filter((r) => r.kingdomId === c.kingdomId);

/**
 * 이 지역에 건축사무소(방식 m)를 몇 레벨 더 채울 수 있는가 (직종별로 가장 작은 값, 소수).
 * 사람 = labourPool + 지금 자리보다 국영 임금(stateWages)이 TUNE.switchPremium 배 넘게 높은 같은 직종 재직자 중 공사 기간 안에 옮겨 오는 몫
 * (노동시장 laborMarket 의 이직 규칙과 같다). 여기서 그 지역 왕실 사무소의 빈자리(쉬며 해산한 사무소도 다시 뽑을 자리)를 뺀다
 */
export function officeStaffable(w: World, c: Company, r: Region, m: MethodDef, byId: Map<number, Building>): number {
  const reach = Math.min(1, TUNE.switchRate * STAFFING_HORIZON);
  // 사무소가 주는 임금: 왕실은 그 지역 국영 임금, 민간은 지역 시장 임금
  const mine = wagesAt(c, 'builder', w, r.id);
  let best = Infinity;
  for (const s of SKILLS) {
    const per = m.workers[s] ?? 0;
    if (!(per > 0) || paysDividend(true, s)) continue;
    let n = labourPool(w, r, s);
    for (const p of w.pops) {
      if (p.regionId !== r.id || p.prof !== s || p.work === 0) continue;
      const b = byId.get(p.work);
      const o = b && !paysShare(b, s) ? companyById(w, b.companyId) : undefined;
      if (o && b && wagesAt(o, b.typeId, w, b.regionId)[s] * TUNE.switchPremium < mine[s]) n += workforce(p) * reach;
    }
    for (const b of w.buildings) {
      if (b.regionId !== r.id || !getMethod(b.typeId, b.methodId).construction) continue;
      n -= Math.max(0, (getMethod(b.typeId, b.methodId).workers[s] ?? 0) * b.level * b.utilization - b.employed[s]);
    }
    best = Math.min(best, n / per);
  }
  return best;
}

/**
 * 투입재를 대륙 어딘가에서 실제로 구할 수 있는가: 투입재마다 남는 양이 필요의 INPUT_SUPPLY_MIN 이상.
 * 남는 양 = 대륙 공급 − 대륙 수요 (이동평균) + 이 건물 b 가 지금 방식으로 쓰는 양 (레벨 × 가동률, 바꾸면 풀린다. 꺼진 건물은 0)
 */
function inputsAvailable(w: World, m: MethodDef, levels: number, b?: Building): boolean {
  for (const [g, per] of Object.entries(m.inputs) as [keyof typeof GOODS, number][]) {
    if (inputSpare(w, g, b) < per * levels * INPUT_SUPPLY_MIN) return false;
  }
  return true;
}

/** 대륙에 남는 투입재 g: 공급 − 수요 (이동평균) + 건물 b 가 지금 방식으로 쓰는 양 (레벨 × 가동률, 바꾸면 풀린다. 꺼진 건물은 0) */
export function inputSpare(w: World, g: GoodId, b?: Building): number {
  let avail = 0;
  for (const x of w.regions) avail += x.market[g].supplyEma - x.market[g].demandEma;
  if (b?.active) avail += (getMethod(b.typeId, b.methodId).inputs[g] ?? 0) * b.level * b.utilization;
  return avail;
}

/** 굶는 투입 충족: 이 값 미만이면 굶은 주로 센다 (TUNE.starveWeeks, 건축사무소 자재 바꾸기). 근거 없음 */
export const STARVE_FILL = 0.5;

/** 꺼진 AI 건물을 다시 켜는 마진 문턱 (manageBuildings). 근거 없음 */
export const RESTART_MARGIN = 0.05;
/** 다시 켤 때의 가동률. 그 뒤로는 production.ts adjustOutput 이 움직인다. 근거 없음 */
export const RESTART_UTILIZATION = 0.3;

/** 행정청용: 그 왕국 시장들에 남는 투입재(공급 − 수요, 이동평균)가 이 방식 levels 레벨의 하루 필요의 절반 이상인가 */
function kingdomInputs(w: World, kingdomId: number, m: MethodDef, levels: number): boolean {
  for (const [g, per] of Object.entries(m.inputs) as [keyof typeof GOODS, number][]) {
    let spare = 0;
    for (const x of w.regions) if (x.kingdomId === kingdomId) spare += x.market[g].supplyEma - x.market[g].demandEma;
    if (spare < per * levels * 0.5) return false;
  }
  return true;
}

/** AI 무역소 판단: 금고 중 하루 매입에 쓰인다고 보는 비율 (산 화물은 다음 날 팔려 돈이 돌아오므로 금고 절반쯤은 늘 화물로 묶인다). 근거 없음 */
const TRADE_TURN = 0.5;

/**
 * 무역소 levels 레벨(방식 m)의 하루 손익 (AI): 이 지역 교역 수요(산 주문 + 금고가 모자라 잘린 주문, Region.trade 이동평균) 중
 * 다른 무역소(self 를 뺀 그 지역 모든 무역소와 공사 중인 무역소, 레벨 × 레벨당 유보액 × TRADE_TURN)가 다 사고 남는 몫을 이 레벨들의 하루 매입 한도까지 사서
 * 기대 이익률(값 차이 − 운임 − 관세)만큼 번다고 본다. 거기서 인건비를 뺀다 (짓기 판단과 같은 장기 임금, outlook.ts longRunWages)
 */
export function tradeValuation(w: World, c: Company, r: Region, m: MethodDef, levels: number, self?: Building): { wageCost: number; profit: number } {
  const t = r.trade;
  const wageCost = wageCostOf(m, longRunWages(c, TRADING_POST, w, r), c.state) * levels;
  if (!t) return { wageCost, profit: -wageCost };
  let others = 0;
  for (const x of w.buildings) if (x !== self && x.typeId === TRADING_POST && x.regionId === r.id) others += x.level * tradeReserveOf(x.methodId) * TRADE_TURN;
  // 공사 중인 무역소도 곧 살 몫으로 센다 (같은 주에 여러 공사를 넣거나, 잘린 주문 기록이 공사가 끝나기 전까지 줄지 않아 겹쳐 짓지 않게)
  for (const k of w.constructions) if (k.typeId === TRADING_POST && k.regionId === r.id) others += (k.levels ?? 1) * tradeReserveOf(k.methodId) * TRADE_TURN;
  const extra = Math.min(levels * tradeReserveOf(m.id) * TRADE_TURN, Math.max(0, t.buy + t.cut - others));
  return { wageCost, profit: extra * Math.max(0, t.margin) - wageCost };
}

function manageBuildings(w: World, c: Company, o: Outlook, pools: Map<string, number>) {
  for (const b of w.buildings.filter((x) => x.companyId === c.id && !BUILDING_BY_ID[x.typeId].auto)) {
    if (managedFreight(w,b)) continue;
    const usable = availableMethods(c, b.typeId);
    const cur = getMethod(b.typeId, b.methodId);

    // 무역소: 일손을 구할 수 있는 방식 중 이 레벨 수로 하루 손익(tradeValuation)이 가장 큰 것 (지금보다 5% 넘게 나아야, 3주 쿨다운).
    // 늘 다 가동한다 (가동률을 줄이면 살 수 있는 돈만 준다). 남길지는 reviewLevels 가 레벨 단위로 정한다
    if (b.typeId === TRADING_POST) {
      const r = regionById(w, b.regionId);
      if (usable.length > 1 && w.tick - b.lastSwitchTick >= SWITCH_COOLDOWN) {
        const val = (m: MethodDef) => tradeValuation(w, c, r, m, b.level, b).profit;
        const vCur = val(cur);
        let best = cur, bestV = vCur + Math.abs(vCur) * SWITCH_MARGIN;
        for (const m of usable) {
          if (m.id === cur.id || laborAvailability(w, r, m, b.level, c.state, pools, b) < MIN_STAFFING()) continue;
          const v = val(m);
          if (v > bestV) { best = m; bestV = v; }
        }
        if (best !== cur) { switchMethod(w, c, b, best.id); takeFromPool(w, r, best, b.level, c.state, pools, b); }
      }
      if (!b.active) applyCommand(w, c.id, { type: 'setActive', buildingId: b.id, active: true });
      continue;
    }
    const wages = wagesAt(c, b.typeId, w, b.regionId);
    const current = estimateMethod(w, b.regionId, b.typeId, b.methodId, wages, c.state);

    // 건축사무소: 자재를 구할 수 있는 방식 중 하루 포인트가 가장 많은 것 (가동률은 늘 100%)
    if (cur.construction) {
      const starved = b.active && !b.idle && b.last.inputFill < STARVE_FILL;
      const ok = usable.filter((m) => m.construction && (m.id === b.methodId ? !starved : inputsAvailable(w, m, b.level, b)));
      const best = ok.length ? ok.reduce((x, m) => (m.construction! > x.construction! ? m : x)) : null;
      if (best && best.id !== b.methodId && (starved || w.tick - b.lastSwitchTick >= SWITCH_COOLDOWN)) switchMethod(w, c, b, best.id);
      continue;
    }

    // 학교 (왕실 건물, 가동률은 늘 100%): 일손을 구할 수 있는 방식 중 이 레벨 수로 손익(공익 − 인건비)이 가장 큰 것.
    // 방식마다 자리 수가 달라 1인당 인건비로 고르면 자리가 크게 줄 수 있다 (공립 학교 10만 → 가정교사 2만)
    if (cur.seats) {
      const r = regionById(w, b.regionId);
      const others = schoolSeats(w, r.id) - b.level * cur.seats;
      const net = (m: MethodDef) => schoolValuation(w, c, r, m, b.level, others).profit;
      const ok = usable.filter((m) => m.seats && (m.id === cur.id || laborAvailability(w, r, m, b.level, c.state) >= MIN_STAFFING()));
      const best = ok.reduce((x, m) => (net(m) > net(x) ? m : x), cur);
      if (best.id !== cur.id && w.tick - b.lastSwitchTick >= SWITCH_COOLDOWN) switchMethod(w, c, b, best.id);
      continue;
    }

    // 행정청: 한도 × 원료 충족률이 가장 큰 방식. 원료가 있는 방식은 이 건물의 충족률 이동평균(fillEma)으로 본다.
    // 원료가 없는 방식으로 도는 동안은 fillEma 를 매주 TUNE.adminFillRetry 만큼 1로 되돌려, 원료가 다시 돌면 언젠가 다시 시도한다
    if (cur.taxCapacity) {
      if (!Object.keys(cur.inputs).length && b.fillEma !== undefined) b.fillEma = b.fillEma + (1 - b.fillEma) * TUNE.adminFillRetry;
      const ema = b.fillEma ?? 1;
      const value = (m: MethodDef) => m.taxCapacity! * (Object.keys(m.inputs).length ? ema : 1);
      let best = cur;
      for (const m of usable) if (m.taxCapacity && m.id !== cur.id && kingdomInputs(w, regionById(w, b.regionId).kingdomId, m, b.level) && value(m) > value(best) * (1 + ADMIN_SWITCH_GAIN)) best = m;
      if (best.id !== cur.id && w.tick - b.lastSwitchTick >= SWITCH_COOLDOWN) switchMethod(w, c, b, best.id);
      continue;
    }

    // 생산 방식: 레벨당 하루 손익이 SWITCH_GAIN + SWITCH_FLOOR 넘게 나은 방식 (값이 다른 상품을 섞어 내는 방식이 있어 산출 단위로 나누지 않는다) (3주 쿨다운, 투입재를 못 구해 멈췄으면 쿨다운 없이).
    // 일손 기대(지금 재직자 포함)가 기준 미만이거나 공급이 필요의 50% 미만인 방식은 고르지 않는다.
    // 지금 방식이 반도 채워지지 않고 일손도 구할 수 없으면(understaffed), 손익이 낮아도 일손을 구할 수 있는 방식으로 바꾼다
    // TUNE.aiLatentInput: 막 바꾼 생산 건물은 RAMP_WEEKS 동안 굶은 것으로 보지 않는다 (쿨다운 없는 바꾸기를 쓰지 않고 starvedWeeks 도 세지 않는다. 새 원료는 무역으로 오는 데 시간이 든다)
    const settling = !!TUNE.aiLatentInput && w.tick - b.lastSwitchTick < RAMP_WEEKS * TICKS_PER_WEEK;
    const starved = Object.keys(cur.inputs).length > 0 && Object.keys(cur.outputs).length > 0 && b.active && b.last.inputFill < STARVE_FILL && b.last.staffing > 0 && !settling;
    const region = regionById(w, b.regionId);
    const staffable = (m: MethodDef) => laborAvailability(w, region, m, b.level, c.state, undefined, b) >= MIN_STAFFING();
    const understaffed = b.active && b.last.staffing < MIN_STAFFING() && !staffable(cur);
    if (usable.length > 1 && (starved || w.tick - b.lastSwitchTick >= SWITCH_COOLDOWN)) {
      let best = { m: cur, v: starved || understaffed ? -Infinity : current.profit };
      for (const m of usable) {
        if (m.id === cur.id || !inputsAvailable(w, m, b.level, b) || !staffable(m)) continue;
        const v = estimateMethod(w, b.regionId, b.typeId, m.id, wages, c.state).profit;
        if (v > best.v * (1 + SWITCH_GAIN) + SWITCH_FLOOR) best = { m, v };
      }
      if (best.m !== cur && !switchMethod(w, c, b, best.m.id) && aiTrace.on) {
        aiTrace.on(w, c, 'switchIn', b.typeId, best.m.id, b.level, o); aiTrace.on(w, c, 'switchOut', b.typeId, cur.id, -b.level, o);
      }
    }
    // 굶은 주 수 (TUNE.starveWeeks): 지금 방식으로 투입 충족 < STARVE_FILL 인 주를 센다 (방식을 바꾸면 처음부터)
    if (TUNE.starveWeeks > 0) {
      const n = starved && b.methodId === cur.id ? (b.starvedWeeks ?? 0) + 1 : 0;
      if (n > 0) b.starvedWeeks = n; else clearWeeks(b, 'starvedWeeks');
    }
    // 왕실 정부 건물(행정청)은 늘 다 가동한다. 남길지는 reviewLevels 가 레벨 단위로 정한다
    if (c.state && isGovernment(b.typeId)) continue;

    if (!b.active) {
      b.pausedWeeks += 1;
      if (current.margin > RESTART_MARGIN && inputsAvailable(w, cur, b.level, b)) {
        applyCommand(w, c.id, { type: 'setActive', buildingId: b.id, active: true });
        b.utilization = RESTART_UTILIZATION;
        b.lossWeeks = 0; b.profitEma = 0;
      }
      continue;
    }
  }
}

