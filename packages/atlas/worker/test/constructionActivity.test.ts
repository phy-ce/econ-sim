import { expect, it } from 'vitest';
import { createWorld, MAX_POINTS_PER_LEVEL_DAY } from '@econ/sim';
import { captureConstruction, constructionActivity } from '../src/constructionActivity';

it('keeps completed projects in daily construction totals and uses the level cap', () => {
  const world = createWorld(42);
  const project = {
    id: 999,
    companyId: 100,
    regionId: 1,
    typeId: 'farm',
    methodId: '',
    levels: 2,
    points: 5,
    required: 100,
    spent: 0,
    ticksElapsed: 0,
  };
  world.constructions = [project];
  const before = captureConstruction(world);
  project.points += MAX_POINTS_PER_LEVEL_DAY * 2;
  world.constructions = [];
  expect(constructionActivity(before, 1).entries[0]).toMatchObject({
    id: 999,
    points: MAX_POINTS_PER_LEVEL_DAY * 2,
    capped: true,
  });
  expect(constructionActivity([], 2).entries).toEqual([]);
});
