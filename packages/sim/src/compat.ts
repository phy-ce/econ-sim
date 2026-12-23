import { splitOldLaw } from './allocation';
import { GOOD_IDS, TECH_BY_ID, TECH_COST, WORKFORCE_RATIO, lockedGoodsFor } from './data';
import { newMarketGood } from './world';
import { writePool } from './round';
import type { Building, Company, World } from './types';

// 화면 호환용 껍데기와 저장 불러오기. 껍데기는 sim 에서 없앤 제도들이다. 화면이 UI_CHANGES 2-17 을 반영하면 껍데기는 지운다.

/** 부실 제도는 없앴다: 늘 false */
export function isDistressed(_w: World, _c: Company): boolean {
  return false;
}
export const SEIZURE_WEEKS = 1;
export const DISTRESS_DEBT_RATIO = 1;

/** 소작지 지주 자리는 없다 (지대는 저택 귀족이 현금으로 받는다): 늘 0 */
export function landlordJobs(_b: Building): number {
  return 0;
}

/** 13판까지의 단계별 연구비 (TECH_COST 와 같은 순서) */
const OLD_TECH_COST = [0, 12_000_000, 24_000_000, 40_000_000, 70_000_000];

/**
 * 저장 파일을 불러온다 (불러오기 직후에 부른다). 지금 형식(19판)과 10~18판(레벨 소유·저택·금융가 금고·세법 셋·투자법·금융가 지분·복지법·국영 임금표)을 받고,
 * 그보다 옛 판은 받지 않는다 (null). 10판은 금융가 지분 모양을, 10·11판은 100배 값을, 13판까지는 돈 연구를, 14판까지는 옛 공사 수수료 기준값을, 16판까지는 왕실 국영 임금표를, 18판까지는 문해력을 바꾼다. 화면 표시용 사본은 다시 쓴다
 */
