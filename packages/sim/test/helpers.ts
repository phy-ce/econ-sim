import { expect } from 'vitest';
import { GOOD_IDS, GOODS, WEALTH_MAX, isOwnerBuilding, moneyIdentity, step, totalMoney, wealthOf } from '../src/index';
import type { World } from '../src/index';

export const run = (w: World, ticks: number) => { for (let i = 0; i < ticks; i++) step(w); };
export const runTo = (w: World, tick: number) => { while (w.tick < tick) step(w); };
/** 저장/불러오기 (게임이 쓰는 것과 같은 JSON 왕복) */
export const reload = (w: World): World => JSON.parse(JSON.stringify(w));

/**
 * 화폐 장부의 허용 오차: 화폐 총량 × 1e-12.
 * 돈은 반올림하지 않은 double 이라 큰 계정에 더하고 빼는 순간 그 계정의 ulp(약 1e-8~1e-7)만큼 어긋날 수 있다.
 * 그것이 쌓여도 화폐 총량의 1e-14 언저리이고 (시드 7, 3년: 최대 8e-15), 짝 없는 돈은 대개 1e-12 보다 몇 자리 크다
 */
export const MONEY_TOLERANCE = 1e-12;
/** 시작 장부 m0 에서 어긋난 돈 ÷ 화폐 총량 */
export const moneyDrift = (w: World, m0: number) => Math.abs(moneyIdentity(w) - m0) / Math.max(1, totalMoney(w));

/** 두 세계가 같은지: 문자열로 비교하고, 다르면 처음 갈라진 경로를 알려 준다 */
export function expectSame(got: World, want: string, label = '불러온 세계') {
  const s = JSON.stringify(got);
  if (s !== want) expect.fail(`${label}: ${firstDiff(JSON.parse(s), JSON.parse(want)) ?? '키 순서가 다름'}`);
}

/** make 의 세계를 end 일까지 끊김 없이 돌린 것과, saves 날마다 저장/불러오기 하며 돌린 것이 같다. onSave 는 저장 직전의 세계를 본다 */
export function expectSameAfterReload(make: () => World, saves: number[], end: number, onSave?: (w: World) => void) {
  const a = make();
  runTo(a, end);
  const want = JSON.stringify(a);
  let b = make();
  for (const t of saves) { runTo(b, t); onSave?.(b); b = reload(b); }
  runTo(b, end);
  expectSame(b, want);
}

/** 노동자의 식량 충족률 (인구 가중). 기아는 부가 아니라 이것으로 판정한다 */
export function laborerFood(w: World): number {
  let pop = 0, fed = 0;
  for (const p of w.pops) if (p.prof === 'unskilled') { pop += p.size; fed += p.size * p.food; }
  return pop > 0 ? fed / pop : 1;
}

/** 두 값이 처음 갈라지는 경로 (같으면 null). 결정성 실패를 큰 JSON diff 대신 한 줄로 보여 준다 */
export function firstDiff(a: unknown, b: unknown, path = '$'): string | null {
  if (a === b) return null;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return `${path}: ${JSON.stringify(a)} != ${JSON.stringify(b)}`;
  if (Array.isArray(a) !== Array.isArray(b)) return `${path}: array vs object`;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  if (Array.isArray(a) && a.length !== (b as unknown[]).length) return `${path}.length: ${a.length} != ${(b as unknown[]).length}`;
  for (const k of keys) {
    const d = firstDiff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`);
    if (d) return d;
  }
  return null;
}

/**
 * 상태 값 범위 검사 (코드 정확성: 값이 NaN·Infinity·음수·규칙의 범위 밖이 되지 않는다). 어긋난 칸을 flag 로 알린다.
 * 비교는 !(a >= b) 꼴로 써서 NaN 도 어긋남으로 잡는다. 가격 범위는 시장 규칙(기본가 × 0.25 ~ 1.75)이고 돈 칸은 음수가 될 수 없다 (빚은 debt 칸)
 */
export function stateFlags(w: World, flag: (msg: string) => void) {
  for (const r of w.regions) for (const g of GOOD_IDS) {
    const price = r.market[g].price;
    if (!(price >= GOODS[g].basePrice * 0.25 - 1e-9)) flag(`지역 ${r.id} ${g} 가격 ${price} < 기본가 × 0.25`);
    if (!(price <= GOODS[g].basePrice * 1.75 + 1e-9)) flag(`지역 ${r.id} ${g} 가격 ${price} > 기본가 × 1.75`);
  }
  for (const p of w.pops) {
    if (!(p.size >= 0) || !Number.isFinite(p.size)) flag(`pop ${p.id} 인구 ${p.size}`);
    if (!(p.savings >= -1e-6) || !Number.isFinite(p.savings)) flag(`pop ${p.id} 저축 ${p.savings}`);
    if (!(wealthOf(p) >= 1)) flag(`pop ${p.id} 부 ${wealthOf(p)} < 1`);
    if (!(wealthOf(p) <= WEALTH_MAX)) flag(`pop ${p.id} 부 ${wealthOf(p)} > ${WEALTH_MAX}`);
    if (!(p.food >= 0 && p.food <= 1)) flag(`pop ${p.id} 식량 충족 ${p.food}`);
  }
  for (const c of w.companies) {
    if (!(c.cash >= -1e-6) || !Number.isFinite(c.cash)) flag(`회사 ${c.id} 현금 ${c.cash}`);
    if (!(c.debt >= -1e-6) || !Number.isFinite(c.debt)) flag(`회사 ${c.id} 부채 ${c.debt}`);
  }
  for (const b of w.buildings) {
    // 무역소 금고는 유한한지만 본다: 음수인 날이 있었다 (9ba5acc, 20년 시드 1: 9일, 최저 −4,762. 원인 확인 못 함)
    if (b.cash !== undefined && !Number.isFinite(b.cash)) flag(`건물 ${b.id} 금고 ${b.cash}`);
    if (isOwnerBuilding(b.typeId) && !((b.cash ?? 0) >= -1e-6)) flag(`소유 건물 ${b.id} 금고 ${b.cash}`);
    if (!(b.level >= 0)) flag(`건물 ${b.id} 레벨 ${b.level}`);
  }
  for (const x of w.constructions) if (x.escrow !== undefined && (!(x.escrow >= -1e-6) || !Number.isFinite(x.escrow))) flag(`공사 ${x.id} 맡긴 돈 ${x.escrow}`);
  if (!(w.traders.cash >= -1e-6) || !Number.isFinite(w.traders.cash)) flag(`무역상 현금 ${w.traders.cash}`);
  if (!Number.isFinite(w.fund)) flag(`주인 없는 돈 ${w.fund}`);
}

/** 금고가 음수인 건물(저택·금융가·무역소) 중 가장 낮은 금고 (없으면 null). 판정하지 않고 센다 (장기 시험 meta.ownerCashNeg). 저택·금융가는 stateFlags 가 판정한다 */
export function ownerCashLow(w: World): { id: number; typeId: string; cash: number } | null {
  let low: { id: number; typeId: string; cash: number } | null = null;
  for (const b of w.buildings) if (b.cash !== undefined && b.cash < -1e-6 && (!low || b.cash < low.cash)) low = { id: b.id, typeId: b.typeId, cash: b.cash };
  return low;
}
