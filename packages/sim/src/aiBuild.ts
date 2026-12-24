// AI 공사: 유보 증설·철거, 새 투자, 후보 고르기
import { BUILDING_BY_ID, buildPointsOf, BUILDING_TYPES, GOOD_IDS, GOODS, TICKS_PER_WEEK, TICKS_PER_YEAR, TRADING_POST, TUNE, getMethod, regionPerk, tradeEscrowPerLevel } from './data';
import { ownBuildingAt, regionPopulation, wageCostOf, availableMethods, canBuildType, companyById, estimateMethod, isGovernment, regionById, wagesAt, methodSD, projectedSD } from './economy';
import { creditLimit } from './money';
import { builderOf, officesOf, constructionEstimate, hasBuilder } from './construction';
import { depositFree, harvestFactor, roomFor } from './land';
import { managedFreight } from './tradingPosts';
import { MAX_CONCURRENT_CONSTRUCTIONS, MAX_LEVELS_PER_PROJECT, applyCommand } from './commands';
import { committedCost, reserveOf } from './finance';
import { favours, funderWeight, hasReserve, ownerBuildings, ownerFunds, reserveCap, treasuryFree } from './owners';
import { RAISE_FILL } from './production';
import { baseValue, valueMethod } from './outlook';
import type { Outlook } from './outlook';
import { kingdomById, toTreasury } from './kingdoms';
import { laborAvailability } from './staffing';
import { clamp } from './rng';
import { aiRand, keyCompany, keyIdx, keyRegion, keyStr, keyWeek } from './rng/aiRand';
import type { Building, Command, Company, GoodId, MethodDef, Region, World } from './types';
import { crownKeep, treasuryRich, treasuryTight, schoolSeats, schoolValuation, levelValue, reviewLevels } from './aiPolicy';
import { MIN_ROI, INPUT_SUPPLY_MIN, SWITCH_GAIN, SWITCH_FLOOR, CHUNKS, OFFICE_BLOCK, OFFICE_GROWTH, MIXED_LEVELS, MIN_STAFFING, RAMP_WEEKS, aiTrace, ownRegions, officeStaffable, inputSpare, tradeValuation } from './ai';

export function planConstruction(w: World, c: Company, o: Outlook) {
  if (!hasBuilder(w, c)) {
    const home = ownRegions(w, c).sort((a, b) => regionPopulation(b) - regionPopulation(a))[0];
    if (home && !w.constructions.some((k) => k.companyId === c.id && k.typeId === 'builder')) applyCommand(w, c.id, { type: 'build', typeId: 'builder', regionId: home.id, levels: Math.min(OFFICE_BLOCK, MAX_LEVELS_PER_PROJECT) });
    return;
  }
  for (const k of w.constructions.filter((x) => x.companyId === c.id)) if (k.ticksElapsed > 720 && k.points < k.required * 0.5) applyCommand(w, c.id, { type: 'cancelConstruction', constructionId: k.id });
  const est = constructionEstimate(w, c, 'farm');
  // 밀린 공사는 같은 사무소가 맡은 공사 전부로 센다 (왕실 + 그 왕국 민간)
  const builder = builderOf(w, c);
  const backlog = () => w.constructions.filter((k) => { const o = companyById(w, k.companyId); return !!o && builderOf(w, o) === builder; }).reduce((s, k) => s + (k.required - k.points), 0) / Math.max(1, est.pointsPerDay);
  // 사무소는 왕실도 민간도 늘린다 (2026-12-23 사용자). 민간은 공사가 TUNE.officeTargetDays 일 넘게 밀려 있고, 자재가 들어오고(supplied), 금고에 공사비가 있으면 한 번에 block 레벨까지 늘린다.
  // 왕실 사무소는 실제로 쓰인 포인트(buildUsed)로 크기를 정한다: 포인트를 거의 다 쓰고(TUNE.officeUseFull 이상)
  // 공사가 한 달 넘게 밀려 있으면, 그 지역에서 채울 수 있는 레벨만큼만 늘린다 (officeStaffable: 사무소의 지금 빈자리를 먼저 뺀다).
  // 남는 포인트와 한 해 내내 빈 레벨은 reviewLevels 가 줄인다.
  // 사무소는 수수료로 운영비를 벌지만 남는 능력에도 임금은 내고(그 손해는 사무소가 진다) 증설비는 국고가 내므로, 국고가 넉넉할 때(지출 TUNE.treasuryHighWeeks 주치 초과, 빚 없음)만 늘린다.
  // 국고 몇 주치의 지출(expenseEma)에는 사무소 손익이 들어 있다 (finance.ts spendBudget)
  {
    const offices = officesOf(w, builder);
    const officeLevel = offices.reduce((s, b) => s + b.level, 0);
    const block = Math.max(OFFICE_BLOCK, Math.round(officeLevel * OFFICE_GROWTH));
    const officeCost = constructionEstimate(w, c, 'builder').cost * block;
    const full = (c.buildUsed ?? 0) >= est.pointsPerDay * TUNE.officeUseFull;
    // 국고가 넉넉할 때(treasuryRich, 왕실 공사와 같은 선)만 늘린다. 따로 있던 선 officeRichWeeks(52)는 treasuryHighWeeks(52)와 같아 2026-11-02 wt-simplify 1-F 에서 합쳤다
    const funds = c.state || c.isPlayer ? 0 : ownerFunds(w, c.kingdomId);
    // 자재가 모자라면 사무소를 더 지어도 포인트가 늘지 않고 임금만 나간다: 지금 사무소들의 자재 충족률 이동평균(레벨 가중)이 RAISE_FILL 이상일 때만
    const supplied = officeLevel > 0 && offices.reduce((s, b) => s + b.level * (b.fillEma ?? 1), 0) >= officeLevel * RAISE_FILL;
    const canPay = c.state ? full && c.debt <= 0 && treasuryRich(w, c, kingdomById(w, c.kingdomId)) && c.cash > officeCost * 1.5 : funds > officeCost / block && supplied;
    const waiting = w.constructions.some((k) => k.typeId === 'builder' && regionById(w, k.regionId).kingdomId === c.kingdomId);
    if (offices.length && canPay && backlog() > TUNE.officeTargetDays && !waiting) {
      // 대기가 TUNE.officeTargetDays 안으로 들어올 만큼 한 번에 늘린다
      const perLevel = est.pointsPerDay / Math.max(1, officeLevel);
      const want = Math.ceil((backlog() * est.pointsPerDay / TUNE.officeTargetDays - est.pointsPerDay) / Math.max(1e-9, perLevel));
      // 한 번에 늘리는 양은 지금 사무소가 목표 일수 안에 지을 수 있는 만큼까지 (증설 공사가 너무 길어지지 않게)
      const byTime = Math.floor((est.pointsPerDay * TUNE.officeTargetDays) / buildPointsOf('builder'));
      const levels = Math.min(Math.max(block, want), Math.max(block, byTime), MAX_LEVELS_PER_PROJECT, c.state ? Infinity : Math.min(block, Math.floor((funds * block) / officeCost)));
      // 어디에: 늘릴 수 있는 레벨(위 levels, 남은 부지, 채울 수 있는 사람 officeStaffable 중 가장 작은 값)이 가장 큰 자기 지역.
      // 같으면 사무소가 이미 있는 지역, 그다음 부지가 넓은 지역. 어디서도 1레벨을 못 채우면 늘리지 않는다
      const known = availableMethods(c, 'builder');
      const m = known.find((x) => x.id === offices[0].methodId) ?? known[0];
      const byId = new Map(w.buildings.map((b) => [b.id, b] as const));
      let spot: { regionId: number; fit: number; room: number; has: boolean } | null = null;
      for (const r of ownRegions(w, c)) {
        const room = roomFor(w, r.id, 'builder');
        if (room < 1) continue;
        const fit = Math.floor(Math.min(levels, room, officeStaffable(w, c, r, m, byId)));
        if (fit < 1) continue;
        const has = offices.some((b) => b.regionId === r.id);
        const better = !spot || fit > spot.fit || (fit === spot.fit && (has !== spot.has ? has : room > spot.room));
        if (better) spot = { regionId: r.id, fit, room, has };
      }
      const here = spot && offices.find((b) => b.companyId === c.id && b.regionId === spot.regionId);
      const err = !spot ? 'no room or staff'
        : orderBuild(w, c, { type: 'build', typeId: 'builder', regionId: spot.regionId, methodId: here?.methodId ?? m.id, levels: spot.fit });
      if (!err) toFront(w, c);
      if (!err && spot) aiTrace.on?.(w, c, c.state ? 'office' : 'officePriv', 'builder', m.id, spot.fit);
    }
  }
  reviewLevels(w, c, o, est.pointsPerDay);
  if (c.state) secureGovInputs(w, c, o);
  // 착공 공사비 52주 이동 합 (지운 발전 투자 devShare 의 바탕). 이제 읽는 곳이 없지만 세계 상태 칸이라 지우면 해시가 바뀐다 (DECISIONS "할 일")
  c.startCost = (c.startCost ?? 0) * (1 - 1 / 52);
  c.devCost = (c.devCost ?? 0) * (1 - 1 / 52);
  const free = () => (c.state || c.isPlayer ? freeCash(w, c, est.costPerDay) : ownerFunds(w, c.kingdomId));
  const canStart = () => w.constructions.filter((k) => k.companyId === c.id).length < MAX_CONCURRENT_CONSTRUCTIONS && c.debt <= creditLimit(w, c) * 0.3;
  const start = (pick: Pick, path: string): boolean => {
    const err = orderBuild(w, c, { type: 'build', typeId: pick.typeId, regionId: pick.regionId, methodId: pick.methodId, levels: pick.levels });
    if (err) return false;
    aiTrace.on?.(w, c, path, pick.typeId, pick.methodId, pick.levels, o, pick.regionId);
    const cost = constructionEstimate(w, c, pick.typeId).cost * pick.levels;
    if (!isGovernment(pick.typeId)) c.startCost = (c.startCost ?? 0) + cost;
    if (isGovernment(pick.typeId)) toFront(w, c);
    o.add(getMethod(pick.typeId, pick.methodId), pick.levels, 1 + regionPerk(pick.regionId, pick.typeId, w), false, pick.regionId);
    return true;
  };
  let blocked: { best: Pick | null } | undefined;
  for (let started = 0; started < TUNE.startsPerWeek; started++) {
    if (!canStart()) break;
    // 민간 상회는 저택·금융가 금고(약정 뺀 돈)로 짓는다
    const cash = free();
    const school = schoolCash(w, c, est.costPerDay);
    if (cash <= 0 && school <= 0) break;
    const out = { best: null as Pick | null };
    const pick = pickProject(w, c, o, cash, out, school, started);
    blocked ??= out;
    if (!pick) break;
    if (!start(pick, 'pick')) break;
  }
  if (blocked?.best) swapLand(w, c, o, blocked.best);
  planTrials(w, c, canStart, free, start);
  reserveLevels(w, c, canStart, free, start);
}

