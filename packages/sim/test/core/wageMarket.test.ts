import { describe, expect, it } from 'vitest';
import { SKILLS, createWorld, moneyIdentity, step } from '../../src/index';
import { expectSameAfterReload, moneyDrift, reload, runTo } from '../helpers';

// 지역 시장 임금: 화폐 보존·결정성(저장/불러오기)이 지켜지고,
// 지역 임금이 없는 저장(옛 저장, 또는 회사 임금표 규칙으로 저장한 판)을 불러와도 시작 임금 규칙으로 채워 돈다.

describe('지역 시장 임금', () => {
  it('화폐 총량이 장부와 맞는다', () => {
    const w = createWorld(7);
    const m0 = moneyIdentity(w);
    let worst = 0;
    for (let i = 0; i < 360; i++) {
      step(w);
      worst = Math.max(worst, moneyDrift(w, m0));
    }
    expect(worst).toBeLessThan(1e-12);
    for (const r of w.regions) for (const s of SKILLS) expect(Number.isFinite(r.wages![s]) && r.wages![s] > 0).toBe(true);
  });

  it('저장/불러오기 해도 결과가 같다', () => {
    expectSameAfterReload(() => createWorld(42), [61], 150);
  });

  it('지역 임금이 없는 저장도 시작 임금 규칙으로 채워 돈다', () => {
    const w = createWorld(3);
    runTo(w, 30);
    const old = reload(w);
    for (const r of old.regions) { delete r.wages; delete r.wageAvg; delete r.stateWages; }
    runTo(old, 40);
    for (const r of old.regions) expect(r.wages && r.wageAvg).toBeTruthy();
  });
});
