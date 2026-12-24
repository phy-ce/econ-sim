import { BUILDING_BY_ID, BUILDING_TYPES, GOODS, LAW_TECH, SKILL_DEFS, SUBSISTENCE, TECH_BY_ID, getMethod, methodGoods, regionPerk, scaleBonus, TUNE, TRADING_POST, lockedGoodsFor } from './data';
import { borderCost } from './kingdoms';
import { clamp } from './rng';
import { SKILLS, WEALTH_MIN, crewOf, expOf, wealthOf } from './types';
import type { Building, BuildingTypeDef, Company, EventKind, EventTopic, GoodBag, GoodId, InvestLaw, MethodDef, Pop, PopClass, Region, Skill, TaxLaw, World } from './types';
import { paysDividend } from './ownership';

// ---------------------------------------------------------------- 지역·시장

export function regionById(w: World, id: number): Region {
  for (const r of w.regions) if (r.id === id) return r;
  throw new Error(`unknown region ${id}`);
}

export const priceIn = (w: World, regionId: number, g: GoodId) => regionById(w, regionId).market[g].price;

/** 운송 조합 운임 (화물가 대비, 운송 기본가일 때) */
export const RAIL_RATE = 0.06;
export const GOODS_PER_FREIGHT = 50;
/** 운송이 모자라 짐꾼·우마차로 옮길 때 운임 (화물가 대비). 그 지역 노동자 몫이 된다 */
export const CARTAGE_RATE = 0.3;

/** 이 지역에서 화물을 내보낼 때 예상 운송비 (화물가 대비) */
export function shippingRate(w: World, regionId: number): number {
  const mt = regionById(w, regionId).market.transport;
  const railShare = mt.demandEma > 1e-6 ? clamp(mt.supplyEma / mt.demandEma, 0, 1) : mt.supplyEma > 0 ? 1 : 0;
  return railShare * RAIL_RATE * (mt.price / GOODS.transport.basePrice) + (1 - railShare) * CARTAGE_RATE;
}

/** 화물을 from 에서 to 로 옮길 때 드는 비용률 = 운송비 + (국경을 넘으면) 관세 */
export function freightRate(w: World, from: number, to: number, g: GoodId): number {
  const links = regionById(w, from).tradeLinks;
  if (links && !links.destinations.includes(to)) return Infinity;
  const rate = shippingRate(w, from);
  return (links ? rate / regionById(w, from).market[g].price : rate) + borderCost(w, from, to, g);
}

/** 화면용: 지역 인구 (pop 합산 요약) */
export function regionPopulation(r: Region): number {
  let n = 0;
  for (const h of Object.values(r.households)) n += h.population;
  return n;
}

export function regionAvgWealth(r: Region): number {
  let pop = 0, sum = 0;
  for (const h of Object.values(r.households)) { pop += h.population; sum += h.population * h.wealth; }
  return pop > 0 ? sum / pop : 0;
}

// ---------------------------------------------------------------- 기술

export function knowsTech(c: Company, techId: string | undefined): boolean {
  return !techId || c.research.known.includes(techId);
}

/** 지역마다 그 왕국이 아직 못 만드는 수요 상품을 맞춘다 (매일 연구 다음, tick.ts). 바뀔 때만 새 배열을 넣는다 (market.ts 비중 캐시가 배열이 바뀐 것을 본다) */
export function syncLockedGoods(w: World) {
  for (const k of w.kingdoms) {
    const gov = w.companies.find((c) => c.id === k.governmentId);
    if (!gov) continue;
    const locked = lockedGoodsFor(gov.research.known, w.config.households);
    for (const r of w.regions) if (r.kingdomId === k.id && r.lockedGoods.join() !== locked.join()) r.lockedGoods = locked;
  }
}

export function availableMethods(c: Company, typeId: string): MethodDef[] {
  return BUILDING_BY_ID[typeId].methods.filter((m) => knowsTech(c, m.tech));
}

export function canBuildType(c: Company, t: BuildingTypeDef): boolean {
  return !t.auto && (!t.stateOnly || c.state) && t.methods.some((m) => knowsTech(c, m.tech));
}

/**
 * 기술이 여는 것 (연구 트리·사전용): methods 그 기술을 요구하는 방식, buildings 모든 방식이 기술을 요구하고 그중 하나가 이 기술인 건물,
 * policies 이 기술이 여는 법 (LAW_TECH)
 */