/**
 * 왕실은 행정청 원료(전문 관료제의 종이 등)를 왕국 안에서 댈 만큼 생산 건물을 직접 짓는다.
 * 필요 = 행정청 레벨 × 원료를 쓰는 가장 나은 방식(아는 것)의 레벨당 원료. 공급 = 왕국 안 그 상품 건물(누구 것이든)과 시작한 공사의 레벨 × 레벨당 산출.
 * 국고가 조이지 않으면 남길 돈 선을 넘어서도 짓는다. 모자라면 모자란 만큼 1건 짓고 맨 앞에 둔다 (같은 상품 공사가 왕실에 이미 있으면 기다린다). 민간 공사 대기열은 길어서 기다리면 몇 년이 걸린다
 */
function secureGovInputs(w: World, c: Company, o: Outlook) {
  if (w.constructions.filter((k) => k.companyId === c.id).length >= MAX_CONCURRENT_CONSTRUCTIONS || c.debt > creditLimit(w, c) * 0.3) return;
  const mine = (regionId: number) => regionById(w, regionId).kingdomId === c.kingdomId;
  const need = new Map<keyof typeof GOODS, number>();
  const where = new Map<number, number>();
  for (const b of w.buildings) {
    if (b.companyId !== c.id || !getMethod(b.typeId, b.methodId).taxCapacity) continue;
    const m = availableMethods(c, b.typeId).filter((x) => x.taxCapacity && Object.keys(x.inputs).length).sort((x, y) => y.taxCapacity! - x.taxCapacity!)[0];
    if (!m) continue;
    for (const [g, per] of Object.entries(m.inputs) as [keyof typeof GOODS, number][]) need.set(g, (need.get(g) ?? 0) + per * b.level);
    where.set(b.regionId, (where.get(b.regionId) ?? 0) + b.level);
  }
  for (const [g, n] of need) {
    let supply = 0, queued = false;
    for (const b of w.buildings) if (mine(b.regionId)) supply += (getMethod(b.typeId, b.methodId).outputs[g] ?? 0) * b.level;
    for (const k of w.constructions) {
      const out = getMethod(k.typeId, k.methodId).outputs[g] ?? 0;
      // 민간 공사는 대기열이 길어 시작한 것(포인트가 들어간 것)만 센다
      if (out > 0 && mine(k.regionId) && (k.companyId === c.id || k.points > 0)) { supply += out * (k.levels ?? 1); if (k.companyId === c.id) queued = true; }
    }
    if (queued || supply >= n) continue;
    const t = BUILDING_TYPES.find((x) => canBuildType(c, x) && !x.stateOnly && availableMethods(c, x.id).some((m) => (m.outputs[g] ?? 0) > 0));
    if (!t) continue;
    const m = availableMethods(c, t.id).find((x) => (x.outputs[g] ?? 0) > 0)!;
    const perLevel = constructionEstimate(w, c, t.id).cost;
    // 국고가 조이지 않으면(빚 없음, 지출 TUNE.treasuryLowWeeks 주치 이상) 진행 중 공사비를 뺀 현금으로 짓는다
    const afford = treasuryTight(w, c, kingdomById(w, c.kingdomId)) ? 0 : Math.floor((c.cash - committedCost(w, c)) / perLevel);
    let levels = Math.min(Math.ceil((n - supply) / m.outputs[g]!), MAX_LEVELS_PER_PROJECT, afford);
    // 행정청이 큰 지역부터, 땅과 일손이 되는 곳
    const regions = ownRegions(w, c).sort((x, y) => (where.get(y.id) ?? 0) - (where.get(x.id) ?? 0) || x.id - y.id);
    for (const r of regions) {
      if (rebuildBlocked(w, r.id, t.id)) continue;
      const fit = Math.min(levels, Math.floor(roomFor(w, r.id, t.id)));
      if (fit < 1 || laborAvailability(w, r, m, fit, true) < MIN_STAFFING()) continue;
      const err = orderBuild(w, c, { type: 'build', typeId: t.id, regionId: r.id, methodId: m.id, levels: fit });
      if (!err) { aiTrace.on?.(w, c, 'govInputs', t.id, m.id, fit, o, r.id); toFront(w, c); o.add(m, fit, 1 + regionPerk(r.id, t.id, w), false, r.id); levels = 0; }
      break;
    }
  }
}

/**
 * 새 공사에 쓸 수 있는 돈: 현금 − 남길 돈 − 진행 중 공사에 더 들 돈 − 한 달 공사비.
 * 왕실은 국정 지출 TUNE.treasuryHighWeeks 주치를 남긴다 (학교·행정청·생산 건물 모두 그 위의 여윳돈으로만 짓는다)
 */
