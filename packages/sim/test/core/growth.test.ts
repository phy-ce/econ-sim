// 인구 증감 (DECISIONS 7-82): 모든 세계가 household.ts yearlyGrowth 하나를 쓰고, 꺼진 세계의 생활 충족은 그날 쓴 물건으로 잰다
import { describe, expect, it } from 'vitest';
import { CONSUMPTION_PER_CAPITA, GOODS, GOOD_IDS } from '../../src/data';
import { CELLS, LIVING_VALUE, livingOf, yearlyGrowth } from '../../src/household';
import { createWorld, step } from '../../src/index';
import type { GoodId, Pop, World } from '../../src/index';
import { getPop, growthWeekday, movePeople, updateGrowth } from '../../src/pops';

const SIZE = 1000, UNITS = SIZE * CONSUMPTION_PER_CAPITA;
/** 상품마다 기본가 값(소비 단위 1당)을 수량으로 */
const used = (v: Partial<Record<GoodId, number>>) => GOOD_IDS.map((g) => ((v[g] ?? 0) * UNITS) / GOODS[g].basePrice);
const living = (v: Partial<Record<GoodId, number>>, locked: GoodId[] = []) => livingOf(SIZE, used(v), locked);
const amount = (g: GoodId) => CELLS.filter((c) => c.tier === 'living' && c.goods.includes(g)).reduce((a, c) => a + c.amount, 0);

