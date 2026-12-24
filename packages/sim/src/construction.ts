// 공사비 추정과 건축사무소 수수료
import { BUILDING_BY_ID, MAX_POINTS_PER_LEVEL_DAY, getMethod, buildPointsOf } from './data';
import type { Building, Company, World } from './types';
import { regionById, wagesAt, efficiency, estimateMethod, companyById } from './economy';

/**
 * 건축사무소 방식의 이익률 (매출 대비): 방식 단계에 따라 30% + 단계 × 10% (목조 30%, 목재 비계 40%, 철골 50%).
 * 2026-12-24 사용자가 세트 여섯 비교(DECISIONS 7-78)에서 E안을 골랐다 (7-79, 그 전 20/30/40%). 방식 사다리(단계마다 이익 ×2)와는 다르다.
 */
const OFFICE_MARGIN = { base: 0.3, step: 0.1 };
export function officeMargin(methodId: string): number {
  const i = BUILDING_BY_ID.builder.methods.findIndex((m) => m.id === methodId);
  return OFFICE_MARGIN.base + OFFICE_MARGIN.step * Math.max(0, i);
}

/**
 * 건축사무소 수수료 배율: 다 돌 때의 비용 × 이 값 = 비용 ÷ (1 − 이익률). 포인트당 값은 officePrice 가 정하고, 왕실 공사도 같은 값을 낸다
 */
export function officeFeeMult(methodId: string): number {
  return 1 / (1 - officeMargin(methodId));
}

interface ConstructionEstimate {
  pointsPerDay: number;
  costPerDay: number;
  days: number;
  cost: number;
  required: number;
  /** 이 회사가 내는 돈 ÷ 다 돌 때의 사무소 운영비: 민간은 수수료 배율(사무소 방식별 officeFeeMult 의 운영비 가중 평균), 왕실은 자기 사무소가 지은 몫만큼 1 에 가깝다 (그 이익이 국고로 돌아온다) */
  feeMult: number;
  /** 포인트당 값 (officePrice, 공사가 실제로 내는 값)과 다 돌 때의 포인트당 운영비 */
  feePerPoint: number;
  costPerPoint: number;
}

/** 회사의 건축사무소로 이 건물 1레벨을 지을 때 걸리는 날과 비용 추정 */
/** 이 회사의 공사가 들어가는 공사 명단의 주인: 그 왕국 왕실. 왕국의 건축사무소는 주인이 누구든 이 명단을 함께 짓는다 (officesOf) */
export function builderOf(w: World, c: Company): Company {
  if (c.state) return c;
  const k = w.kingdoms.find((x) => x.id === c.kingdomId);
  return (k && companyById(w, k.governmentId)) ?? c;
}

/** 공사 명단의 주인 builder(왕실)의 왕국에 있는 건축사무소 모두 (왕실 것과 민간 것, 2026-12-23 사용자) */
export function officesOf(w: World, builder: Company): Building[] {
  const out: Building[] = [];
  for (const b of w.buildings) if (getMethod(b.typeId, b.methodId).construction && regionById(w, b.regionId).kingdomId === builder.kingdomId) out.push(b);
  return out;
}

/** 사무소 하나가 일꾼과 자재를 다 받고 다 돌 때의 하루 포인트·임금·자재비 (지금 임금과 지금 그 지역 시장 가격) */
export function officeFull(w: World, b: Building, owner: Company, wages = wagesAt(owner, b.typeId, w, b.regionId)) {
  const e = estimateMethod(w, b.regionId, b.typeId, b.methodId, wages, owner.state);
  return { points: getMethod(b.typeId, b.methodId).construction! * b.level * efficiency(b), wages: e.wageCost * b.level, inputs: e.inputCost * b.level };
}

/**
 * 왕국의 공사 포인트당 값 (하나뿐이다. 2026-12-24 사용자): 다 돌 때의 비용 ÷ (1 − 이익률) ÷ 그때의 포인트. 사무소가 여럿이면 모두 더해 나눈다.
 * 놀거나 자재가 모자라도 값은 그대로이고, 그 손해는 사무소가 진다. cost 는 이익률을 빼고 센 포인트당 비용
 */
export function officePrice(w: World, builder: Company): { fee: number; cost: number } {
  let points = 0, cost = 0, fee = 0;
  for (const b of officesOf(w, builder)) {
    const owner = companyById(w, b.companyId);
    if (!owner || !b.active) continue;
    const f = officeFull(w, b, owner), c = f.wages + f.inputs;
    points += f.points; cost += c; fee += c * officeFeeMult(b.methodId);
  }
  return points > 0 ? { fee: fee / points, cost: cost / points } : { fee: 0, cost: 0 };
}

/** withEstimateCache 안에서는 사무소 합계를 사무소마다 한 번만 센다 (그동안 건물이 안 바뀌는 구간에서만 쓴다) */
let officeCache: Map<number, { pointsPerDay: number; costPerDay: number; ownPoints: number; price: { fee: number; cost: number } }> | null = null;
export function withEstimateCache<T>(fn: () => T): T {
  const outer = officeCache;
  officeCache = new Map();
  try { return fn(); } finally { officeCache = outer; }
}

function officeTotals(w: World, builder: Company) {
  const hit = officeCache?.get(builder.id);
  if (hit) return hit;
  let pointsPerDay = 0, costPerDay = 0, ownPoints = 0;
  for (const b of officesOf(w, builder)) {
    const owner = companyById(w, b.companyId);
    if (!owner || !b.active) continue;
    const m = getMethod(b.typeId, b.methodId);
    const st = b.idle ? 1 : Math.max(0.3, b.last.staffing);
    const points = m.construction! * b.level * b.utilization * st * efficiency(b);
    pointsPerDay += points;
    if (owner === builder) ownPoints += points;
    const f = officeFull(w, b, owner);
    costPerDay += (f.wages + f.inputs) * b.utilization * st;
  }
  const t = { pointsPerDay, costPerDay, ownPoints, price: officePrice(w, builder) };
  officeCache?.set(builder.id, t);
  return t;
}

export function constructionEstimate(w: World, c: Company, typeId: string): ConstructionEstimate {
  const required = buildPointsOf(typeId);
  const builder = builderOf(w, c);
  const { pointsPerDay, costPerDay, ownPoints, price } = officeTotals(w, builder);
  // 한 공사는 레벨당 하루 MAX_POINTS_PER_LEVEL_DAY 까지만 받는다. 비용은 쓴 포인트 × 포인트당 값(officePrice)이다.
  // costPerDay 는 사무소 운영비, cost 는 이 회사가 실제로 내는 돈 (민간은 수수료, 왕실은 다 돌 때의 사무소 운영비)
  // 왕실은 자기 사무소가 지은 몫의 이익만 돌려받는다 (수수료는 포인트 비율로 나눈다)
  const fee = price.cost > 0 ? price.fee / price.cost : 1;
  const feeMult = builder === c ? (ownPoints < pointsPerDay ? fee - (fee - 1) * ownPoints / pointsPerDay : 1) : fee;
  const days = pointsPerDay > 0 ? required / Math.min(pointsPerDay, MAX_POINTS_PER_LEVEL_DAY) : Infinity;
  return { pointsPerDay, costPerDay, days, cost: pointsPerDay > 0 ? required * price.cost * feeMult : Infinity, required, feeMult, feePerPoint: price.fee, costPerPoint: price.cost };
}

export function hasBuilder(w: World, c: Company): boolean {
  const builder = builderOf(w, c);
  return w.buildings.some((b) => getMethod(b.typeId, b.methodId).construction && regionById(w, b.regionId).kingdomId === builder.kingdomId);
}