function freeCash(w: World, c: Company, costPerDay: number): number {
  const keep = c.state ? crownKeep(w, kingdomById(w, c.kingdomId)) : 0;
  return c.cash - Math.max(reserveOf(w, c), keep) - committedCost(w, c) - costPerDay * 30;
}

/**
 * 왕실이 학교에 쓸 수 있는 돈: 정책 단계가 조이기 시작하는 선(지출 TUNE.treasuryLowWeeks 주치)까지 쓴다.
 * 현금 − max(준비금, (지출 + 공사 중인 학교의 주간 인건비) low 주치) − 진행 공사 잔액 − 한 달 공사비.
 * 새 학교도 그 운영비 low 주치를 남겨야 한다 (pickProject). 같은 주에 여러 학교를 넣어도 다 지은 뒤의 운영비를 낼 수 있게 한다.
 * 국고가 조이는 중이거나(빚, low 주치 미만) 세금이 TUNE.schoolTaxMax 단계를 넘으면(새 운영비를 낼 칸이 모자란다) 0. 민간은 학교를 짓지 않는다
 */
function schoolCash(w: World, c: Company, costPerDay: number): number {
  if (!c.state) return 0;
  const k = kingdomById(w, c.kingdomId);
  if (treasuryTight(w, c, k) || k.budget.tax > TUNE.schoolTaxMax) return 0;
  let pending = 0;
  for (const x of w.constructions) {
    const m = getMethod(x.typeId, x.methodId);
    if (x.companyId === c.id && m.seats) pending += wageCostOf(m, c.stateWages ?? c.wages, c.state) * (x.levels ?? 1) * TICKS_PER_WEEK;
  }
  const keep = TUNE.crownGdpReserve > 0 ? crownKeep(w, k) / 2 + TUNE.treasuryLowWeeks * pending : TUNE.treasuryLowWeeks * ((k.expenseEma ?? 0) + pending);
  return c.cash - Math.max(reserveOf(w, c), keep) - committedCost(w, c) - costPerDay * 30;
}

/**
 * 땅 바꾸기: 땅이 없어 못 짓는 가장 좋은 후보가 있으면, 그 지역 같은 땅의 내 건물 중 마지막 레벨 수익률이 가장 낮은 것과 비교해
 * 후보 수익률이 그 TUNE.swapMult 배(그리고 기준 수익률)를 넘으면 그 건물을 후보 덩어리만큼 헌다
 */
function swapLand(w: World, c: Company, o: Outlook, cand: Pick) {
  const land = BUILDING_BY_ID[cand.typeId].land;
  const est = constructionEstimate(w, c, 'farm');
  let worst: { b: Building; roi: number } | null = null;
  for (const b of w.buildings) {
    if (b.companyId !== c.id || b.regionId !== cand.regionId || b.shrinking || BUILDING_BY_ID[b.typeId].auto) continue;
    if (BUILDING_BY_ID[b.typeId].land !== land || b.typeId === cand.typeId) continue;
    // 정부 건물(행정청·건축사무소·학교)은 땅 바꾸기로 헐지 않는다 (남길지는 reviewLevels 가 정한다)
    if (isGovernment(b.typeId) || managedFreight(w,b) || lastPublicPort(w,b)) continue;
    if (w.constructions.some((k) => k.targetBuildingId === b.id)) continue;
    const cost = constructionEstimate(w, c, b.typeId).cost;
    if (!Number.isFinite(cost) || cost <= 0) continue;
    const roi = (levelValue(w, c, o, b, est.pointsPerDay) * TICKS_PER_YEAR) / cost;
    if (!worst || roi < worst.roi) worst = { b, roi };
  }
  if (!worst || cand.score <= Math.max(MIN_ROI(), worst.roi) * TUNE.swapMult) return;
  const n = Math.min(worst.b.level, cand.levels);
  if (!applyCommand(w, c.id, { type: 'demolish', buildingId: worst.b.id, levels: n })) { worst.b.swap = true; noteDemolish(w, worst.b); aiTrace.on?.(w, c, 'swap', worst.b.typeId, worst.b.methodId, -n, undefined, worst.b.regionId); }
}

// ---------------------------------------------------------------- 유보 기준 증설·철거와 새 투자 (2026-10-25, DECISIONS 7-27)
//
// 사용자 요청 (2026-10-25): "유보액을 기준으로 건물을 늘리고 줄였으면 좋겠는데. + 신규투자". AI가 시장을 전망하지 않고, 건물의 유보 자산과 지금 시장 신호만 본다.
// - 생산 건물 (자동·정부 건물·무역소가 아니고 유보 자산을 쌓는 건물): 매주 확률 TUNE.reserveGrowMax × clamp((유보 ÷ 상한 − TUNE.reserveGrowFrom) ÷ (1 − TUNE.reserveGrowFrom))로 1레벨 증설
//   (확률은 AI 난수 aiRand 'grow'),
//   유보 자산 0이고 주간 손익 < 0 이 TUNE.shrinkWeeks 주 이어지면 1레벨 철거 (마지막 레벨이면 건물이 없어진다). 그 밖에는 아무것도 하지 않는다.
// - 새 투자: 그 상품을 내는 건물이 없는 곳에 1레벨 시험 공사 (잠재 수요 갈래 (다)는 planTrials 주석). (가) 지역 시장값 ≥ 기본가 × TRIAL_PRICE 가 RESERVE_STREAK 주 이어진 상품 (그 지역에 생산 건물이 없을 때),
//   (나) 투입 충족 < STARVE_FILL 이 RESERVE_STREAK 주 이어진 건물(Building.starvedWeeks)의 가장 모자란 투입재 (그 왕국에 생산 건물이 없을 때. 광석 → 철 → 공구 사슬을 연다).
//   다 지은 뒤에는 위 증설·철거 규칙이 맡는다. 방식 바꾸기는 그대로다 (manageBuildings)
/** AI 점수 흔들기 폭: 연구·착공 점수에 1 ± 이 값의 고른 무작위를 곱한다 (0.85~1.15, 첫 커밋 9c76862 부터의 값, 근거 없음) */
export const AI_JITTER = 0.15;
/** 비싼 주·굶은 주를 이 주 수 이어서 본다 (사용자 합의 값, 근거 없음) */
export const RESERVE_STREAK = 4;
/** 새 투자 (가): 지역 시장값이 기본가의 이 배수 이상 (사용자 합의 값, 근거 없음) */
export const TRIAL_PRICE = 1.25;

/**
 * 다시 짓기 기다림 (TUNE.aiRebuildWait > 0, 이슈 #7): 생산 건물(waitsRebuild)의 AI 철거 명령이 받아들여질 때마다 그 지역·종류의 날을 적는다 (Region.demoAt).
 * 모든 AI 철거 길(유보 철거·reviewLevels·사무소·학교·땅 바꾸기)이 부른다. 끔이면 아무것도 하지 않는다.
 * 정부 건물·무역소는 따르지 않는다: 모든 종류에 건 비교(b5fc269, 20년 × 시드 1·2, 26·52·104주)에서 무역소·행정청 철거가 줄지 않았다 (DESIGN 11 aiRebuildWait)
 */
export function noteDemolish(w: World, b: Building) {
  if (TUNE.aiRebuildWait > 0 && waitsRebuild(b.typeId)) (regionById(w, b.regionId).demoAt ??= {})[b.typeId] = w.tick;
}

/** 다시 짓기 기다림을 따르는 종류: 생산 건물 (정부 건물·무역소·자동 건물이 아닌 것, reserveRuled 와 같은 종류 거르기) */
function waitsRebuild(typeId: string): boolean {
  return !BUILDING_BY_ID[typeId].auto && !isGovernment(typeId) && typeId !== TRADING_POST;
}