export function unlocksOf(techId: string): { methods: { typeId: string; methodId: string }[]; buildings: string[]; policies: (TaxLaw | InvestLaw)[] } {
  const methods: { typeId: string; methodId: string }[] = [], buildings: string[] = [];
  for (const t of BUILDING_TYPES) {
    for (const m of t.methods) if (m.tech === techId) methods.push({ typeId: t.id, methodId: m.id });
    if (!t.auto && t.methods[0].tech === techId) buildings.push(t.id);
  }
  return { methods, buildings, policies: (Object.keys(LAW_TECH) as (TaxLaw | InvestLaw)[]).filter((l) => LAW_TECH[l] === techId) };
}

export function researchableTechs(c: Company): string[] {
  return Object.values(TECH_BY_ID)
    .filter((t) => !c.research.known.includes(t.id) && t.requires.every((r) => c.research.known.includes(r)))
    .map((t) => t.id);
}

// ---------------------------------------------------------------- 건물

/** 건축사무소가 TUNE.officeIdleDays 일을 넘게 쉬어 인부를 해산한 상태 (그 전에는 쉬어도 일자리와 임금이 그대로다) */
export function disbanded(b: Building): boolean {
  return b.idle && (b.idleDays ?? 0) > TUNE.officeIdleDays;
}

export function slots(b: Building, skill: Skill): number {
  if (!b.active || disbanded(b)) return 0;
  if (skill === 'aristocrat' && b.nobleSeats !== undefined) return b.nobleSeats;
  if (skill === 'gentry') { const g = manorGentrySeats(b); if (g !== undefined) return g; }
  return (getMethod(b.typeId, b.methodId).workers[skill] ?? 0) * b.level * b.utilization;
}

/**
 * 저택 하급 귀족 자리 (TUNE.manorGentrySeats > 0, 저택 상급 귀족 자리 규칙이 있을 때): 상급 귀족 자리 × manorGentrySeats ÷ 100.
 * 아니면 undefined (방식 자리 × 레벨, 저택 레벨은 일자리 없는 하급 귀족이 다 앉을 만큼 커진다, production.ts updateOwnership)
 */
export function manorGentrySeats(b: Building): number | undefined {
  // 저택 지분(TUNE.manorShares): 하급 귀족은 저택에 앉지 않는다 (배당은 지분으로 받는다)
  if (TUNE.manorShares && b.typeId === 'manor') return 0;
  if (!(TUNE.manorGentrySeats > 0) || b.typeId !== 'manor' || b.nobleSeats === undefined) return undefined;
  return (b.nobleSeats * TUNE.manorGentrySeats) / 100;
}

/** 정부 건물: 행정청, 건축사무소, 학교 (왕국 운영에 쓰는 건물). 왕실 것은 늘 다 가동한다. 민영화할 수 있는지는 sellsShares 가 정한다 */
export function isGovernment(typeId: string): boolean {
  let v = GOV_TYPES.get(typeId);
  if (v === undefined) {
    const t = BUILDING_BY_ID[typeId];
    v = !!t.stateOnly || t.methods.some((m) => m.construction);
    GOV_TYPES.set(typeId, v);
  }
  return v;
}
const GOV_TYPES = new Map<string, boolean>();

/**
 * 회사가 그 건물(유형)에 주는 임금표: 왕실의 정부 건물(행정청·건축사무소·학교)은 국영 임금(stateWages),
 * 나머지(왕실 생산 건물 포함)는 회사 임금(wages, 민간처럼 시장에서 정한다).
 * 지역(w, regionId)을 주면 그 지역 시장 임금(Region.wages)이다: 정부 건물은 그 지역 국영 임금(Region.stateWages),
 * 시장임금 정책을 쓰는 회사(플레이어)는 지역 시장 임금 × (1 + 웃돈), AI 회사(민간 상회, 왕실 생산 건물)는 지역 시장 임금 × (1 + 그 지역 웃돈 aiPremium). 지역 임금이 아직 없으면 회사 임금표
 */
export function wagesAt(c: Company, typeId: string, w?: World, regionId?: number): Record<Skill, number> {
  if (w && regionId !== undefined) {
    const r = regionById(w, regionId);
    if (r.wages) {
      if (c.state && isGovernment(typeId)) return r.stateWages ?? c.stateWages ?? r.wages;
      const base = c.wageOffset ? offsetWages(r.wages, c.wageOffset) : r.wages;
      // AI 회사의 지역 웃돈 (aiPolicy.ts adjustPremium, 왕실 선구 건물은 crownPioneerPremium)
      const ai = c.aiPremium?.[regionId];
      return ai ? offsetWages(base, ai.off) : base;
    }
  }
  return c.state && c.stateWages && isGovernment(typeId) ? c.stateWages : c.wages;
}

