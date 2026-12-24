import { expect, it } from 'vitest';
import { createWorld, moneyIdentity, step, totalMoney } from '../../src/index';

// 싼 곡물 더 사 먹기 (TUNE.grainSurplusCap, 기본 켬, DECISIONS 7-51)
it('화폐가 보존되고 남는 식량이 실제로 생긴다', () => {
  const w = createWorld(3);
  const m0 = moneyIdentity(w);
  let worst = 0;
  for (let i = 0; i < 240; i++) {
    step(w);
    worst = Math.max(worst, Math.abs(moneyIdentity(w) - m0) / Math.max(1, totalMoney(w)));
  }
  expect(worst).toBeLessThan(1e-12);
  expect(w.pops.some((p) => (p.foodSurplus ?? 0) > 0)).toBe(true);
});
