import { describe, expect, it } from 'vitest';
import { createWorld } from '@econ/sim';
import type { GameEvent } from '@econ/sim';
import { eventDestination } from '../src/eventDestination';

describe('notification destinations', () => {
  it('opens the referenced building before the region, and falls back when it has gone', () => {
    const world = createWorld(42),
      b = world.buildings[0];
    const e: GameEvent = {
      tick: 0,
      text: '완공',
      companyId: b.companyId,
      regionId: b.regionId,
      buildingId: b.id,
      kind: 'info',
    };
    expect(eventDestination(world, e)).toEqual({ kind: 'building', id: b.id, regionId: b.regionId });
    world.buildings = world.buildings.filter((x) => x.id !== b.id);
    expect(eventDestination(world, e)).toEqual({ kind: 'region', id: b.regionId });
  });
  it('routes research, finance and company-only notices without dead links', () => {
    const world = createWorld(42),
      base = { tick: 0, kind: 'info' as const, companyId: null };
    expect(eventDestination(world, { ...base, text: '연구 완료' })).toEqual({ kind: 'research' });
    expect(eventDestination(world, { ...base, text: '대출 한도' })).toEqual({ kind: 'state', tab: 'budget' });
    expect(eventDestination(world, { ...base, text: '소식', companyId: world.companies[0].id })).toEqual({
      kind: 'company',
      id: world.companies[0].id,
    });
    expect(eventDestination(world, { ...base, text: '소식' })).toBeNull();
  });
});