/** 지역 시장 임금 × (1 + 웃돈), 플레이어 임금 범위(기본 임금의 0.1~10배, commands.ts setWage 와 같다). 웃돈이 모두 0 이면 그 표 그대로 */
export function offsetWages(market: Record<Skill, number>, offset: Record<Skill, number>): Record<Skill, number> {
  if (SKILLS.every((s) => !offset[s])) return market;
  const out = {} as Record<Skill, number>;
  for (const s of SKILLS) { const base = SKILL_DEFS[s].baseWage; out[s] = Math.min(base * 10, Math.max(base * 0.1, market[s] * (1 + offset[s]))); }
  return out;
}

/** 국고가 운영비(임금·원료)를 내는 정부 건물: 행정청·학교. 건축사무소는 공사 수수료를 받는 국영 사업이다 (이익·손실이 국고로) */
export function isBudgetFunded(typeId: string): boolean {
  return !!BUILDING_BY_ID[typeId].stateOnly;
}

/** 민영화할 수 있는 왕실 건물: 왕실만 짓는 건물(행정청·학교), 자동 건물, 무역소(금고를 레벨마다 나누지 않는다)를 뺀 모두 */
export function sellsShares(typeId: string): boolean {
  return !BUILDING_BY_ID[typeId].auto && !BUILDING_BY_ID[typeId].stateOnly && typeId !== TRADING_POST;
}

/** 소작지인가 (자동 건물 중 소유 건물이 아닌 것) */
export function isSubsistence(typeId: string): boolean {
  const t = BUILDING_BY_ID[typeId];
  return !!t.auto && !t.ownership;
}

/** 소작지의 소작농 자리 (노동 인구) */
export function peasantSlots(b: Building): number {
  return isSubsistence(b.typeId) ? b.level * SUBSISTENCE.workersPerCell : 0;
}

export function emptyJobs(): Record<Skill, number> {
  return { unskilled: 0, farmer: 0, skilled: 0, expert: 0, gentry: 0, capitalist: 0, aristocrat: 0 };
}

interface EfficiencyParts {
  experience: number;
  scale: number;
  perk: number;
  crew: number;
  total: number;
}

export function efficiencyParts(b: Building): EfficiencyParts {
  const experience = 0.4 + 0.6 * expOf(b);
  const scale = scaleBonus(b.level);
  const perk = 1 + (b.regionalBonus ?? regionPerk(b.regionId, b.typeId));
  return { experience, scale, perk, crew: crewOf(b), total: experience * scale * perk };
}

export function efficiency(b: Building): number {
  return efficiencyParts(b).total;
}

/** 임금 기준 가중 평균 충원율 0..1 */
export function staffing(b: Building): number {
  let need = 0, have = 0;
  for (const s of SKILLS) {
    const n = slots(b, s);
    need += n * SKILL_DEFS[s].baseWage;
    have += Math.min(n, b.employed[s]) * SKILL_DEFS[s].baseWage;
  }
  return need > 0 ? have / need : 0;
}

interface MethodEstimate {
  revenue: number;
  inputCost: number;
  wageCost: number;
  profit: number;
  margin: number;
}

/** 레벨 1 하루 인건비. 민간 건물의 소유 직종 자리는 배당을 받으므로 빼고 센다 */
export function wageCostOf(method: MethodDef, wages: Record<Skill, number>, stateOwned = true): number {
  let v = 0;
  for (const s of SKILLS) if (!paysDividend(stateOwned, s)) v += (method.workers[s] ?? 0) * wages[s];
  return v;
}

/**
 * 징수율: 행정청이 감당하는 인구 / 왕국 인구 = x 일 때 x / (1 + x). 한도가 인구와 같으면 50%, 2배면 67%, 3배면 75%.
 * 100%에는 닿지 않고, 행정청을 늘릴수록 더 걷히는 몫이 줄어든다
 */
export function collectionRatio(capacity: number, people: number): number {
  if (people <= 0) return 1;
  const x = Math.max(0, capacity) / people;
  return x / (1 + x);
}

