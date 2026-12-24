// 왕실 건축사무소 민영화 (2026-12-24 사용자, DECISIONS 7-81): 다른 왕실 건물과 같은 규칙이고, 다 팔아도 왕실 공사는 민간 사무소가 짓고 국고가 낸다.
// 공사가 걸린 건물은 종류와 상관없이 팔리지 않아 승급 한도(freeLevels)가 어긋나지 않는다
import { describe, expect, it } from 'vitest';
import {
  BUILDING_BY_ID, TRADING_POST, applyCommand, constructionEstimate, createWorld, freeLevels, moneyIdentity, newBuilding, playerCompany, sellsShares, step, totalMoney,
} from '../../src/index';
import type { Building, World } from '../../src/index';
import { officesOf } from '../../src/construction';
import { ownerBuildings } from '../../src/owners';
import { advanceConstruction, privatizeLevel } from '../../src/production';

function setup() {
  const w = createWorld(52, { expanded: true });
  w.config.atlasTiers = true;
  const gov = playerCompany(w)!;
  const firm = w.companies.find((c) => !c.state && c.kingdomId === gov.kingdomId)!;
  const office = w.buildings.find((b) => b.companyId === gov.id && b.typeId === 'builder')!;
  return { w, gov, firm, office };
}
const conserved = (w: World, before: number) => expect(Math.abs(moneyIdentity(w) - before) / totalMoney(w)).toBeLessThan(1e-9);
/** 민간이 사고 싶게 만든다: 흑자이고 금고가 넉넉하다 */
function eager(w: World, kingdomId: number, b: Building) {
  b.profitEma = constructionEstimate(w, playerCompany(w)!, b.typeId).cost * b.level / 360;
  for (const o of ownerBuildings(w, kingdomId)) o.cash = 1e8;
}
/** 다음 주간 정산까지 돌린다. 일감이 없는 사무소는 한 주 사이에 적자가 되므로 (적자 레벨은 사지 않는다) 정산 날 바로 앞에서 흑자로 맞춘다 */
function weekOn(w: World, kingdomId: number, b: Building) {
  while ((w.tick + 1) % 7) step(w);
  eager(w, kingdomId, b);
  const before = moneyIdentity(w);
  step(w);
  conserved(w, before);
}