describe('인구 증감', () => {
  it('최고 연 3%, 식량이 없으면 −10%', () => {
    expect(yearlyGrowth(1, 1)).toBeCloseTo(0.03, 12);
    expect(yearlyGrowth(1, 0)).toBeCloseTo(0.01, 12);
    expect(yearlyGrowth(0, 0)).toBeCloseTo(-0.1, 12);
  });

  it('같은 물건은 필수 칸이 먼저 받고 남은 것만 생활 칸을 채운다', () => {
    const basic = CELLS.find((c) => c.tier === 'basic' && c.category === 'clothing')!.amount;
    expect(living({ cloth: basic })).toBe(0);
    expect(living({ cloth: basic + amount('cloth') / 2 })).toBeCloseTo(amount('cloth') / 2 / LIVING_VALUE, 12);
    // 넘치게 쓴 것은 세지 않는다
    expect(living({ cloth: 100 })).toBeCloseTo(amount('cloth') / LIVING_VALUE, 12);
    expect(living({ furniture: 100, food: 100, cloth: 100, paper: 100, transport: 100 })).toBeCloseTo(1, 12);
  });

  it('잠긴 상품 칸의 몫은 다른 생활 칸이 나눠 갖는다', () => {
    const open = LIVING_VALUE - amount('paper') - amount('transport');
    expect(living({ furniture: 100 }, ['paper', 'transport'])).toBeCloseTo(amount('furniture') / open, 12);
  });

  it('새 가계 규칙이 꺼진 세계도 이 식을 쓰고, living 이 없는 옛 저장도 이어진다', () => {
    const w = createWorld(3);
    for (const p of w.pops) delete p.living;
    for (let i = 0; i < 14; i++) step(w);
    expect(w.pops.every((p) => p.living !== undefined && p.living >= 0 && p.living <= 1 && Number.isFinite(p.size))).toBe(true);
    expect(w.pops.some((p) => p.living! > 0)).toBe(true);
  });

  const weekday = (w: World, p: Pop, seed = w.seed) => growthWeekday(seed, p.regionId, p.prof, w.buildings.find((b) => b.id === p.work)?.typeId ?? '');
  // 채점만 따로 돌린다: 날마다 식량을 정해 주고 updateGrowth 를 부른다
  const small = () => {
    const w = createWorld(3);
    w.pops = w.pops.slice(0, 1); w.tick = 0;
    const p = w.pops[0];
    delete p.life; delete p.unscored; p.size = 1000; p.living = 0;
    return { w, p };
  };
  const day = (w: World, food: number) => { for (const p of w.pops) p.food = food; updateGrowth(w); w.tick += 1; };
  /** 채점하고 하루 지난 날까지 돌려 빈 주에서 시작한다 */
  const settle = (w: World, p: Pop) => { while ((w.tick + 6) % 7 !== weekday(w, p)) day(w, 1); p.size = 1000; };

  it('채점 요일은 시드와 집단으로 정해지고 7일에 고르게 퍼진다', () => {
    const w = createWorld(52), count = new Array(7).fill(0), SEEDS = 300;
    for (let s = 1; s <= SEEDS; s++) for (const p of w.pops) count[weekday(w, p, s)]++;
    // 집단 백여 개로는 우연히 치우치므로 시드 여럿을 합쳐 본다: 요일마다 1/7 에서 5% 안
    for (const n of count) expect(Math.abs(n / ((w.pops.length * SEEDS) / 7) - 1)).toBeLessThan(0.05);
    // 시드가 다르면 요일도 다르다 (같을 확률 1/7)
    const same = w.pops.filter((p) => weekday(w, p, 53) === weekday(w, p)).length;
    expect(same / w.pops.length).toBeLessThan(0.3);
  });

  it('한 주 가운데 하루 굶은 것은 어느 날이든 7일 평균으로 센다', () => {
    const run = (foods: number[]) => { const { w, p } = small(); settle(w, p); for (const f of foods) day(w, f); return p; };
    const week = (hungry: number[]) => run([0, 1, 2, 3, 4, 5, 6].map((d) => (hungry.includes(d) ? 0 : 1)));
    const one = week([6]), all = week([0, 1, 2, 3, 4, 5, 6]);
    expect(one.size).toBeCloseTo(1000 * (1 + (7 * yearlyGrowth(6 / 7, 0)) / 360), 9);
    expect(week([0]).size).toBeCloseTo(one.size, 9);
    expect(all.size).toBeCloseTo(1000 * (1 + (7 * yearlyGrowth(0, 0)) / 360), 9);
    expect(one.growth).toBeGreaterThan(all.growth);
  });

  it('7일이 안 된 pop 은 실제로 센 날만 적용한다', () => {
    const { w, p } = small();
    w.tick = weekday(w, p) + 5; // 채점 요일까지 3일
    for (let d = 0; d < 3; d++) day(w, 0.5);
    expect(p.size).toBeCloseTo(1000 * (1 + (3 * yearlyGrowth(0.5, 0)) / 360), 9);
    expect(p.unscored!.days).toBe(0);
  });

  it('사람이 옮겨도 아직 쓰지 않은 날이 빠지거나 두 번 세이지 않는다', () => {
    const { w, p } = small();
    const to = getPop(w, p.regionId, p.prof, 987654);
    to.size = 500; to.living = 0;
    const total = (k: 'days' | 'food') => w.pops.reduce((a, x) => a + x.size * (x.unscored?.[k] ?? 0), 0);
    p.unscored = { days: 5, food: 2, living: 0 }; to.unscored = { days: 1, food: 1, living: 0 };
    const days = total('days'), food = total('food');
    movePeople(w, p, to, 100);
    expect(total('days')).toBeCloseTo(days, 6);
    expect(total('food')).toBeCloseTo(food, 6);
    // 다 옮겨 출발 pop 이 비어도 그대로다
    movePeople(w, p, to, 1e9);
    expect(p.size).toBe(0);
    expect(total('days')).toBeCloseTo(days, 6);
    expect(total('food')).toBeCloseTo(food, 6);
  });

  it('주 중간에 저장하고 불러와도 같다', () => {
    const a = createWorld(3);
    for (let i = 0; i < 10; i++) step(a);
    const b = JSON.parse(JSON.stringify(a)) as World;
    for (let i = 0; i < 9; i++) { step(a); step(b); }
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});