export function migrateWorld(input: unknown): World | null {
  const w = input as Omit<World, 'version'> & { version: number };
  if (!w || typeof w !== 'object' || w.version < 10 || w.version > 19) return null;
  for (const facility of [...(w.buildings ?? []), ...(w.constructions ?? [])]) {
    if (facility.typeId === 'textile' && facility.methodId?.startsWith('textile_tailor')) facility.typeId = 'tailor';
    if (facility.typeId === 'furniture' && facility.methodId?.startsWith('furniture_luxury')) facility.typeId = 'cabinet';
  }
  for (const k of w.kingdoms ?? []) splitOldLaw(k);
  if (w.version === 10) {
    // 10판: 금융가 지분이 건물 id → 지분 수 객체였다 (정수 키는 오름차순으로 나온다)
    for (const p of w.pops) {
      const old = p.fund as unknown as Record<string, number> | undefined;
      if (!old) continue;
      const ids = Object.keys(old).map(Number).sort((a, b) => a - b);
      p.fund = { id: ids, u: ids.map((id) => old[id]) };
    }
    w.version = 11;
  }
  if (w.version === 11) {
    // 11판까지: 부·문해력·교육 접근도·숙련도·작업 인원을 100배 값으로 저장했다 (소수 둘째 자리 반올림에서 멈추지 않게). 12판은 규칙 단위 값이다
    type Old = { literacy?: number; education?: number; wealth100?: number; literacy100?: number; education100?: number; exp100?: number; crew100?: number };
    for (const p of w.pops) {
      const o = p as typeof p & Old;
      p.wealth = (o.wealth100 ?? p.wealth * 100) / 100;
      if (o.literacy100 !== undefined) o.literacy = o.literacy100 / 100;
      delete o.wealth100; delete o.literacy100;
    }
    for (const r of w.regions) { const o = r as typeof r & Old; delete o.education100; }
    for (const b of w.buildings) {
      const o = b as typeof b & Old;
      b.exp = (o.exp100 ?? 0) / 100;
      if (o.crew100 !== undefined) b.crew = o.crew100 / 100; else delete b.crew;
      delete o.exp100; delete o.crew100;
    }
    w.version = 12;
  }
  if (w.version === 12) {
    // 13판: 화면 전용 기록(Building.payout·firmEma, Kingdom.tariffWeekBy·budgetBase.tariffsBy·welfareNeedBy, lastBudget.firms)이 생겼다. 모두 없어도 되고 다음 날·주에 채워진다
    w.version = 13;
  }
  if (w.version === 13) {
    // 14판: 연구가 돈(연구비) 대신 문해력 포인트다. 연구비 수준·연구비 장부·지난주 연구비를 지우고, 쌓인 연구비는 기술 값에 비례해 포인트로 바꾼다
    type OldResearch = { budget?: number; points?: number };
    for (const c of w.companies) {
      const r = c.research as typeof c.research & OldResearch;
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
    w.version = 14;
  }
  if (w.version === 14) {
    // 15판: 건축사무소가 수수료를 매출로 받는다. 민간 수수료 미리보기 기준값(옛 fees 줄)을 지운다. 새 화면 기록은 다음 날·주에 채워진다
    for (const k of w.kingdoms) {
      delete (k as { feeWageWeek?: number }).feeWageWeek;
      const b = k.budgetBase as (typeof k.budgetBase & { feesWage?: number; feesOther?: number }) | undefined;
      if (b) { delete b.feesWage; delete b.feesOther; }
    }
    w.version = 15;
  }
  if (w.version === 15) {
    // 16판: 생산 건물의 굶은 주 수(Building.starvedWeeks, AI 판단)가 생겼다. 없으면 0이고 다음 주부터 센다
    w.version = 16;
  }
  if (w.version === 16) {
    // 17판: 왕실 국영 임금표(Company.stateWages)가 따로 생겼다. 16판까지 왕실 임금표는 국영 임금이었으므로 그대로 베낀다 (생산 건물 임금은 다음 주부터 시장을 따른다)
    for (const c of w.companies) if (c.state && !c.stateWages) c.stateWages = { ...c.wages };
    w.version = 17;
  }
  if (w.version === 17) {
    // 18판: 유보 기준 AI 의 연속 주 수(Building.richWeeks·brokeWeeks·builtTick, Region.hotWeeks)가 생겼다. 없으면 0이고 다음 주부터 센다
    w.version = 18;
  }
  if (w.version === 18) {
    // 19판: 문해력과 교육 접근도를 없앴다. 자격이 곧 졸업자다: 전문가 자격자는 기초 졸업자에도 든다
    for (const p of w.pops) {
      delete (p as { literacy?: number }).literacy;
      if (p.quals.expert) p.quals.skilled = Math.min(p.size * WORKFORCE_RATIO, (p.quals.skilled ?? 0) + p.quals.expert);
    }
    for (const r of w.regions) delete (r as { education?: number }).education;
    for (const row of w.metrics ?? []) for (const m of Object.values(row.kingdoms ?? {})) {
      delete (m as { literacy?: number }).literacy;
      m.basicPct ??= 0; m.higherPct ??= 0;
    }
    w.version = 19;
  }
  // 선택 칸 (오버홀 0a, 판은 그대로): AI 난수 소금은 0, 규칙 판·해시가 없는 옛 저장은 이력 전(0)·모름('')
  w.config.aiSalt ??= 0;
  w.config.rulesRev ??= 0;
  w.config.rulesHash ??= '';
  // 나중에 더한 상품(술 등)은 옛 저장의 지역 시장에 기본가로 넣는다
  for (const r of w.regions ?? []) for (const g of GOOD_IDS) if (!r.market[g]) r.market[g] = newMarketGood(g);
  // 교역은 무역소가 한다 (2026-10-23, 저장 모양은 17판부터 같다). 옛 상인 계정의 현금은 주인 없는 돈으로 옮긴다 (매주 지역 금융가로 간다).
  // 산 무역소가 없는 옛 화물은 그대로 팔리고 대금은 주인 없는 돈이 된다 (market.ts). 새 칸(Region.trade, Shipment.post, Construction.escrow)은 없어도 된다
  if (w.traders.cash || w.traders.capital) {
    w.fund += w.traders.cash;
    w.traders.cash = 0;
    w.traders.capital = 0;
  }
  // 종이 공장이 인쇄술을 요구하기 전 저장 (판은 그대로): 공장이 있는 왕국은 방식을 잃지 않게 인쇄술을 준다. 주민 수요 잠금(Region.lockedGoods)은 아는 기술로 채운다
  for (const b of w.buildings ?? []) {
    if (b.typeId !== 'paper_mill') continue;
    const k = w.regions.find((r) => r.id === b.regionId)?.kingdomId;
    for (const c of w.companies) if (c.kingdomId === k && !c.research.known.includes('printing')) c.research.known.push('printing');
  }
  for (const r of w.regions ?? []) {
    const gov = w.companies.find((c) => c.state && c.kingdomId === r.kingdomId);
    r.lockedGoods ??= lockedGoodsFor(gov?.research.known ?? []);
  }
  const world = w as World;
  writePool(world);
  return world;
}
