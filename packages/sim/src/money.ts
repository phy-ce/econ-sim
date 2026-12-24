// 화폐 총량, 총생산, 국채
import { ABS_LIMITS } from './data';
import type { Company, World } from './types';
import { regionById } from './economy';

// ---------------------------------------------------------------- 돈

/** 화폐 총량: 주인 없는 돈(fund)과 돈을 가진 모든 계정의 합. 돈을 가진 계정을 새로 두면 여기에 넣는다 (더하는 순서를 바꾸면 합의 비트가 달라진다) */
export function totalMoney(w: World): number {
  let t = w.fund;
  t += w.traders.cash;
  for (const c of w.companies) t += c.cash;
  for (const p of w.pops) t += p.savings;
  for (const b of w.buildings) if (b.cash !== undefined) t += b.cash;
  for (const k of w.constructions) if (k.escrow !== undefined) t += k.escrow;
  return t;
}

/** 국가가 지금까지 새로 만든 돈 (주조 + 국채 발행 − 상환 − 이자 − 상한 소멸) */
export function netMinted(w: World): number {
  const m = w.mint;
  return m.minted + m.issued - m.retired - m.interest;
}

/** 대륙 안의 화폐 + 해외 계정 − 국가가 만든 돈 = 항상 일정해야 한다 (검증용) */
export function moneyIdentity(w: World): number {
  return totalMoney(w) - netMinted(w);
}

/** 왕국의 연간 총생산: 그 왕국 pop 의 소득 합 × 1년 */
export function kingdomGdp(w: World, kingdomId: number): number {
  let daily = 0;
  for (const p of w.pops) if (regionById(w, p.regionId).kingdomId === kingdomId) daily += p.gdpEma ?? p.incomeEma;
  return daily * 360;
}

/**
 * 왕실만 빌린다: 국고가 모자라면 국채를 찍어 빌리고(새 돈), 남으면 갚는다(그 돈은 사라진다). 민간 상회는 빌리지 않는다 (한도 0).
 * 국채 한도 = 기본 한도 + 연간 총생산 × STATE_CREDIT_GDP
 */
export const BASE_CREDIT = ABS_LIMITS.baseCredit;
/** 국채 한도 = 연간 총생산 × 이 비율 */
export const STATE_CREDIT_GDP = 0.25;
export function creditLimit(w: World, c: Company): number {
  return c.state ? ABS_LIMITS.baseCredit + kingdomGdp(w, c.kingdomId) * STATE_CREDIT_GDP : 0;
}

/** 왕실이 국채를 찍어 빌린다. 민간은 0 (빌리지 않는다) */
export function borrow(w: World, c: Company, amount: number): number {
  if (!c.state) return 0;
  const take = Math.max(0, Math.min(amount, creditLimit(w, c) - c.debt));
  if (take <= 0) return 0;
  w.mint.issued += take;
  c.cash += take;
  c.debt += take;
  return take;
}

/** 왕실이 국채를 갚는다 (갚은 돈은 사라진다) */
export function repay(w: World, c: Company, amount: number): number {
  const pay = Math.max(0, Math.min(amount, c.debt, c.cash));
  c.cash -= pay;
  c.debt -= pay;
  w.mint.retired += pay;
  return pay;
}