describe('왕실 건축사무소 민영화', () => {
  it('사무소는 허용하고 행정청·학교·무역회사는 막는다', () => {
    const { w, gov, office } = setup();
    expect(['builder', 'admin', 'school', TRADING_POST].map(sellsShares)).toEqual([true, false, false, false]);
    expect(applyCommand(w, gov.id, { type: 'setPrivatize', buildingId: office.id, on: true })).toBeNull();
    const admin = w.buildings.find((b) => b.companyId === gov.id && b.typeId === 'admin')!;
    expect(applyCommand(w, gov.id, { type: 'setPrivatize', buildingId: admin.id, on: true })).toMatch(/행정청/);
  });

  it('켜 두면 한 주에 1레벨이 같은 지역의 민간 사무소로 간다', () => {
    const { w, gov, firm, office } = setup();
    const level = office.level;
    applyCommand(w, gov.id, { type: 'setPrivatize', buildingId: office.id, on: true });
    weekOn(w, gov.kingdomId, office);
    const sold = w.buildings.filter((b) => b.typeId === 'builder' && b.companyId === firm.id && b.regionId === office.regionId);
    expect(office.level).toBe(level - 1);
    expect(sold.map((b) => [b.methodId, b.level])).toEqual([[office.methodId, 1]]);
    expect(Object.values(sold[0].owners!)).toEqual([1]);
  });

  it('같은 티어의 민간 사무소에만 합쳐지고, 유보 자산과 재고가 있어도 돈은 그대로다', () => {
    const { w, gov, firm, office } = setup();
    const [t1, t2] = BUILDING_BY_ID.builder.methods.map((m) => m.id);
    const other = newBuilding(w.nextId++, 'builder', office.regionId, firm.id, t1, 1, false);
    const buyer = ownerBuildings(w, gov.kingdomId)[0];
    other.owners = { [buyer.id]: 1 };
    w.buildings.push(other);
    office.methodId = t2; office.level = 2; office.reserve = 5000; office.stock = { timber: 100 };
    const money = totalMoney(w), cash = gov.cash;
    for (let i = 0; i < 2; i++) privatizeLevel(w, office, buyer, 1000);
    expect(w.buildings.includes(office)).toBe(false);
    expect(other.level).toBe(1);
    expect(w.buildings.find((b) => b.companyId === firm.id && b.typeId === 'builder' && b.methodId === t2)!.level).toBe(2);
    expect(gov.cash).toBe(cash + 2000);
    expect(totalMoney(w)).toBeCloseTo(money, 6);
  });

  it('사무소를 다 팔아도 왕실 공사는 지어지고 국고가 민간 사무소에 낸다', () => {
    const { w, gov, firm } = setup();
    const buyer = ownerBuildings(w, gov.kingdomId)[0];
    for (const b of officesOf(w, gov)) if (b.companyId === gov.id) while (b.level > 0) privatizeLevel(w, b, buyer, 1000);
    expect(officesOf(w, gov).every((b) => b.companyId === firm.id)).toBe(true);
    const region = w.regions.find((r) => r.kingdomId === gov.kingdomId)!;
    expect(applyCommand(w, gov.id, { type: 'build', typeId: 'admin', regionId: region.id })).toBeNull();
    const job = w.constructions.at(-1)!;
    const before = moneyIdentity(w);
    let paid = 0;
    for (let i = 0; i < 60 && w.constructions.includes(job); i++) {
      const spent = job.spent, points = job.points;
      const own = gov.ledger.buildPaid;
      step(w);
      // 그날 왕실이 낸 공사비가 공사에 쓴 돈과 같다 (주간 정산 날은 장부가 넘어가 비교하지 않는다)
      if (w.tick % 7 && job.points > points) { expect(gov.ledger.buildPaid - own).toBeCloseTo(job.spent - spent, 6); paid += job.spent - spent; }
      conserved(w, before);
      expect(gov.cash).toBeGreaterThanOrEqual(-1e-6);
    }
    expect(paid).toBeGreaterThan(0);
    expect(officesOf(w, gov).some((b) => (b.last.fee ?? 0) > 0) || !w.constructions.includes(job)).toBe(true);
    // 자기 사무소가 없으니 왕실 견적도 민간과 같은 값이다
    expect(constructionEstimate(w, gov, 'farm').cost).toBeCloseTo(constructionEstimate(w, firm, 'farm').cost, 6);
  });

  for (const typeId of ['builder', 'farm']) it(`승급이 걸린 건물은 팔리지 않고, 끝나면 남은 레벨을 판다 (${typeId})`, () => {
    const { w, gov, firm, office } = setup();
    let b = office;
    if (typeId === 'farm') w.buildings.push(b = newBuilding(w.nextId++, 'farm', office.regionId, gov.id, BUILDING_BY_ID.farm.methods[0].id, 3, true));
    gov.research.known.push(BUILDING_BY_ID[typeId].methods[1].tech!);
    const level = b.level;
    expect(applyCommand(w, gov.id, { type: 'setPrivatize', buildingId: b.id, on: true })).toBeNull();
    expect(applyCommand(w, gov.id, { type: 'upgradeBuilding', buildingId: b.id, levels: level - 1 })).toBeNull();
    const job = w.constructions.at(-1)!;
    job.paused = true;
    weekOn(w, gov.kingdomId, b);
    expect([b.level, freeLevels(w, b)]).toEqual([level, 1]);
    job.points = job.required;
    advanceConstruction(w);
    expect(b.level).toBe(1);
    weekOn(w, gov.kingdomId, b);
    expect(w.buildings.includes(b)).toBe(false);
    expect(w.buildings.some((x) => x.companyId === firm.id && x.typeId === typeId && x.regionId === b.regionId && x.methodId === b.methodId)).toBe(true);
  });
});