/**
 * 그 지역에서 그 생산 건물 종류의 AI 철거 명령이 TUNE.aiRebuildWait 주 안에 있었는가: 그러면 AI 는 그 지역에 그 종류를 짓지도 늘리지도 않는다
 * (planTrials·reserveLevels·growRegion·secureGovInputs). 왕실·민간 어느 쪽이 헐었든 같은 지역·종류면 막는다
 */
function rebuildBlocked(w: World, regionId: number, typeId: string): boolean {
  if (!(TUNE.aiRebuildWait > 0) || !waitsRebuild(typeId)) return false;
  const t = regionById(w, regionId).demoAt?.[typeId];
  return t != null && w.tick - t < TUNE.aiRebuildWait * TICKS_PER_WEEK;
}

/** 유보 기준으로 늘리고 줄이는 건물: 자동·정부 건물(행정청·학교·사무소)·무역소가 아니고 유보 자산을 쌓는 생산 건물 */
export function reserveRuled(b: Building): boolean {
  if (BUILDING_BY_ID[b.typeId].auto || isGovernment(b.typeId) || b.typeId === TRADING_POST) return false;
  return hasReserve(b) && reserveCap(b) > 0;
}

/** 지역마다 상품 값이 기본가 × TRIAL_PRICE 이상인 연속 주 수 (Region.hotWeeks, 매주 runAi 앞에서 한 번) */
export function countHotPrices(w: World) {
  for (const r of w.regions) {
    const hot: Partial<Record<GoodId, number>> = {};
    for (const g of GOOD_IDS) if (r.market[g].price >= GOODS[g].basePrice * TRIAL_PRICE) hot[g] = (r.hotWeeks?.[g] ?? 0) + 1;
    if (Object.keys(hot).length) r.hotWeeks = hot; else delete r.hotWeeks;
  }
}

/** 그 지역에서 g 가 모자란 양(수요 − 공급 − 공사 중)을 채울 레벨 수. 땅·돈·일손이 되는 만큼, 최소 1 (WorldConfig.households) */
function gapLevels(w: World, c: Company, r: Region, typeId: string, m: MethodDef, g: GoodId, money: number, cost: number, pools?: Map<string, number>): number {
  const sd = projectedSD(w, r.id, g), gap = sd === null ? 0 : (1 - sd) * r.market[g].demandEma;
  let n = Math.max(1, Math.min(Math.floor(gap / m.outputs[g]!), Math.floor(roomFor(w, r.id, typeId)), Math.floor(money / cost)));
  while (n > 1 && laborAvailability(w, r, m, n, c.state, pools) < MIN_STAFFING()) n--;
  return n;
}

/** 상품 g 를 내는 건물(자동 건물 제외, 지금 방식 기준)이나 공사가 regionIds 안에 있는가 */
function makes(w: World, regionIds: Set<number>, g: GoodId): boolean {
  for (const b of w.buildings) if (b.level > 0 && regionIds.has(b.regionId) && !BUILDING_BY_ID[b.typeId].auto && (getMethod(b.typeId, b.methodId).outputs[g] ?? 0) > 0) return true;
  for (const k of w.constructions) if (regionIds.has(k.regionId) && (getMethod(k.typeId, k.methodId).outputs[g] ?? 0) > 0) return true;
  return false;
}

/**
 * 새 투자: (가) 자기 지역에서 값이 RESERVE_STREAK 주 기본가 × TRIAL_PRICE 이상이고 그 지역에 생산 건물이 없는 상품,
 * (나) 왕국 안에서 굶는 건물(투입 충족 < STARVE_FILL 이 RESERVE_STREAK 주)의 가장 모자란 투입재(그 지역 공급 ÷ 수요 이동평균이 가장 작은 것)이고 왕국에 생산 건물이 없는 상품.
 * (가)·(나)는 상품마다 1레벨을 짓는다: (가)는 그 지역, (나)는 굶는 건물의 지역부터 자기 지역 id 순. 그 상품을 내는 방식 중 기술·땅(매장량)·일손({@link MIN_STAFFING})이 되고
 * 회사에 그 종류 건물이 그 지역에 없는 것에서 지금 시장값 하루 손익(estimateMethod)이 가장 큰 것. 주에 TUNE.startsPerWeek 건까지
 * (다) 잠재 수요 latentWants (TUNE.aiLatentInput): 소비자 지역부터 그 양을 낼 레벨까지 (1레벨 제한 없음), 값 2·3 의 왕실은 일손을 보지 않고 국고로 짓는다 (DESIGN 10)
 */
function planTrials(w: World, c: Company, canStart: () => boolean, free: () => number, start: (p: Pick, path: string) => boolean) {
  // 빚이 현금보다 많은 왕실은 생산 건물을 새로 짓지 않는다
  if (c.state && c.debt > c.cash) return;
  const own = ownRegions(w, c);
  const kingdom = new Set(own.map((r) => r.id));
  const wants: { g: GoodId; regions: Region[]; qty?: number }[] = [];
  const seen = new Set<GoodId>();
  for (const r of own) for (const g of GOOD_IDS) {
    if ((r.hotWeeks?.[g] ?? 0) < RESERVE_STREAK || seen.has(g) || makes(w, new Set([r.id]), g)) continue;
    seen.add(g); wants.push({ g, regions: [r] });
  }
  // 비싼 것부터 짓는다
  const dear = (x: { g: GoodId; regions: Region[] }) => x.regions[0].market[x.g].price / GOODS[x.g].basePrice;
  if (w.config.households) wants.sort((x, y) => dear(y) - dear(x));
  for (const b of w.buildings) {
    if (!kingdom.has(b.regionId) || (b.starvedWeeks ?? 0) < RESERVE_STREAK) continue;
    const mk = regionById(w, b.regionId).market;
    let short: GoodId | null = null, low = Infinity;
    for (const g of GOOD_IDS) {
      if (!((getMethod(b.typeId, b.methodId).inputs[g] ?? 0) > 0)) continue;
      const ratio = mk[g].supplyEma / Math.max(1e-9, mk[g].demandEma);
      if (ratio < low) { low = ratio; short = g; }
    }
    if (!short || seen.has(short) || makes(w, kingdom, short)) continue;
    seen.add(short);
    wants.push({ g: short, regions: [regionById(w, b.regionId), ...own.filter((r) => r.id !== b.regionId)] });
  }
  if (TUNE.aiLatentInput === 1 || TUNE.aiLatentInput === 3 || (TUNE.aiLatentInput === 2 && c.state)) wants.push(...latentWants(w, c, own, kingdom, seen));
  let started = 0;
  const pools = new Map<string, number>();
  for (const { g, regions, qty } of wants) {
    if (started >= TUNE.startsPerWeek || !canStart()) break;
    let best: Pick | null = null;
    // 왕실이 여는 체인(aiLatentInput 2·3): 곳간을 보지 않고 웃돈으로 데려오며 (crownPioneerPremium), 돈은 행정청 원료 공사(secureGovInputs)처럼 국고가 조이지 않으면 남길 돈 선을 넘어서 쓴다
    const pay = !!qty && TUNE.aiLatentInput >= 2 && c.state;
    const money = () => (pay ? (treasuryTight(w, c, kingdomById(w, c.kingdomId)) ? 0 : c.cash - committedCost(w, c)) : free());
    for (const r of regions) {
      for (const t of BUILDING_TYPES) {
        if (!canBuildType(c, t) || isGovernment(t.id) || t.id === TRADING_POST) continue;
        if (w.config.atlasTiers && r.tradeLinks && (t.id === 'railway' || t.id === 'harbor')) continue;
        if (harvestFactor(w, r.id, t.land) < 1 || roomFor(w, r.id, t.id) < 1 || rebuildBlocked(w, r.id, t.id)) continue;
        if (w.buildings.some((x) => x.companyId === c.id && x.regionId === r.id && x.typeId === t.id)) continue;
        const cost = constructionEstimate(w, c, t.id).cost;
        if (!Number.isFinite(cost) || money() < cost) continue;
        for (const m of availableMethods(c, t.id)) {
          if (!((m.outputs[g] ?? 0) > 0) || (!pay && laborAvailability(w, r, m, 1, c.state, pools) < MIN_STAFFING())) continue;
          const v = estimateMethod(w, r.id, t.id, m.id, wagesAt(c, t.id, w, r.id), c.state).profit;
          if (!best || v > best.score) {
            // 잠재 수요(qty)는 그 양을 낼 레벨까지, 땅·돈·일손이 되는 만큼 짓는다. 다른 갈래는 1레벨
            let levels = qty ? Math.max(1, Math.min(Math.ceil(qty / m.outputs[g]!), Math.floor(roomFor(w, r.id, t.id)), Math.floor(money() / cost))) : w.config.households ? gapLevels(w, c, r, t.id, m, g, money(), cost, pools) : 1;
            while (!pay && levels > 1 && laborAvailability(w, r, m, levels, c.state, pools) < MIN_STAFFING()) levels--;
            best = { regionId: r.id, typeId: t.id, methodId: m.id, levels, score: v };
          }
        }
      }
      if (best) break;
    }
    if (best && start(best, qty ? 'latentTrial' : 'trial')) started++;
  }
}

