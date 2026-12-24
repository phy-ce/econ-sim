import { afterAll, describe, expect, it } from 'vitest';
import { SCRIPTED_HARVESTS, SKILLS, createWorld, harvestFactor, moneyIdentity, step } from '../../src/index';
import { PREMIUM_MAX } from '../../src/aiPolicy';
import { expectSameAfterReload, moneyDrift } from '../helpers';

// AI 상회 웃돈(aiPolicy.ts adjustPremium)이 있는 기본 세계에서 화폐 보존·결정성(저장/불러오기)이 지켜지고 웃돈이 범위 안에 있다.
// 정해 둔 흉작(SCRIPTED_HARVESTS)은 그 지역·기간에만 산출을 깎는다
afterAll(() => { SCRIPTED_HARVESTS.length = 0; });

describe('AI 상회 웃돈과 정해 둔 흉작', () => {
  it('화폐 총량이 장부와 맞고 웃돈이 0~상한 안이다', () => {
    const w = createWorld(1);
    const m0 = moneyIdentity(w);
    let worst = 0;
    for (let i = 0; i < 300; i++) {
      step(w);
      worst = Math.max(worst, moneyDrift(w, m0));
    }
    expect(worst).toBeLessThan(1e-12);
    const firms = w.companies.filter((c) => !c.state && !c.isPlayer);
    expect(firms.some((c) => c.aiPremium && Object.keys(c.aiPremium).length > 0)).toBe(true);
    for (const c of firms) for (const x of Object.values(c.aiPremium ?? {})) for (const s of SKILLS) {
      expect(x.off[s]).toBeGreaterThanOrEqual(0);
      expect(x.off[s]).toBeLessThanOrEqual(PREMIUM_MAX);
    }
  });

  it('저장/불러오기 해도 결과가 같다', () => {
    expectSameAfterReload(() => createWorld(2), [203], 260);
  });

  it('정해 둔 흉작은 그 지역·기간의 소작지·농지만 깎는다', () => {
    const w = createWorld(3);
    const r = w.regions[0], other = w.regions[1];
    SCRIPTED_HARVESTS.push({ kind: 'drought', lands: ['arable'], intensity: 4, cut: 0.2, origin: r.id, regionId: r.id, start: 10, end: 20 });
    expect(harvestFactor(w, r.id, 'arable', 15)).toBeCloseTo(0.8, 12);
    expect(harvestFactor(w, r.id, 'forest', 15)).toBe(1);
    expect(harvestFactor(w, other.id, 'arable', 15) === 0.8).toBe(false);
    expect(harvestFactor(w, r.id, 'arable', 20) === 0.8).toBe(false);
    SCRIPTED_HARVESTS.length = 0;
  });
});
