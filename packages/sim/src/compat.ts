import { splitOldLaw } from './allocation';
import { GOOD_IDS, TECH_BY_ID, TECH_COST, WORKFORCE_RATIO, lockedGoodsFor } from './data';
import { newMarketGood } from './world';
import { writePool } from './round';
import type { World } from './types';

// 저장 불러오기: 지금 판과 10~18판을 받는다

type AnyWorld = Omit<World, 'version'> & { version: number };
const CURRENT = 19;

/** 13판까지의 단계별 연구비 (TECH_COST 와 같은 순서) */
const OLD_TECH_COST = [0, 12_000_000, 24_000_000, 40_000_000, 70_000_000];

/** 10 → 11: 금융가 지분이 건물 id → 지분 수 객체에서 배열 묶음이 되었다 */
function fundUnits(w: AnyWorld) {
  for (const p of w.pops) {
    const old = p.fund as unknown as Record<string, number> | undefined;
    if (!old) continue;
    const ids = Object.keys(old).map(Number).sort((a, b) => a - b);
    p.fund = { id: ids, u: ids.map((id) => old[id]) };
  }
}

/** 11 → 12: 부·숙련도·작업 인원의 100배 값이 규칙 단위 값이 되었다 */
function plainUnits(w: AnyWorld) {
  type Old = { literacy?: number; wealth100?: number; literacy100?: number; education100?: number; exp100?: number; crew100?: number };
  for (const p of w.pops) {
    const o = p as typeof p & Old;
    p.wealth = (o.wealth100 ?? p.wealth * 100) / 100;
    if (o.literacy100 !== undefined) o.literacy = o.literacy100 / 100;
    delete o.wealth100; delete o.literacy100;
  }
  for (const r of w.regions) delete (r as typeof r & Old).education100;
  for (const b of w.buildings) {
    const o = b as typeof b & Old;
    b.exp = (o.exp100 ?? 0) / 100;
    if (o.crew100 !== undefined) b.crew = o.crew100 / 100; else delete b.crew;
    delete o.exp100; delete o.crew100;
  }
}

/** 13 → 14: 연구가 돈 대신 포인트다. 쌓인 연구비는 기술 값에 비례해 포인트로 바꾼다 */
function researchPoints(w: AnyWorld) {
  for (const c of w.companies) {
    const r = c.research as typeof c.research & { budget?: number };
    delete r.budget;
    r.points = 0;
    for (const id of Object.keys(r.progress)) {
      const t = TECH_BY_ID[id];
      const oldCost = t ? OLD_TECH_COST[TECH_COST.indexOf(t.cost)] : undefined;
      if (oldCost) r.progress[id] = (r.progress[id] * t.cost) / oldCost; else delete r.progress[id];
    }
    for (const l of [c.ledger, c.lastLedger] as Record<string, number>[]) delete l.research;
  }
  for (const k of w.kingdoms) {
    delete (k.budget as Record<string, number>).research;
    if (k.lastBudget) delete (k.lastBudget as unknown as Record<string, number>).research;
  }
}

/** 14 → 15: 건축사무소가 수수료를 매출로 받는다. 옛 수수료 기준값을 지운다 */
function dropOldFees(w: AnyWorld) {
  for (const k of w.kingdoms) {
    delete (k as { feeWageWeek?: number }).feeWageWeek;
    const b = k.budgetBase as (typeof k.budgetBase & { feesWage?: number; feesOther?: number }) | undefined;
    if (b) { delete b.feesWage; delete b.feesOther; }
  }
}

/** 16 → 17: 왕실 국영 임금표가 따로 생겼다. 그 전 왕실 임금표가 국영 임금이었다 */
function stateWageTable(w: AnyWorld) {
  for (const c of w.companies) if (c.state && !c.stateWages) c.stateWages = { ...c.wages };
}

/** 18 → 19: 문해력과 교육 접근도를 없앴다. 전문가 자격자는 기초 졸업자(기술자 자격)에도 든다 */
function dropLiteracy(w: AnyWorld) {
  for (const p of w.pops) {
    delete (p as { literacy?: number }).literacy;
    if (p.quals.expert) p.quals.skilled = Math.min(p.size * WORKFORCE_RATIO, (p.quals.skilled ?? 0) + p.quals.expert);
  }
  for (const r of w.regions) delete (r as { education?: number }).education;
  for (const row of w.metrics ?? []) for (const m of Object.values(row.kingdoms ?? {})) {
    delete (m as { literacy?: number }).literacy;
    m.basicPct ??= 0; m.higherPct ??= 0;
  }
}

/** 판마다 다음 판으로 바꾸는 단계. 12·15·17판 뒤에는 없어도 되는 칸만 생겼다 (다음 날·주에 채워진다) */
const STEPS: Record<number, (w: AnyWorld) => void> = {
  10: fundUnits, 11: plainUnits, 13: researchPoints, 14: dropOldFees, 16: stateWageTable, 18: dropLiteracy,
};

/** 판을 올리지 않고 바뀐 것: 없는 칸을 채우고 옮긴 돈과 이름을 맞춘다 */
function fillLaterFields(w: AnyWorld) {
  w.config.aiSalt ??= 0;
  w.config.rulesRev ??= 0;
  w.config.rulesHash ??= '';
  // 나중에 더한 상품(술 등)은 기본가로 넣는다
  for (const r of w.regions ?? []) for (const g of GOOD_IDS) if (!r.market[g]) r.market[g] = newMarketGood(g);
  // 교역은 무역소가 한다 (2026-10-23). 옛 상인 계정의 현금은 주인 없는 돈으로 옮긴다
  if (w.traders.cash || w.traders.capital) {
    w.fund += w.traders.cash;
    w.traders.cash = 0;
    w.traders.capital = 0;
  }
  // 종이 공장이 인쇄술을 요구하기 전 저장: 공장이 있는 왕국에는 인쇄술을 준다
  for (const b of w.buildings ?? []) {
    if (b.typeId !== 'paper_mill') continue;
    const k = w.regions.find((r) => r.id === b.regionId)?.kingdomId;
    for (const c of w.companies) if (c.kingdomId === k && !c.research.known.includes('printing')) c.research.known.push('printing');
  }
  for (const r of w.regions ?? []) {
    const gov = w.companies.find((c) => c.state && c.kingdomId === r.kingdomId);
    r.lockedGoods ??= lockedGoodsFor(gov?.research.known ?? []);
  }
}

/** 저장 파일을 불러온다 (불러오기 직후에 부른다). 10판보다 옛 저장과 모르는 판은 받지 않는다 (null) */
export function migrateWorld(input: unknown): World | null {
  const w = input as AnyWorld;
  if (!w || typeof w !== 'object' || w.version < 10 || w.version > CURRENT) return null;
  for (const facility of [...(w.buildings ?? []), ...(w.constructions ?? [])]) {
    if (facility.typeId === 'textile' && facility.methodId?.startsWith('textile_tailor')) facility.typeId = 'tailor';
    if (facility.typeId === 'furniture' && facility.methodId?.startsWith('furniture_luxury')) facility.typeId = 'cabinet';
  }
  for (const k of w.kingdoms ?? []) splitOldLaw(k);
  for (; w.version < CURRENT; w.version++) STEPS[w.version]?.(w);
  fillLaterFields(w);
  const world = w as World;
  writePool(world);
  return world;
}