/**
 * 잠재 수요 (AI 판단, TUNE.aiLatentInput): 왕국의 건물이 기술로 열린 방식을 원료가 없어서만 못 쓰고, 일손이 되고 지금 값으로 지금 방식보다 벌 때 (방식 바꾸기와 같은 문턱),
 * 그 원료는 잠재 수요다. 수요가 0 이면 값이 기본가에 머물러 새 투자 갈래 (가)·(나)가 영영 켜지지 않기 때문이다. 양은 그 원료가 모자란 건물 중 가장 작은 건물이 바꿀 수 있는 만큼 (inputsAvailable 문턱).
 * 왕국마다 그날 한 번 센다 (세계에서 다시 계산되는 값이라 저장하지 않는다)
 */
function latentNeed(w: World, kingdomId: number): LatentNeed {
  let memo = latentMemo.get(w);
  if (!memo || memo.tick !== w.tick) { memo = { tick: w.tick, by: new Map() }; latentMemo.set(w, memo); }
  const hit = memo.by.get(kingdomId);
  if (hit) return hit;
  const need: LatentNeed = { short: new Map(), wanted: new Set() };
  const used = new Set<GoodId>();
  for (const b of w.buildings) if (b.level > 0 && regionById(w, b.regionId).kingdomId === kingdomId) for (const g of Object.keys(getMethod(b.typeId, b.methodId).inputs) as GoodId[]) used.add(g);
  for (const b of w.buildings) {
    const region = regionById(w, b.regionId);
    const now = getMethod(b.typeId, b.methodId);
    if (region.kingdomId !== kingdomId || !b.active || BUILDING_BY_ID[b.typeId].auto || (isGovernment(b.typeId) && !now.construction) || b.typeId === TRADING_POST) continue;
    const oc = companyById(w, b.companyId);
    if (!oc) continue;
    const wages = wagesAt(oc, b.typeId, w, b.regionId);
    let cur: number | undefined;
    for (const m of availableMethods(oc, b.typeId)) {
      if (m.id === b.methodId) continue;
      const inputs = Object.entries(m.inputs) as [GoodId, number][];
      for (const [g] of inputs) if (!used.has(g)) need.wanted.add(g);
      const short = inputs.filter(([g, per]) => inputSpare(w, g, b) < per * b.level * INPUT_SUPPLY_MIN);
      if (!short.length || laborAvailability(w, region, m, b.level, oc.state, undefined, b) < MIN_STAFFING()) continue;
      // 건축사무소는 하루 포인트로, 나머지는 방식 바꾸기와 같은 손익 문턱으로 본다 (manageBuildings)
      if (now.construction) { if (!((m.construction ?? 0) > now.construction)) continue; }
      else {
        cur ??= estimateMethod(w, b.regionId, b.typeId, b.methodId, wages, oc.state).profit;
        if (!(estimateMethod(w, b.regionId, b.typeId, m.id, wages, oc.state).profit > cur * (1 + SWITCH_GAIN) + SWITCH_FLOOR)) continue;
      }
      for (const [g, per] of short) {
        const qty = per * b.level * INPUT_SUPPLY_MIN - inputSpare(w, g, b), old = need.short.get(g);
        if (!old || qty < old.qty) need.short.set(g, { qty, region });
      }
    }
  }
  memo.by.set(kingdomId, need);
  return need;
}
/** short: 모자란 잠재 수요 원료와 양·소비자 지역. wanted: 기술로 열린 방식이 쓰는데 왕국에 아직 쓰는 건물이 없는 상품 (선구 건물을 소비자가 바꿀 때까지 남긴다) */
interface LatentNeed { short: Map<GoodId, { qty: number; region: Region }>; wanted: Set<GoodId> }
const latentMemo = new WeakMap<World, { tick: number; by: Map<number, LatentNeed> }>();

/** 상품 g 를 내는 모든 방식(회사 c 가 아는 것)이 쓰는 원료: 체인의 윗단 */
function upstreamOf(c: Company, g: GoodId): { h: GoodId; per: number }[] {
  const ways = BUILDING_TYPES.filter((t) => canBuildType(c, t) && !isGovernment(t.id)).flatMap((t) => availableMethods(c, t.id).filter((m) => (m.outputs[g] ?? 0) > 0));
  if (!ways.length) return [];
  return (Object.entries(ways[0].inputs) as [GoodId, number][]).filter(([h]) => ways.every((m) => (m.inputs[h] ?? 0) > 0)).map(([h, per]) => ({ h, per: per / ways[0].outputs[g]! }));
}

const marketSupply = (w: World, g: GoodId) => w.regions.reduce((a, r) => a + r.market[g].supplyEma, 0);

/**
 * 잠재 수요가 부르는 새 투자: 왕국에 생산 건물이 없는 잠재 수요 원료. 윗단 원료가 아직 시장에 없으면 윗단부터 짓고, 나올 때까지 아랫단은 기다린다
 * (같이 지으면 아랫단이 원료 없이 임금만 내다 철거된다: 시드 1 10년, 2026-11-05). 양은 latentNeed 의 양을 윗단 비율로 환산한다
 */
function latentWants(w: World, c: Company, own: Region[], kingdom: Set<number>, seen: Set<GoodId>): { g: GoodId; regions: Region[]; qty: number }[] {
  const out: { g: GoodId; regions: Region[]; qty: number }[] = [];
  const visit = (g: GoodId, qty: number, region: Region) => {
    if (seen.has(g) || makes(w, kingdom, g)) return;
    seen.add(g);
    let wait = false;
    for (const { h, per } of upstreamOf(c, g)) if (!(marketSupply(w, h) > 0)) { wait = true; visit(h, qty * per, region); }
    if (!wait) out.push({ g, regions: [region, ...own.filter((r) => r.id !== region.id)], qty });
  };
  for (const [g, x] of latentNeed(w, c.kingdomId).short) visit(g, x.qty, x.region);
  return out;
}

/** 잠재 수요 체인의 선구 건물: 왕국에서 혼자 내는 상품이 잠재 수요이거나 그 윗단이면, 소비자가 바꿀 때까지 적자여도 남긴다 */
export function latentPioneer(w: World, b: Building): boolean {
  if (!TUNE.aiLatentInput) return false;
  const k = regionById(w, b.regionId).kingdomId;
  const { short, wanted } = latentNeed(w, k);
  if (!short.size && !wanted.size) return false;
  const gov = companyById(w, kingdomById(w, k).governmentId);
  if (!gov) return false;
  const chain = new Set<GoodId>();
  const up = (g: GoodId) => { if (chain.has(g)) return; chain.add(g); for (const { h } of upstreamOf(gov, g)) up(h); };
  for (const g of short.keys()) up(g);
  for (const g of wanted) up(g);
  const goods = (Object.keys(getMethod(b.typeId, b.methodId).outputs) as GoodId[]).filter((g) => chain.has(g));
  return goods.some((g) => !w.buildings.some((x) => x !== b && x.level > 0 && regionById(w, x.regionId).kingdomId === k && (getMethod(x.typeId, x.methodId).outputs[g] ?? 0) > 0));
}

