import { describe, expect, it } from 'vitest';
import {
  BASIC_SEAT_SHARE, BASIC_YEARS, GENERATION_LOSS, HIGHER_YEARS, TUNE, WORKFORCE_RATIO, basicOf, createWorld, higherOf, kingdomSchooled,
  moneyIdentity, researchPoints, schooling, step, updateSchooling, workforce,
} from '../../src/index';
import type { World } from '../../src/index';

const fresh = (): World => {
  const w = createWorld(3, { withPlayer: false });
  for (let d = 0; d < 7; d++) step(w);
  return w;
};
const total = (w: World, f: typeof basicOf) => w.pops.reduce((a, p) => a + f(p), 0);

describe('학교와 자격 (DESIGN 3.3)', () => {
  it('하루 졸업자 = 정원 × 과정 몫 × 노동 인구 비율 ÷ 과정 날 수, 학생은 노동 인구를 줄이지 않는다', () => {
    const w = fresh();
    const taught = [...schooling(w).values()].filter((s) => s.seats > 0);
    expect(taught.length).toBeGreaterThan(0);
    for (const s of taught) {
      expect(s.basicDay).toBeCloseTo((s.seats * BASIC_SEAT_SHARE * WORKFORCE_RATIO) / (BASIC_YEARS * 360), 9);
      expect(s.higherDay).toBeCloseTo((s.seats * (1 - BASIC_SEAT_SHARE) * WORKFORCE_RATIO) / (HIGHER_YEARS * 360), 9);
    }
    const people = w.pops.map(workforce), money = moneyIdentity(w);
    updateSchooling(w);
    expect(w.pops.map(workforce)).toEqual(people);
    expect(moneyIdentity(w)).toBe(money);
  });

  it('학교가 없으면 일하지 않는 졸업자만 세대교체로 준다', () => {
    const w = fresh();
    for (const b of w.buildings) if (b.typeId === 'school') b.active = false;
    const idle = (f: typeof basicOf, prof: string[]) => w.pops.reduce((a, p) => a + (prof.includes(p.prof) ? 0 : f(p)), 0);
    const b0 = idle(basicOf, ['skilled', 'expert']), h0 = idle(higherOf, ['expert']);
    const worker = w.pops.filter((p) => p.prof === 'skilled').reduce((a, p) => a + basicOf(p), 0);
    for (let d = 0; d < 360; d++) updateSchooling(w);
    // 고등 졸업자는 기초에도 들어가므로 둘은 같은 비율로 준다. 하루씩 나눠 줄어 해마다 2% 보다 조금 적다
    expect(idle(basicOf, ['skilled', 'expert']) / b0).toBeCloseTo(1 - GENERATION_LOSS, 3);
    expect(idle(higherOf, ['expert']) / h0).toBeCloseTo(1 - GENERATION_LOSS, 3);
    expect(w.pops.filter((p) => p.prof === 'skilled').reduce((a, p) => a + basicOf(p), 0)).toBe(worker);
  });

  it('졸업자는 노동 인구를 넘지 않고 고등 졸업자는 기초 졸업자에 든다', () => {
    const w = fresh();
    for (const b of w.buildings) if (b.typeId === 'school') b.level = 500;
    const before = total(w, basicOf);
    for (let d = 0; d < 400; d++) updateSchooling(w);
    expect(total(w, basicOf)).toBeGreaterThan(before);
    for (const p of w.pops) {
      expect(basicOf(p)).toBeLessThanOrEqual(workforce(p));
      expect(higherOf(p)).toBeLessThanOrEqual(basicOf(p));
      expect(p.quals.expert ?? 0).toBeLessThanOrEqual(p.prof === 'skilled' ? workforce(p) : (p.quals.skilled ?? 0) + 1e-6 + (p.prof === 'expert' ? Infinity : 0));
    }
  });

  it('주간 연구 = 기본 + 고등 졸업자 비율', () => {
    const w = fresh();
    for (const k of w.kingdoms) expect(researchPoints(w, k.id)).toBeCloseTo(TUNE.researchBase + TUNE.researchPerHigher * kingdomSchooled(w, k.id).higher * 100, 9);
  });
});
