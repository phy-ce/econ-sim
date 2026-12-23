import type { Building, GoodId, Kingdom, World } from './types';

/** 관세율 기본값 (도착 왕국이 따로 정하지 않은 상품) */
export const DEFAULT_TARIFF = 0.1;
export function kingdomById(w: World, id: number): Kingdom {
  for (const k of w.kingdoms) if (k.id === id) return k;
  throw new Error(`unknown kingdom ${id}`);
}

/** 지역이 속한 왕국 id (없는 지역은 0) */
export function kingdomOf(w: World, regionId: number): number {
  for (const r of w.regions) if (r.id === regionId) return r.kingdomId ?? 0;
  return 0;
}

/**
 * 화물이 from 에서 to 로 갈 때 붙는 관세율 (화물가 대비). 같은 왕국이면 0.
 * 도착 왕국의 상품별 관세율을 쓴다.
 */
export function borderCost(w: World, from: number, to: number, good: GoodId): number {
  const a = kingdomOf(w, from), b = kingdomOf(w, to);
  if (a === b || b === 0) return 0;
  const k=kingdomById(w,b);
  const exception=k.partnerImports?.[a]?.[good];
  if (exception?.blocked ?? k.importBans?.[good]) return Infinity;
  return exception?.rate ?? k.tariff[good] ?? DEFAULT_TARIFF;
}

/** 진단용 돈 흐름 누계 (저장하지 않고 sim 이 읽지 않는다): '<흐름>.<manor|finance>' → 금액. cli 가 읽고 비운다 */
export const FLOW: Record<string, number> = {};
export function flow(tag: string, amount: number) { FLOW[tag] = (FLOW[tag] ?? 0) + amount; }

/** 소유 건물(저택·금융가) 금고에 넣는다 (tag: 진단용 흐름 이름) */
export function toTreasury(o: Building, amount: number, tag = 'other') {
  if (amount <= 0) return;
  o.cash = (o.cash ?? 0) + amount;
  flow(`${tag}.${o.typeId}`, amount);
}

/** 지역 금융가 금고에 넣는다 (주인 없는 돈·남는 현금이 가는 곳). 금융가가 없으면 주인 없는 돈으로 */
export function toFinance(w: World, regionId: number, amount: number, tag = 'other') {
  if (amount <= 0) return;
  const f = w.buildings.find((x) => x.regionId === regionId && x.typeId === 'finance');
  if (f) toTreasury(f, amount, tag); else w.fund += amount;
}

/** 관세 수입을 받는 곳: 도착 왕국의 국고 (국영 회사 현금) */
export function payTariff(w: World, to: number, amount: number, good?: string, from?: number) {
  if (amount <= 0) return;
  const k = w.kingdoms.find((x) => x.id === kingdomOf(w, to));
  const gov = k && w.companies.find((c) => c.id === k.governmentId);
  if (gov) {
    gov.cash += amount; k!.revenueWeek += amount; k!.tariffWeek = (k!.tariffWeek ?? 0) + amount;
    // 화면 전용 나누기 (예산 미리보기 관세 줄 자세히 보기)
    const by = (k!.tariffWeekBy ??= {});
    if (good) by[`g:${good}`] = (by[`g:${good}`] ?? 0) + amount;
    if (from != null) by[`k:${kingdomOf(w, from)}`] = (by[`k:${kingdomOf(w, from)}`] ?? 0) + amount;
  }
  else w.fund += amount;
}
