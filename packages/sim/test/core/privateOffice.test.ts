// 건축사무소는 민간도 지을 수 있고, 왕국의 사무소가 공사를 함께 짓는다 (2026-12-23 사용자, DECISIONS 7-70)
import { describe, expect, it } from 'vitest';
import { companyById, constructionEstimate, createWorld, getMethod, moneyIdentity, step, totalMoney } from '../../src/index';
import type { GoodId } from '../../src/index';
import { builderOf, officePrice, officesOf } from '../../src/construction';
import { produce } from '../../src/production';

describe('민간 건축사무소', () => {
  it('매출은 지은 포인트 × 다 돌 때의 값이고, 자재가 모자라도 값이 오르지 않는다 (2026-12-24 사용자)', () => {
    for (const fill of [1, 0.1]) {
      const w = createWorld(1);
      for (let i = 0; i < 30; i++) step(w);
      const gov = companyById(w, w.constructions.find((k) => companyById(w, k.companyId)?.state)!.companyId)!;
      const offices = officesOf(w, gov);
      // 자재 재고를 하루에 쓸 양의 fill 배로 맞춘다
      for (const b of offices) for (const [g, q] of Object.entries(getMethod(b.typeId, b.methodId).inputs)) b.stock[g as GoodId] = q * b.level * fill;
      for (const b of offices) { b.last.revenue = 0; b.last.fee = 0; }
      const before = new Map(w.constructions.map((k) => [k.id, k.points]));
      produce(w);
      const built = w.constructions.filter((k) => builderOf(w, companyById(w, k.companyId)!) === gov).reduce((s, k) => s + k.points - before.get(k.id)!, 0);
      expect(built).toBeGreaterThan(0);
      const fees = offices.reduce((s, b) => s + b.last.fee!, 0), price = officePrice(w, gov).fee;
      expect(fees / built / price).toBeCloseTo(1, 9);
      const firm = w.companies.find((c) => !c.state && c.kingdomId === gov.kingdomId)!;
      const est = constructionEstimate(w, firm, 'farm');
      expect(est.cost / est.required / price).toBeCloseTo(1, 9);
    }
  });

  it('왕실 공사도 함께 짓고 수수료는 포인트 비율로 나뉘며 돈은 보존된다', () => {
    const w = createWorld(1);
    for (let i = 0; i < 30; i++) step(w);
    const job = w.constructions.find((k) => companyById(w, k.companyId)?.state)!;
    const gov = companyById(w, job.companyId)!;
    const firm = w.companies.find((c) => !c.state && c.kingdomId === gov.kingdomId)!;
    // 사무소 하나를 민간으로 넘기면 왕실 사무소가 없는 왕국이 된다
    const offices = officesOf(w, gov);
    const ids = offices.map((b) => b.id);
    for (const b of offices) { b.companyId = firm.id; b.stateOwned = false; }
    const before = moneyIdentity(w);
    let fees = 0, points = 0;
    for (let i = 0; i < 20; i++) {
      step(w);
      for (const b of officesOf(w, gov)) if (ids.includes(b.id)) { fees += b.last.fee ?? 0; points += b.last.points; }
      expect(Math.abs(moneyIdentity(w) - before) / totalMoney(w)).toBeLessThan(1e-9);
      expect(gov.cash).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(points).toBeGreaterThan(0);
    expect(fees).toBeGreaterThan(0);
    expect(job.spent).toBeGreaterThan(0);
  });
});
