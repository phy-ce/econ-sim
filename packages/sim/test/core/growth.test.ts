// 인구 증감 (DECISIONS 7-82): 모든 세계가 household.ts yearlyGrowth 하나를 쓰고, 꺼진 세계의 생활 충족은 그날 쓴 물건으로 잰다
import { describe, expect, it } from 'vitest';
import { CONSUMPTION_PER_CAPITA, GOODS, GOOD_IDS } from '../../src/data';
import { CELLS, LIVING_VALUE, livingOf, yearlyGrowth } from '../../src/household';
import { createWorld, growthAt, step } from '../../src/index';
import type { GoodId } from '../../src/index';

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
    for (const p of w.pops) expect(growthAt(p)).toBeCloseTo(yearlyGrowth(p.food, p.living!) / 360, 15);
  });
});