/** 지역 시장의 현재 가격과 주어진 임금으로 본 레벨 1 만원 가동 하루 손익 */
export function estimateMethod(w: World, regionId: number, typeId: string, methodId: string, wages: Record<Skill, number>, stateOwned = true): MethodEstimate {
  const method = getMethod(typeId, methodId);
  const mk = regionById(w, regionId).market;
  let revenue = 0;
  // 행정청: 감당하는 인구만큼의 세금. 한도가 인구보다 크면 남는 한도는 놀고 있다
  if (method.taxCapacity) {
    const k = w.kingdoms.find((x) => x.id === regionById(w, regionId).kingdomId);
    // 이 1레벨이 없을 때보다 더 걷히는 세금 (징수율 곡선의 마지막 한 칸)
    if (k) {
      const cap = k.taxCapacity ?? 0, n = k.taxDue ?? 0;
      revenue += (k.taxOwed ?? 0) * (collectionRatio(cap, n) - collectionRatio(cap - method.taxCapacity * TUNE.adminScale, n));
    }
  }
  let inputCost = 0;
  const io = methodGoods(method);
  if (io.out.length) {
    const perk = 1 + regionPerk(regionId, typeId, w);
    for (const g of io.out) revenue += method.outputs[g]! * perk * mk[g].price * sellThrough(mk[g]);
  }
  for (const g of io.in) inputCost += method.inputs[g]! * mk[g].price;
  const wageCost = wageCostOf(method, wages, stateOwned);
  const cost = inputCost + wageCost;
  const profit = revenue - cost;
  return { revenue, inputCost, wageCost, profit, margin: cost > 0 ? profit / cost : 0 };
}

/** 내놓은 물건 중 팔리는 비율의 추정 (평균 수요 / 평균 공급) */
export function sellThrough(mg: { demandEma: number; supplyEma: number }): number {
  return mg.supplyEma > 1e-6 ? clamp(mg.demandEma / mg.supplyEma, 0, 1) : 1;
}

/** 지역의 가동 중인 건물이 사람을 다 뽑고 돌 때 하루에 만드는 양 */
export function outputCapacity(w: World, regionId: number, g: GoodId): number {
  let q = 0;
  for (const b of w.buildings) {
    if (b.regionId !== regionId || !b.active) continue;
    const out = getMethod(b.typeId, b.methodId).outputs[g];
    if (out) q += out * b.level * b.utilization;
  }
  return q;
}

/** 수요·공급 이동평균이 이 아래면 거래가 없는 것으로 본다 */
export const FLOW_ZERO = 1e-6;

/**
 * 예상 공급 ÷ 수요 (읽기 전용, 오버홀 03 5-1·6장): (지역 공급 이동평균 + 그 지역에서 g 를 내는 공사 중 레벨의 산출 + addOutput) ÷ 지역 수요 이동평균.
 * 공사 중 레벨의 산출 = 모든 회사의 공사(증설·신규)마다 레벨 수 × 그 방식의 g 산출 × (1 + 지역 특산 보너스), 사람을 다 뽑고 다 가동한다고 본다.
 * 수요 이동평균이 FLOW_ZERO 이하이면 null (S/D 를 정의하지 않는다). AI 증설 검사(aiBuild.ts reserveLevels, TUNE.aiGlutSD, methodSD 를 거쳐 상품마다)와
 * 건설 화면의 "레벨 +N 뒤 예상 공급 ÷ 수요"(addOutput = N × 레벨당 산출)가 같은 함수를 쓴다. 세계를 바꾸지 않는다
 */
export function projectedSD(w: World, regionId: number, g: GoodId, addOutput = 0): number | null {
  const mk = regionById(w, regionId).market[g];
  if (mk.demandEma <= FLOW_ZERO) return null;
  let pending = 0;
  for (const k of w.constructions) {
    if (k.regionId !== regionId) continue;
    const out = getMethod(k.typeId, k.methodId).outputs[g];
    if (out) pending += out * (k.levels ?? 1) * (1 + regionPerk(regionId, k.typeId, w));
  }
  return (mk.supplyEma + pending + addOutput) / mk.demandEma;
}

/**
 * 지금 공급 ÷ 수요 (읽기 전용): 지역 공급 이동평균 ÷ 수요 이동평균 (공사 중 레벨은 넣지 않는다). 수요 이동평균이 FLOW_ZERO 이하이면 null.
 */
export function currentSD(w: World, regionId: number, g: GoodId): number | null {
  const mk = regionById(w, regionId).market[g];
  return mk.demandEma > FLOW_ZERO ? mk.supplyEma / mk.demandEma : null;
}

