// cli 스크립트가 같이 쓰는 작은 함수
import { GOODS, SKILL_DEFS, overrideTune } from '../src/data';
import { createWorld } from '../src/index';
import type { MicroBuilding } from '../src/lab/micro';
import type { GoodId, MethodDef, Skill } from '../src/types';

/** 명령줄 `--k 값` (없으면 d) */
export const arg = (k: string, d: string) => { const i = process.argv.indexOf('--' + k); return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : d; };

/** 진단 스크립트의 공통 시작: 인자 '<TUNE JSON>' [seed] [years], AI 만 있는 세계 */
export function tunedWorld(name: string, defaultYears: number) {
  overrideTune(JSON.parse(process.argv[2] ?? '{}'), name);
  const seed = Number(process.argv[3] ?? 1), years = Number(process.argv[4] ?? defaultYears);
  return { seed, years, w: createWorld(seed, { withPlayer: false }) };
}

/** --build "farm=2,textile:textile_hand=1,builder=1@crown" → 시작 건물 (빈 문자열이면 기본 MICRO_DEFAULT_BUILDINGS) */
export const parseBuildings = (s: string): MicroBuilding[] | undefined => (s ? s.split(',').map((x) => {
  const [lhs, rhs] = x.split('='); const [type, method] = lhs.split(':'); const [lv, owner] = rhs.split('@');
  return { type, ...(method ? { method } : {}), levels: Number(lv), ...(owner === 'crown' ? { owner: 'crown' as const } : {}) };
}) : undefined);

/** --typescale "workshop=0.15,textile=0.25" (micro.ts MicroOptions.typeScale) */
export const parseTypeScale = (s: string): Record<string, number> | undefined =>
  (s ? Object.fromEntries(s.split(',').map((x) => { const [k, v] = x.split('='); return [k, Number(v)]; })) : undefined);

/** --preset labor: 노동시장 검증용 살아 있는 세계 (건물이 적자로 헐리지 않는다) */
export const LABOR_PRESET = { typescale: 'workshop=0.15,textile=0.25,fiber_farm=0.25', tune: { shrinkWeeks: 1e9, tradeShrinkWeeks: 1e9 } };

export const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : '-');
export const pad = (s: string, n: number) => s.padStart(n);

export const sumOf = <K extends string>(o: Partial<Record<K, number>>, f: (k: K, n: number) => number) => (Object.entries(o) as [K, number][]).reduce((a, [k, n]) => a + f(k, n), 0);
/** 방식 1레벨의 기본 임금 합, 기본가 원료비, 기본가 매출 */
export const wageOf = (m: MethodDef) => sumOf(m.workers as Record<Skill, number>, (s, n) => n * SKILL_DEFS[s].baseWage);
export const inputOf = (m: MethodDef) => sumOf(m.inputs as Record<GoodId, number>, (g, q) => q * GOODS[g].basePrice);
export const revOf = (m: MethodDef) => sumOf(m.outputs as Record<GoodId, number>, (g, q) => q * GOODS[g].basePrice);
