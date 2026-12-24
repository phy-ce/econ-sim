// 티어가 다르면 언제나 다른 건물이다 (2026-12-24 사용자, production.ts moveTierLevels, commands.ts, DESIGN.md 8장).
// 시작 세계에 플레이어 농장을 직접 놓고, 명령으로 건 공사를 바로 다 지은 것으로 만들어 완공만 본다
import { describe, expect, it } from 'vitest';
import { BUILDING_BY_ID, TRADING_POST, applyCommand, createWorld, freeLevels, kingdomOf, migrateWorld, newBuilding, playerCompany, step, totalMoney } from '../../src/index';
import type { Building, Command, World } from '../../src/index';
import { advanceConstruction } from '../../src/production';
import { growTradingPosts } from '../../src/tradingPosts';

const FARM = BUILDING_BY_ID.farm.methods.map((m) => m.id);

function setup(level = 3) {
  const w: World = createWorld(52, { expanded: true });
  w.config.atlasTiers = true;
  const me = playerCompany(w)!;
  for (const m of BUILDING_BY_ID.farm.methods) if (m.tech && !me.research.known.includes(m.tech)) me.research.known.push(m.tech);
  const region = w.regions.find((r) => r.kingdomId === me.kingdomId && !w.buildings.some((b) => b.companyId === me.id && b.typeId === 'farm' && b.regionId === r.id))!;
  const farm = newBuilding(w.nextId++, 'farm', region.id, me.id, FARM[0], level, true);
  w.buildings.push(farm);
  return { w, me, farm, region };
}
const run = (w: World, cmd: Command) => applyCommand(w, playerCompany(w)!.id, cmd);
const farms = (w: World, regionId: number) => w.buildings.filter((b) => b.companyId === playerCompany(w)!.id && b.typeId === 'farm' && b.regionId === regionId);
const tiers = (w: World, regionId: number) => farms(w, regionId).map((b) => [b.methodId, b.level]).sort();
/** 고른 공사를 다 지은 것으로 만들고 완공시킨다 */
function finish(w: World, pick: (k: World['constructions'][number]) => boolean = () => true) {
  for (const k of w.constructions) if (k.companyId === playerCompany(w)!.id && pick(k)) k.points = k.required;
  advanceConstruction(w);
}
const upgrade = (b: Building, levels: number): Command => ({ type: 'upgradeBuilding', buildingId: b.id, levels });
const expand = (regionId: number, methodId: string, levels = 1): Command => ({ type: 'build', typeId: 'farm', regionId, methodId, levels });