/**
 * 예상 S/D 검사(오버홀 03 5-1)가 보는 방식의 산출 상품: 기본가로 잰 산출 값(양 × 기본가)이 가장 큰 상품 (같으면 outputs 에 먼저 나온 것).
 * 산출이 여럿인 방식(혼합 방식)의 대표 상품이다. 증설 검사는 산출 전부를 보는 methodSD 를 쓰고, 이 함수는 넘침 퇴출 묶음·화면 미리보기가 쓴다. 산출이 없으면 null
 */
export function mainOutput(typeId: string, methodId: string): GoodId | null {
  let best: GoodId | null = null, v = -Infinity;
  for (const [g, q] of Object.entries(getMethod(typeId, methodId).outputs) as [GoodId, number][]) {
    const x = q * GOODS[g].basePrice;
    if (q > 0 && x > v) { v = x; best = g; }
  }
  return best;
}

/**
 * 방식의 예상 공급 ÷ 수요: 산출 상품마다 projectedSD 를 기본가 산출 값으로 가중 평균한다 (읽기 전용). 산출이 하나면 projectedSD 와 같다.
 * 수요가 없는 상품(null)은 빼고 나머지로 평균한다. 전부 없거나 산출이 없으면 null. AI 증설 검사·증설 지역 고르기(ai.ts)가 쓴다
 */
export function methodSD(w: World, regionId: number, typeId: string, methodId: string): number | null {
  let v = 0, sum = 0;
  for (const [g, q] of Object.entries(getMethod(typeId, methodId).outputs) as [GoodId, number][]) {
    const sd = q > 0 ? projectedSD(w, regionId, g) : null;
    if (sd === null) continue;
    const x = q * GOODS[g].basePrice;
    v += x; sum += x * sd;
  }
  return v > 0 ? sum / v : null;
}

/** 가격 공식 (빅토리아3): 기본가 × (1 + 0.75 × clamp((구매 − 판매) / min(구매, 판매), ±1)) */
export function priceFormula(g: GoodId, demand: number, supply: number): number {
  const base = GOODS[g].basePrice;
  const lo = Math.min(demand, supply);
  const x = lo > FLOW_ZERO ? clamp((demand - supply) / lo, -1, 1) : demand > supply ? 1 : supply > demand ? -1 : 0;
  return base * (1 + 0.75 * x);
}

// ---------------------------------------------------------------- 임금·고용

/** 시장임금: 고용 가중 평균 임금 (자기 회사 제외). 고용이 없으면 기본 임금. skills 에 없는 직종은 0 */
function marketWagesOf(w: World, skills: readonly Skill[], excludeCompanyId?: number): Record<Skill, number> {
  const paid = emptyJobs(), n = emptyJobs();
  for (const b of w.buildings) {
    if (b.companyId === excludeCompanyId || !skills.some((s) => b.employed[s] > 0)) continue;
    const c = companyById(w, b.companyId);
    if (!c) continue;
    const t = wagesAt(c, b.typeId, w, b.regionId);
    for (const s of skills) if (b.employed[s] > 0) { paid[s] += b.employed[s] * t[s]; n[s] += b.employed[s]; }
  }
  for (const s of skills) paid[s] = n[s] > 0 ? paid[s] / n[s] : SKILL_DEFS[s].baseWage;
  return paid;
}

/** 한 직종의 시장임금 */
export function marketWage(w: World, skill: Skill, excludeCompanyId?: number): number {
  return marketWagesOf(w, [skill], excludeCompanyId)[skill];
}

/** 직종마다 marketWage (한 번에 센다) */
export function marketWages(w: World, excludeCompanyId?: number): Record<Skill, number> {
  return marketWagesOf(w, SKILLS, excludeCompanyId);
}

/** 지역의 이 직종 실업률 (노동 인구 기준) */
export function regionUnemployment(w: World, regionId: number, prof: PopClass): number {
  let all = 0, idle = 0;
  for (const p of w.pops) {
    if (p.regionId !== regionId || p.prof !== prof) continue;
    all += p.size;
    if (p.work === 0) idle += p.size;
  }
  return all > 0 ? idle / all : 0;
}

export function unemploymentRate(w: World, prof: PopClass): number {
  let all = 0, idle = 0;
  for (const p of w.pops) {
    if (p.prof !== prof) continue;
    all += p.size;
    if (p.work === 0) idle += p.size;
  }
  return all > 0 ? idle / all : 0;
}