/** 센 주 수를 0으로 (delete 는 그 객체를 느리게 만들고, undefined 는 저장하면 칸 순서가 달라진다) */
export const clearWeeks = (b: Building, k: 'richWeeks' | 'brokeWeeks' | 'starvedWeeks') => { if (b[k]) b[k] = 0; };
export const clearPeak = (b: Building) => { if (b.staffPeak != null) b.staffPeak = null; };

/**
 * 유보 기준 증설·철거 (매주 배당 정산 뒤): 생산 건물마다 증설 확률이 뽑힌 주(Building.richWeeks)와
 * 바닥난 적자 주(유보 자산 0, 주간 손익 = profitEma × 7 < 0. 기상 조건이 걸린 주와 공사로 생긴 지(시작 건물은 0일부터) RAMP_WEEKS 주 안은 세지 않는다)를 센다.
 * 바닥난 적자가 TUNE.shrinkWeeks 주면 1레벨 철거 대기 (정부 건물의 철거 판단 reviewLevels 와 같은 주 수), 증설 확률(TUNE.reserveGrowMax, 아래)이 뽑히면 땅(매장량)이 있고 돈이 되면 1레벨 증설 (못 하면 다음 주에 다시 본다).
 * TUNE.aiGlutSD > 0 이면 증설 확률이 뽑혀도 그 지역 그 방식 산출의 예상 공급 ÷ 수요(methodSD)가 그 값을 넘으면 그 주는 증설하지 않는다 (오버홀 03 5-1).
 * 증설 공사 중이거나 철거 중인 건물은 세지 않는다. 돈: 왕실은 새 공사에 쓸 수 있는 돈(freeCash), 민간은 저택·금융가 금고(공사 명령이 낼 곳을 고른다)
 */
function reserveLevels(w: World, c: Company, canStart: () => boolean, free: () => number, start: (p: Pick, path: string) => boolean) {
  const inDebt = c.state && c.debt > c.cash;
  // 증설 난수 키의 묶음 안 순번: 같은 (지역, 종류, 방식) 내 건물이 w.buildings 에 나오는 순서 (id·builtTick 은 쓰지 않는다. 다른 건물이 끼어들어도 그대로)
  const order = new Map<string, number>();
  for (const b of [...w.buildings]) {
    if (b.companyId !== c.id) continue;
    const group = `${b.regionId}|${b.typeId}|${b.methodId}`;
    const idx = order.get(group) ?? 0;
    order.set(group, idx + 1);
    if (!reserveRuled(b) || managedFreight(w,b)) continue;
    if (b.shrinking || w.constructions.some((k) => k.targetBuildingId === b.id)) { clearWeeks(b, 'richWeeks'); clearWeeks(b, 'brokeWeeks'); continue; }
    const res = b.reserve ?? 0, cap = reserveCap(b);
    // 증설은 확률로 (2026-10-25 사용자 "확률분포로"): 유보 자산이 상한의 TUNE.reserveGrowFrom 을 넘은 만큼 확률이 오르고, 가득 차면 주에 TUNE.reserveGrowMax
    const fillR = cap > 0 ? res / cap : 0;
    const pGrow = TUNE.reserveGrowMax * clamp((fillR - TUNE.reserveGrowFrom) / Math.max(1e-9, 1 - TUNE.reserveGrowFrom), 0, 1);
    let rich = aiRand(w, 'grow', keyCompany(c.id), keyRegion(b.regionId), keyStr(b.typeId), keyStr(b.methodId), keyWeek(w.tick), keyIdx(idx)) < pGrow;
    // 과잉 검사 (TUNE.aiGlutSD > 0, 오버홀 03 5-1): 그 지역 그 방식 산출의 예상 공급 ÷ 수요 (산출이 여럿이면 기본가 값으로 가중 평균, methodSD)
    // (공사 중 레벨 산출 포함, projectedSD)가 임계를 넘으면 이번 주 증설 확률 0 (찬 주로 세지 않는다). aiRand 는 키 해시라 막아도 다른 난수가 밀리지 않는다
    if (rich && TUNE.aiGlutSD > 0) {
      const sd = methodSD(w, b.regionId, b.typeId, b.methodId);
      if (sd !== null && sd > TUNE.aiGlutSD) { rich = false; aiTrace.on?.(w, c, 'glutBlock', b.typeId, b.methodId, 0, undefined, b.regionId); }
    }
    // 새 건물(시작 건물은 0일에 생긴 것으로 본다)은 RAMP_WEEKS 동안 사람을 뽑으며 내는 적자를 세지 않는다
    const ramping = w.tick - (b.builtTick ?? 0) < RAMP_WEEKS * TICKS_PER_WEEK;
    const broke = res <= 0 && b.profitEma < 0 && !ramping && harvestFactor(w, b.regionId, BUILDING_BY_ID[b.typeId].land) >= 1;
    // richWeeks 는 지운 reserveGrowMax 0 갈래만 읽던 상태 칸이다. 지우면 세계 해시가 바뀌어 남긴다 (DECISIONS "할 일")
    const nr = rich ? (b.richWeeks ?? 0) + 1 : 0, nb = broke ? (b.brokeWeeks ?? 0) + 1 : 0;
    if (nr) b.richWeeks = nr; else clearWeeks(b, 'richWeeks');
    if (nb) b.brokeWeeks = nb; else clearWeeks(b, 'brokeWeeks');
    if (nb >= TUNE.shrinkWeeks && keepLast(w, b)) { aiTrace.on?.(w, c, 'keepLast', b.typeId, b.methodId, 0, undefined, b.regionId); clearWeeks(b, 'brokeWeeks'); continue; }
    if (nb >= TUNE.shrinkWeeks) {
      if (!applyCommand(w, c.id, { type: 'demolish', buildingId: b.id, levels: 1 })) { noteDemolish(w, b); aiTrace.on?.(w, c, 'reserveShrink', b.typeId, b.methodId, -1, undefined, b.regionId); }
      clearWeeks(b, 'brokeWeeks');
      continue;
    }
    if (!rich || inDebt || !canStart()) continue;
    const at = growRegion(w, c, b);
    if (roomFor(w, at, b.typeId) < 1 || rebuildBlocked(w, at, b.typeId)) continue;
    const cost = constructionEstimate(w, c, b.typeId).cost;
    if (!c.state && !c.isPlayer && Number.isFinite(cost) && free() < cost) fundFromReserve(w, c, b, at, cost - free());
    if (!Number.isFinite(cost) || free() < cost) continue;
    const outs = getMethod(b.typeId, b.methodId).outputs, main = (Object.keys(outs) as GoodId[]).sort((x, y) => outs[y]! * GOODS[y].basePrice - outs[x]! * GOODS[x].basePrice)[0], land = regionById(w, at);
    const levels = w.config.households && main && land.market[main].price >= GOODS[main].basePrice * TRIAL_PRICE ? gapLevels(w, c, land, b.typeId, getMethod(b.typeId, b.methodId), main, free(), cost) : 1;
    if (start({ regionId: at, typeId: b.typeId, methodId: b.methodId, levels, score: 0 }, 'reserve')) clearWeeks(b, 'richWeeks');
  }
}

interface Pick { regionId: number; typeId: string; methodId: string; levels: number; score: number }

