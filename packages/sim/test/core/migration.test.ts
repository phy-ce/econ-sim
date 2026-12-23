import { describe, expect, it } from 'vitest';
import { MIGRATE_FULL, MIGRATE_MAX, TUNE, createWorld, migrationScore, moneyIdentity, step, workforce } from '../../src/index';
import type { World } from '../../src/index';
import { migrate } from '../../src/labor';

const life = (assets: number, comfort: number) => ({ size: 1, assets, comfort });
const people = (w: World) => w.pops.reduce((a, p) => a + p.size, 0);

describe('이주 (DESIGN 3.5)', () => {
  it('점수 = 자산 비율과 충족률 비율의 평균, 비율은 MIGRATE_FULL 까지', () => {
    expect(migrationScore(life(10, 0.5), life(10, 0.5))).toBe(1);
    expect(migrationScore(life(10, 0.5), life(15, 0.5))).toBe(1.25);
    expect(migrationScore(life(10, 0.5), life(1000, 0.5))).toBe((MIGRATE_FULL + 1) / 2);
    expect(migrationScore(life(0, 0), life(5, 0.5))).toBe(MIGRATE_FULL);
    expect(migrationScore(life(0, 0), life(0, 0))).toBe(0);
  });

  it('잘사는 이웃으로만 정한 속도로 옮기고, 상급 귀족은 남고, 사람과 돈은 그대로다', () => {
    const w = createWorld(3, { withPlayer: false });
    for (let d = 0; d < 7; d++) step(w);
    const poor = w.regions[0], rich = poor.neighbors[0];
    // 노동자·상급 귀족은 이웃 하나만 잘산다. 나머지 직종은 어디나 같다
    for (const p of w.pops) {
      const good = p.regionId === rich && (p.prof === 'unskilled' || p.prof === 'aristocrat');
      p.savings = p.size * (good ? 40 : 10); delete p.fund; delete p.life; p.fulfillment = good ? 1 : 0.5;
    }
    const at = (region: number, prof: string) => w.pops.filter((p) => p.regionId === region && p.prof === prof);
    const work = (l: typeof w.pops, idle: boolean) => l.filter((p) => (p.work === 0) === idle).reduce((a, p) => a + workforce(p), 0);
    const want = 7 * MIGRATE_MAX * (work(at(poor.id, 'unskilled'), true) + work(at(poor.id, 'unskilled'), false) * TUNE.employedMigrate);
    const size = (region: number, prof: string) => at(region, prof).reduce((a, p) => a + workforce(p), 0);
    const before = size(poor.id, 'unskilled'), nobles = w.regions.map((r) => size(r.id, 'aristocrat')), farmers = w.regions.map((r) => size(r.id, 'peasant'));
    const n = people(w), money = moneyIdentity(w);
    expect(want).toBeGreaterThan(0);
    migrate(w, 7);
    expect(before - size(poor.id, 'unskilled')).toBeCloseTo(want, 6);
    expect(w.regions.map((r) => size(r.id, 'aristocrat'))).toEqual(nobles);
    expect(w.regions.map((r) => size(r.id, 'peasant'))).toEqual(farmers);
    expect(people(w) / n).toBeCloseTo(1, 12);
    expect(moneyIdentity(w) / money).toBeCloseTo(1, 12);
  });
});