export function colonyPopulation(w: World, prof: PopClass): number {
  let n = 0;
  for (const p of w.pops) if (p.prof === prof) n += p.size;
  return n;
}

/** 대륙 전체 직종 생활수준 (인구 가중 평균) */
/** 생활수준 (빅토리아3): 부를 바탕으로, 필요를 못 채운 만큼 깎인다 */
export function popSol(p: Pop): number {
  if (p.life) return p.life.sol;
  return Math.max(WEALTH_MIN, wealthOf(p) * p.fulfillment);
}

export function colonySol(w: World, prof: PopClass): number {
  let v = 0, n = 0;
  for (const p of w.pops) if (p.prof === prof) { v += popSol(p) * p.size; n += p.size; }
  return n > 0 ? v / n : 0;
}

// ---------------------------------------------------------------- 기타

/** 아직 승급이나 철거가 걸리지 않은 레벨 수. 승급과 철거는 이만큼까지만 더 걸 수 있다 */
export function freeLevels(w: World, b: Building): number {
  let n = b.level - (b.shrinking ?? 0);
  for (const k of w.constructions) if (k.targetBuildingId === b.id && (k.upgrade || k.demolition)) n -= k.levels ?? 1;
  return Math.max(0, n);
}

/**
 * 회사의 그 지역·그 종류 건물 (공사가 붙을 건물). 한 회사는 지역마다 종류마다 건물 하나다.
 * TUNE.aiMixedMethods 이면 방식마다 하나다 (methodId 가 같은 건물만 찾는다)
 */
export function ownBuildingAt(w: World, companyId: number, regionId: number, typeId: string, methodId?: string): Building | undefined {
  const mixed = (w.config.atlasTiers || !!TUNE.aiMixedMethods) && methodId !== undefined;
  return w.buildings.find((b) => b.companyId === companyId && b.regionId === regionId && b.typeId === typeId && (!mixed || b.methodId === methodId));
}

export function companyById(w: World, id: number): Company | undefined {
  for (const c of w.companies) if (c.id === id) return c;
  return undefined;
}

export function playerCompany(w: World): Company | undefined {
  return w.companies.find((c) => c.isPlayer);
}

export function goodName(g: GoodId): string {
  return GOODS[g].name;
}

export function newBuilding(id: number, typeId: string, regionId: number, companyId: number, methodId: string, level: number, stateOwned = false): Building {
  return {
    id, typeId, regionId, companyId, level, methodId, stateOwned, active: true, utilization: 1, lastSwitchTick: -1e9, exp: 0, crew: 0, idle: false,
    employed: emptyJobs(), stock: {}, outStock: {}, unpaid: false,
    last: emptyStats(), profitEma: 0, lossWeeks: 0, pausedWeeks: 0,
  };
}

export function emptyStats() {
  return { revenue: 0, inputCost: 0, wageCost: 0, staffing: 0, inputFill: 1, output: {} as GoodBag, points: 0 };
}

const EVENT_CAP = 300;

export function logEvent(
  w: World, companyId: number | null, text: string,
  opts: { kind?: EventKind; regionId?: number; buildingId?: number; en?: string; topic?: EventTopic } = {},
) {
  w.events.push({ tick: w.tick, companyId, text, ...(opts.en ? { textEn: opts.en } : {}), kind: opts.kind ?? 'info', regionId: opts.regionId, buildingId: opts.buildingId, ...(opts.topic ? { topic: opts.topic } : {}) });
  if (w.events.length > EVENT_CAP) w.events.splice(0, w.events.length - EVENT_CAP);
}

export function alertOnce(
  w: World, key: string, cooldown: number, companyId: number | null, text: string,
  opts: { kind?: EventKind; regionId?: number; buildingId?: number; en?: string } = {},
): boolean {
  const last = w.alertState[key];
  if (last !== undefined && w.tick - last < cooldown) {
    // 아직 걸려 있는 알림은 새로 내지 않고 마지막 소식의 글만 오늘 값으로 고친다 (묶은 목록이 바뀌어도 낡은 글이 남지 않게)
    for (let i = w.events.length - 1; i >= 0; i--) {
      const e = w.events[i];
      if (e.key !== key) continue;
      e.text = text;
      if (opts.en) e.textEn = opts.en;
      e.regionId = opts.regionId;
      e.buildingId = opts.buildingId;
      break;
    }
    return false;
  }
  w.alertState[key] = w.tick;
  logEvent(w, companyId, text, opts);
  w.events[w.events.length - 1].key = key;
  return true;
}