/**
 * 증설 위치 (AI 판단, 2026-11-01 마이크로 시제품 microB S5, 2026-11-02 기본): 유보 증설이 뽑힌 건물 b 의 1레벨을 지을 지역.
 * 후보 = 왕국 지역 중 그 종류 부지·땅(매장량, 기상 조건 없음)이 있고 일손이 되는 곳 (laborAvailability ≥ MIN_STAFFING: 직종마다 그 지역 구직 가능 인원 ÷ 필요,
 * 기술자·전문가는 자격자만 센다). 그중 방식 산출의 지역 예상 공급 ÷ 수요(methodSD, 과잉 검사와 같은 값)가 가장 낮은 곳, 같으면 b 의 지역, 그다음 지역 순서.
 * 수요가 없는 지역(methodSD null)은 후보가 아니다. 후보가 없으면 b 의 지역 (끈 것과 같다).
 * 같은 지역이면 b 를 늘리고, 다른 지역이면 그 지역의 같은 종류·방식 건물을 늘리거나 새로 짓는다 (start → ownBuildingAt).
 * 마이크로 시제품과 다른 점: 수요 없는 지역을 S/D 0 으로 보지 않고 뺀다, 같은 값이면 b 의 지역을 먼저 본다
 */
function growRegion(w: World, c: Company, b: Building): number {
  const m = getMethod(b.typeId, b.methodId), land = BUILDING_BY_ID[b.typeId].land;
  const own = ownRegions(w, c);
  let best = b.regionId, low = Infinity;
  for (const r of [...own.filter((x) => x.id === b.regionId), ...own.filter((x) => x.id !== b.regionId)]) {
    if (roomFor(w, r.id, b.typeId) < 1 || harvestFactor(w, r.id, land) < 1 || rebuildBlocked(w, r.id, b.typeId)) continue;
    if (laborAvailability(w, r, m, 1, c.state) < MIN_STAFFING()) continue;
    const sd = methodSD(w, r.id, b.typeId, b.methodId);
    if (sd !== null && sd < low) { low = sd; best = r.id; }
  }
  return best;
}

/**
 * 유보로 증설비 (AI 판단, 2026-11-01 마이크로 시제품 microB S8, 2026-11-02 기본): 민간 AI 회사 c 의 건물 b 증설이 저택·금융가 금고(ownerFunds)가 need 만큼 모자라 막힐 때,
 * b 의 유보 자산과 회사 현금이 모두 need 이상이면 need 를 회사 현금에서 빼고 b 의 유보 자산을 그만큼 줄여, 왕국 저택·금융가 중 새 일에 쓸 돈이 0 이상이고
 * 그 지역·종류에 낼 마음(funderWeight)이 가장 큰 곳(같으면 쓸 돈이 많은 곳, id 순, chooseFunders 와 같은 순서)의 금고에 넣는다. 돈은 옮길 뿐이다 (화폐 보존).
 * 모자라면 아무것도 하지 않는다 (나눠 내지 않는다). 공사 명령이 그 금고에서 공사비를 고른다
 */
function fundFromReserve(w: World, c: Company, b: Building, regionId: number, need: number) {
  if (!(need > 0) || (b.reserve ?? 0) < need || c.cash < need) return;
  const o = ownerBuildings(w, c.kingdomId).map((x) => ({ x, free: treasuryFree(w, x), wt: funderWeight(x, regionId, b.typeId) }))
    .filter((y) => y.free >= 0).sort((p, q) => q.wt - p.wt || q.free - p.free || p.x.id - q.x.id)[0]?.x;
  if (!o) return;
  b.reserve = (b.reserve ?? 0) - need;
  c.cash -= need;
  toTreasury(o, need, 'reserveFund');
  aiTrace.on?.(w, c, 'reserveFund', b.typeId, b.methodId, 0, undefined, regionId);
}

/**
 * 마지막 공급자 지킴 (AI 판단, 2026-11-01 마이크로 시제품 microB S7, 2026-11-02 기본): 건물 b 의 남는 레벨(레벨 − 철거 대기)이 1 이하이고,
 * b 가 왕국에서 어떤 산출 상품을 내는 마지막 건물이며 (자동 건물 제외, 남는 레벨 > 0 인 건물만 센다), 왕국의 다른 건물(자동 제외)이 그 상품을 원료로 쓰면 true. 산출이 여럿이면 상품마다 본다.
 * 잠재 수요 선구 건물(latentPioneer)은 아직 쓰는 건물이 없어도 true (TUNE.aiLatentInput).
 * AI 철거 경로(reserveLevels 유보 철거)는 이런 건물을 헐지 않는다 (적자여도).
 * 이유 (마이크로 기본 세계, 시드 1~8): 공방이 유보 0·적자로 헐리면 공구가 끊겨 공구를 쓰는 건물이 차례로 무너졌다.
 * 소작지(자동 건물)가 같은 상품을 내도 세지 않는다. 공사 중인 새 생산 건물도 세지 않는다
 */
function lastPublicPort(w: World, b: Building): boolean {
  if (!w.config.atlasTiers || !b.stateOwned || b.typeId !== 'harbor' || b.level !== 1) return false;
  const realm = regionById(w,b.regionId).kingdomId;
  return !w.buildings.some(x => x !== b && x.typeId === 'harbor' && x.active &&
    x.level > (x.shrinking ?? 0) && regionById(w,x.regionId).kingdomId === realm);
}

function keepLast(w: World, b: Building): boolean {
  if (b.level - (b.shrinking ?? 0) > 1) return false;
  if (lastPublicPort(w,b)) return true;
  if (latentPioneer(w, b)) return true;
  const kingdomId = regionById(w, b.regionId).kingdomId;
  const goods = Object.keys(getMethod(b.typeId, b.methodId).outputs) as GoodId[];
  const others = new Set<GoodId>(), used = new Set<GoodId>();
  for (const x of w.buildings) {
    if (x === b || x.level - (x.shrinking ?? 0) <= 0 || BUILDING_BY_ID[x.typeId].auto || regionById(w, x.regionId).kingdomId !== kingdomId) continue;
    const m = getMethod(x.typeId, x.methodId);
    for (const g of goods) {
      if ((m.outputs[g] ?? 0) > 0) others.add(g);
      if ((m.inputs[g] ?? 0) > 0) used.add(g);
    }
  }
  return goods.some((g) => used.has(g) && !others.has(g));
}

const expanding = (w: World, b: Building) => w.constructions.some((k) => k.targetBuildingId === b.id);
/** 방식 바꾸기. 티어 세계에서는 1레벨 승급 공사라, 그 건물에 걸린 공사가 끝날 때까지 다시 시키지 않는다 */
export const switchMethod = (w: World, c: Company, b: Building, methodId: string): string | null =>
  w.config.atlasTiers && expanding(w, b) ? 'busy' : applyCommand(w, c.id, { type: 'setMethod', buildingId: b.id, methodId });
/** 짓기와 증설. 승급 공사가 걸린 건물은 끝날 때까지 늘리지 않는다 */
function orderBuild(w: World, c: Company, cmd: Extract<Command, { type: 'build' }> & { methodId: string }): string | null {
  const b = ownBuildingAt(w, c.id, cmd.regionId, cmd.typeId, cmd.methodId);
  return b && w.constructions.some((k) => k.upgrade && k.targetBuildingId === b.id) ? 'busy' : applyCommand(w, c.id, cmd);
}

/**
 * 모든 후보를 같은 기준으로: 장기 손익 / 공사비. 수익률이 기준의 1.25배를 넘는 가장 큰 덩어리를 고른다.
 * 학교는 schoolFree(schoolCash)로 짓고, 공사비 + 그 레벨 인건비 TUNE.treasuryLowWeeks 주치가 있어야 한다
 */