describe('티어마다 다른 건물', () => {
  it('증설 중에도 승급을 걸고, 승급 중에도 증설을 건다', () => {
    const { w, farm, region } = setup(3);
    expect(run(w, expand(region.id, FARM[0]))).toBeNull();
    expect(run(w, upgrade(farm, 2))).toBeNull();
    expect(run(w, expand(region.id, FARM[0]))).toBeNull();
    finish(w);
    expect(tiers(w, region.id)).toEqual([[FARM[0], 3], [FARM[1], 2]].sort());
  });

  it('전부 승급하면 아래 티어 건물은 없어지고, 남은 증설은 아래 티어 새 건물로 완공된다', () => {
    const { w, farm, region } = setup(2);
    expect(run(w, expand(region.id, FARM[0]))).toBeNull();
    expect(run(w, upgrade(farm, 2))).toBeNull();
    finish(w, (k) => !!k.upgrade);
    const [up] = farms(w, region.id);
    expect([up.methodId, up.level, up.id !== farm.id]).toEqual([FARM[1], 2, true]);
    finish(w);
    expect(tiers(w, region.id)).toEqual([[FARM[0], 1], [FARM[1], 2]].sort());
    expect(up.methodId).toBe(FARM[1]);
  });

  it('T2 → T3 도 같고, 있던 T3 건물에 합쳐진다', () => {
    const { w, farm, region } = setup(2);
    farm.methodId = FARM[1];
    expect(run(w, upgrade(farm, 1))).toBeNull();
    finish(w);
    const top = farms(w, region.id).find((b) => b.methodId === FARM[2])!;
    expect(tiers(w, region.id)).toEqual([[FARM[1], 1], [FARM[2], 1]].sort());
    expect(run(w, upgrade(farm, 1))).toBeNull();
    finish(w);
    expect(farms(w, region.id).map((b) => [b.id, b.level])).toEqual([[top.id, 2]]);
  });

  it('승급은 다 합쳐 지금 레벨까지다', () => {
    const { w, farm } = setup(3);
    expect(run(w, upgrade(farm, 4))).not.toBeNull();
    expect(run(w, upgrade(farm, 2))).toBeNull();
    expect(freeLevels(w, farm)).toBe(1);
    expect(run(w, upgrade(farm, 2))).not.toBeNull();
    expect(run(w, upgrade(farm, 1))).toBeNull();
    expect(run(w, upgrade(farm, 1))).not.toBeNull();
    finish(w);
    expect(w.buildings.includes(farm)).toBe(false);
  });

  it('승급과 철거를 합쳐 지금 레벨까지다. 취소하면 다시 걸 수 있다', () => {
    const { w, farm, region } = setup(3);
    const demolish = (levels: number): Command => ({ type: 'demolish', buildingId: farm.id, levels });
    expect(run(w, upgrade(farm, 2))).toBeNull();
    expect(run(w, demolish(2))).not.toBeNull();
    expect(run(w, demolish(1))).toBeNull();
    expect(run(w, upgrade(farm, 1))).not.toBeNull();
    expect(run(w, { type: 'cancelConstruction', constructionId: w.constructions.find((k) => k.demolition)!.id })).toBeNull();
    expect(run(w, upgrade(farm, 1))).toBeNull();
    finish(w);
    expect(tiers(w, region.id)).toEqual([[FARM[1], 3]]);
    // 철거 대기(shrinking)도 센다
    const up = farms(w, region.id)[0];
    up.shrinking = 2;
    expect(freeLevels(w, up)).toBe(1);
    expect(run(w, demolish(1))).not.toBeNull();
    expect(run(w, { type: 'demolish', buildingId: up.id, levels: 2 })).not.toBeNull();
  });

  it('공사 중에 저장하고 불러와도 같은 결과다', () => {
    const { w, farm, region } = setup(2);
    expect(run(w, expand(region.id, FARM[0]))).toBeNull();
    expect(run(w, upgrade(farm, 2))).toBeNull();
    const copy = migrateWorld(JSON.parse(JSON.stringify(w)))!;
    expect(freeLevels(copy, copy.buildings.find((b) => b.id === farm.id)!)).toBe(0);
    for (const x of [w, copy]) {
      finish(x, (k) => !!k.upgrade);
      finish(x);
      for (let i = 0; i < 8; i++) step(x);
    }
    expect(tiers(copy, region.id)).toEqual([[FARM[0], 1], [FARM[1], 2]].sort());
    expect(JSON.stringify(copy)).toBe(JSON.stringify(w));
  });

  it('전부 승급해도 돈은 그대로고, 유보 자산과 재고는 윗 티어 건물이 이어받는다. 일꾼은 새로 뽑는다', () => {
    const { w, farm, region } = setup(2);
    for (let i = 0; i < 21; i++) step(w);
    farm.reserve = 1234; farm.stock.tools = 5; farm.outStock.grain = 7;
    expect(Object.values(farm.employed).reduce((a, n) => a + n, 0)).toBeGreaterThan(0);
    const money = totalMoney(w);
    expect(run(w, upgrade(farm, 2))).toBeNull();
    finish(w);
    const up = farms(w, region.id)[0];
    expect(up.id).not.toBe(farm.id);
    expect([up.reserve, up.stock.tools, up.outStock.grain]).toEqual([1234, 5, 7]);
    expect(Object.values(up.employed).reduce((a, n) => a + n, 0)).toBe(0);
    expect(totalMoney(w)).toBe(money);
    for (let i = 0; i < 8; i++) step(w);
    expect(w.pops.every((p) => p.work !== farm.id)).toBe(true);
  });

  it('무역회사가 새 기술로 오를 때도 새 건물이고, 금고·시설·약정·화물이 따라간다', () => {
    const { w } = setup();
    const post = w.buildings.find((b) => b.typeId === TRADING_POST)!;
    const firm = w.companies.find((c) => c.id === post.companyId)!;
    const rail = newBuilding(w.nextId++, 'railway', post.regionId, firm.id, BUILDING_BY_ID.railway.methods[0].id, 1, false);
    rail.owners = { [post.id]: 1 };
    w.buildings.push(rail);
    w.constructions.push({ id: w.nextId++, companyId: firm.id, regionId: post.regionId, typeId: 'railway', methodId: rail.methodId, targetBuildingId: rail.id, points: 0, required: 10, spent: 0, ticksElapsed: 0, funders: { [post.id]: 50 } });
    w.traders.shipments.push({ to: post.regionId, good: 'grain', q: 1, post: post.id });
    const next = BUILDING_BY_ID[TRADING_POST].methods[1];
    firm.research.known.push(next.tech!);
    const { cash, level } = post, money = totalMoney(w);
    w.tick = 7;
    // 증설 돈이 없게 해서 승급만 본다
    post.profitEma = 0;
    growTradingPosts(w);
    const posts = w.buildings.filter((b) => b.typeId === TRADING_POST && b.regionId === post.regionId);
    expect(posts.map((b) => [b.methodId, b.level, b.cash])).toEqual([[next.id, level, cash]]);
    const id = posts[0].id;
    expect(id).not.toBe(post.id);
    expect(rail.owners).toEqual({ [id]: 1 });
    expect(w.constructions.at(-1)!.funders).toEqual({ [id]: 50 });
    expect(w.traders.shipments.at(-1)!.post).toBe(id);
    expect(totalMoney(w)).toBeCloseTo(money, 6);
    expect(kingdomOf(w, posts[0].regionId)).toBe(firm.kingdomId);
  });
});
