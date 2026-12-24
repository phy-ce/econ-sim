import { afterAll, describe, expect, it } from 'vitest';
import { TUNE, createWorld, moneyIdentity, step } from '../../src/index';
import { MONEY_TOLERANCE, expectSameAfterReload, moneyDrift } from '../helpers';

// 끈 채로 두는 스위치를 켠 세계: 소작지 여유(tenantSlack), 저축을 부에 넣기(wealthSavWeeks), 증설 확률 1. 화폐 보존과 결정성(저장/불러오기, Region.tenantFill0 포함)이 지켜진다
const ON = { tenantSlack: 0.5, wealthSavWeeks: 52, reserveGrowMax: 1 };
const saved = Object.fromEntries(Object.keys(ON).map((k) => [k, (TUNE as Record<string, unknown>)[k]]));
Object.assign(TUNE, ON);
afterAll(() => { Object.assign(TUNE, saved); });

const END = 480;

describe('꺼 둔 스위치를 모두 켠 세계', () => {
  it('화폐 총량이 장부와 맞고, 소작지 기준 채움이 첫 수확에 생긴다', () => {
    const w = createWorld(42);
    const m0 = moneyIdentity(w);
    let worst = 0;
    while (w.tick < END) {
      step(w);
      worst = Math.max(worst, moneyDrift(w, m0));
    }
    expect(worst).toBeLessThan(MONEY_TOLERANCE);
    expect(w.regions.every((r) => r.tenantFill0 !== undefined && r.tenantFill0 > 0)).toBe(true);
  });

  it('켠 채로 저장/불러오기 해도 결과가 같다', () => {
    expectSameAfterReload(() => createWorld(42), [1, 400], END);
  });
});