export function pickProject(w: World, c: Company, o: Outlook, free: number, blocked?: { best: Pick | null }, schoolFree = 0, call = 0): Pick | null {
  let best: Pick | null = null;
  // 후보의 AI 난수 키: (회사, 지역, 종류, 방식, 주, 이번 주 몇 번째 부름 call). 같은 주에 여러 번 불리므로(주에 startsPerWeek 번) 부름 순번을 넣어 부를 때마다 새로 흔든다
  const jitter = (tag: 'pick', regionId: number, typeId: string, methodId: string) =>
    aiRand(w, tag, keyCompany(c.id), keyRegion(regionId), keyStr(typeId), keyStr(methodId), keyWeek(w.tick), keyIdx(call));
  const pools = new Map<string, number>();
  // 지역 우선 투자 (민간): 그 지역 저택·금융가 금고(약정 뺀 돈). 좋아하지 않는 종류의 건물에는 TUNE.ownerTilt 배로 센다
  const local = new Map<number, Building[]>();
  const freeOf = new Map<number, number>();
  if (!c.state) for (const o of ownerBuildings(w, c.kingdomId)) {
    freeOf.set(o.id, Math.max(0, treasuryFree(w, o)));
    if (!local.has(o.regionId)) local.set(o.regionId, []);
    local.get(o.regionId)!.push(o);
  }
  const localFunds = (regionId: number, typeId: string) => (local.get(regionId) ?? []).reduce((a, o) => a + freeOf.get(o.id)! * (favours(o, typeId) ? 1 : TUNE.ownerTilt), 0);
  // 빚이 현금보다 많은 왕실은 생산 건물을 짓지 않는다 (정부 건물·학교는 그대로)
  const inDebt = c.state && c.debt > c.cash;
  const overLocal = (regionId: number, typeId: string, m: MethodDef, levels: number) => GOOD_IDS.some((g) => {
    const out = m.outputs[g] ?? 0;
    if (!(out > 0) || !GOODS[g].perishable) return false;
    const x = o.local(g, regionId);
    return out * levels * (1 + regionPerk(regionId, typeId, w)) > x.demand - x.supply;
  });
  for (const r of ownRegions(w, c)) {
    for (const t of BUILDING_TYPES) {
      if (t.id === 'builder' || !canBuildType(c, t) || (t.id === TRADING_POST && r.tradeLinks)) continue;
      if (inDebt && !isGovernment(t.id)) continue;
      // 생산 건물은 전망으로 짓지 않는다 (새 투자 planTrials, 증설·철거 reserveLevels). 정부 건물·무역소만 여기서 고른다
      if (!isGovernment(t.id) && t.id !== TRADING_POST) continue;
      // 기상 조건이 걸린 땅에는 짓지 않는다 (줄어든 산출과 오른 값은 일시적이다)
      if (harvestFactor(w, r.id, t.land) < 1) continue;
      const room = roomFor(w, r.id, t.id);
      // 무역소는 공사비에 금고에 묶는 돈(레벨당 tradeEscrowPerLevel)을 더해 센다
      const perLevel = constructionEstimate(w, c, t.id).cost + (t.id === TRADING_POST ? tradeEscrowPerLevel() : 0);
      const budget = t.methods.some((m) => m.seats) ? schoolFree : free;
      if (!Number.isFinite(perLevel) || budget < perLevel) continue;
      const sibs = w.buildings.filter((b) => b.companyId === c.id && b.regionId === r.id && b.typeId === t.id);
      const existing = sibs[0];
      if (existing?.shrinking) continue;
      // 한 회사는 지역마다 종류마다 건물 하나라 그 방식으로만 늘린다. TUNE.aiMixedMethods: 그 건물이 (manageBuildings 에서) 더 나은 방식으로 바꾸지 못했으면,
      // 기본가로 가장 나은 방식을 옆에 새 건물로 공사 하나에 MIXED_LEVELS 레벨까지 짓는다
      const topBase = TUNE.aiMixedMethods && existing ? availableMethods(c, t.id).reduce<MethodDef | null>((x, m) => (!x || baseValue(m, c) > baseValue(x, c) ? m : x), null) : null;
      const newMethod = (m: MethodDef) => !!existing && !sibs.some((b) => b.methodId === m.id);
      const otherMethod = (m: MethodDef) => newMethod(m) && !(m === topBase && sibs.every((b) => baseValue(getMethod(b.typeId, b.methodId), c) * 1.05 < baseValue(m, c)));
      // 땅이 없으면 1레벨 기준 수익률만 재 둔다 (땅 바꾸기 후보). 매장량이 없는 것은 땅을 비워도 못 지으므로 뺀다
      if (room < 1) {
        if (!blocked || (t.deposit && depositFree(w, r.id, t.deposit) < 1)) continue;
        for (const m of availableMethods(c, t.id)) {
          if (otherMethod(m)) continue;
          if (laborAvailability(w, r, m, 1, c.state, pools) < MIN_STAFFING()) continue;
          const e = m.seats ? schoolValuation(w, c, r, m, 1, schoolSeats(w, r.id)) : t.id === TRADING_POST ? tradeValuation(w, c, r, m, 1) : valueMethod(w, o, r, c, t.id, m, 1);
          const roi = (e.profit * TICKS_PER_YEAR) / perLevel;
          if (e.profit > 0 && roi > MIN_ROI() && (!blocked.best || roi > blocked.best.score)) blocked.best = { regionId: r.id, typeId: t.id, methodId: m.id, levels: 1, score: roi };
        }
        continue;
      }
      for (const m of availableMethods(c, t.id)) {
        if (otherMethod(m)) continue;
        const cap = newMethod(m) ? MIXED_LEVELS : Infinity;
        let choice: { levels: number; roi: number } | null = null, top: { levels: number; roi: number } | null = null;
        for (const levels of CHUNKS) {
          if (levels > room || levels > cap || budget < perLevel * levels) continue;
          if (m.seats && budget < (perLevel + wageCostOf(m, c.stateWages ?? c.wages, c.state) * TICKS_PER_WEEK * TUNE.treasuryLowWeeks) * levels) continue;
          // 지역 밖으로 못 나가는 상품(운송): 2레벨 이상 덩어리는 산출이 그 지역의 모자란 양(수요 − 공급, 공사 중 포함)을 넘지 않을 때만
          if (levels > 1 && overLocal(r.id, t.id, m, levels)) continue;
          const e = m.seats ? schoolValuation(w, c, r, m, levels, schoolSeats(w, r.id)) : t.id === TRADING_POST ? tradeValuation(w, c, r, m, levels) : valueMethod(w, o, r, c, t.id, m, levels);
          if (laborAvailability(w, r, m, levels, c.state, pools) < MIN_STAFFING()) continue;
          const roi = (e.profit * TICKS_PER_YEAR) / (perLevel * levels);
          if (e.profit <= 0) continue;
          if (roi <= MIN_ROI()) continue;
          if (!top || roi > top.roi) top = { levels, roi };
          if (!choice && roi > MIN_ROI() * 1.25) choice = { levels, roi };
        }
        const pick = choice ?? top;
        if (!pick) continue;
        // 지역 우선 투자: 그 지역 저택·금융가 돈으로 짓는 몫만큼 가산점
        const here = c.state ? 0 : Math.min(1, localFunds(r.id, t.id) / (perLevel * pick.levels));
        const score = pick.roi * (1 - AI_JITTER + jitter('pick', r.id, t.id, m.id) * 2 * AI_JITTER) * (1 + TUNE.localBias * here);
        if (!best || score > best.score) best = { regionId: r.id, typeId: t.id, methodId: m.id, levels: pick.levels, score };
      }
    }
  }
  return best;
}

/** 방금 넣은 내 공사(목록 맨 끝)를 내 공사 맨 앞으로 옮긴다 */
function toFront(w: World, c: Company) {
  const mine = w.constructions.filter((k) => k.companyId === c.id);
  const last = mine[mine.length - 1];
  if (last && mine.length > 1) applyCommand(w, c.id, { type: 'moveConstruction', constructionId: last.id, index: 0 });
}
