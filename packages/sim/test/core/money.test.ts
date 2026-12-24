import { describe, expect, it } from 'vitest';
import { createWorld, moneyIdentity, step } from '../../src/index';
import { MONEY_TOLERANCE, moneyDrift } from '../helpers';

describe('경제 불변식: 화폐', () => {
  it('화폐 총량이 장부와 맞는다 (대륙 + 해외 계정 = 시작 + 주조 + 국채 − 상환 − 이자 − 소멸)', () => {
    const w = createWorld(7);
    const m0 = moneyIdentity(w);
    // 매일 확인한다: 하루 안에 생겼다가 나중에 상쇄되는 누수도 잡는다 (합계 한 번이라 싸다)
    let worst = 0, worstTick = 0, negFund = 0;
    for (let i = 0; i < 360 * 3; i++) {
      step(w);
      const drift = moneyDrift(w, m0);
      if (drift > worst) { worst = drift; worstTick = w.tick; }
      if (w.fund < 0) negFund++;
    }
    expect(w.mint.minted).toBeGreaterThan(0);
    expect(worst, `가장 큰 어긋남 (화폐 총량 대비): ${worstTick}일`).toBeLessThan(MONEY_TOLERANCE);
    // 주인 없는 돈은 받기만 하고 매주 금융가로 나간다: 음수가 되지 않는다
    expect(negFund).toBe(0);
  });

  it('센트보다 작은 누수도 드러난다', () => {
    const w = createWorld(7);
    step(w);
    const m0 = moneyIdentity(w);
    // 짝 없이 0.001 을 없애면 장부가 그만큼 어긋난다 (허용 오차는 그보다 작다)
    w.pops.find((p) => p.savings > 1)!.savings -= 0.001;
    expect(moneyDrift(w, m0)).toBeGreaterThan(MONEY_TOLERANCE);
  });
});
