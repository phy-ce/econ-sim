import {
  ABS_LIMITS, BUILDING_BY_ID, BUILDING_TYPES, GOOD_IDS, GOODS, HARVEST_KINDS, HARVEST_MAX_SEASONS, HARVEST_SEASON_DAYS, HARVEST_SPREAD, HARVEST_STEP, LAW_TECH, LAND_NAMES, LAND_NAMES_EN,
MAX_POINTS_PER_LEVEL_DAY, ATLAS_REGIONS, SKILL_DEFS, SUBSISTENCE, TECH_BY_ID, VEIN_NAMES, VEIN_NAMES_EN, getMethod, methodGoods, regionPerk, scaleBonus, TUNE,
  buildPointsOf, TRADING_POST, TICKS_PER_YEAR, lockedGoodsFor,
} from './data';
import { regionNameEn } from './i18n';
import { borderCost } from './kingdoms';
import { clamp } from './rng';
import { DEPOSITS, OWNERS, SKILLS, WEALTH_MIN, crewOf, expOf, wealthOf } from './types';
import type {
  Building, BuildingTypeDef, Company, DepositId, EventKind, EventTopic, GoodBag, GoodId, HarvestCondition, InvestLaw, LandType, MethodDef, Pop, PopClass, Quake, QuakeKind, Region, Skill, TaxLaw, World,
} from './types';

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

// ---------------------------------------------------------------- 땅과 매장량

const landOf = (typeId: string) => BUILDING_BY_ID[typeId].land;

/** 지역에서 그 땅을 쓰고 있는 레벨 수 (공사 중 포함). 소작지는 빈 땅에 자동으로 생기므로 세지 않는다. 땅을 쓰지 않는 건물(행정청·학교)은 어느 땅에도 세지 않는다 */
export function landUsed(w: World, regionId: number, land: LandType): number {
  let n = 0;
  for (const b of w.buildings) if (b.regionId === regionId && landOf(b.typeId) === land && !BUILDING_BY_ID[b.typeId].auto) n += b.level;
  for (const k of w.constructions) if (!k.upgrade && !k.demolition && k.regionId === regionId && landOf(k.typeId) === land) n += k.levels ?? 1;
  return n;
}

export function landFree(w: World, regionId: number, land: LandType): number {
  return regionById(w, regionId).land[land] - landUsed(w, regionId, land);
}

/** 매장량 중 남은 레벨 수 */
export function depositFree(w: World, regionId: number, dep: DepositId): number {
  let used = 0;
  for (const b of w.buildings) if (b.regionId === regionId && BUILDING_BY_ID[b.typeId].deposit === dep) used += b.level;
  for (const k of w.constructions) if (!k.upgrade && !k.demolition && k.regionId === regionId && BUILDING_BY_ID[k.typeId].deposit === dep) used += k.levels ?? 1;
  return regionById(w, regionId).deposits[dep] - used;
}

/** 이 건물 종류를 몇 레벨 더 지을 수 있는가 (땅 또는 매장량). 땅을 쓰지 않는 건물은 제한이 없다 (Infinity) */
export function roomFor(w: World, regionId: number, typeId: string): number {
  if (typeId === 'harbor' && !regionById(w, regionId).tradeLinks?.port) return 0;
  if (typeId === TRADING_POST && regionById(w,regionId).tradeLinks) return 0;
  const t = BUILDING_BY_ID[typeId];
  const land = t.land ? landFree(w, regionId, t.land) : Infinity;
  return t.deposit ? Math.min(depositFree(w, regionId, t.deposit), land) : land;
}

// ---------------------------------------------------------------- 기상 조건 (빅토리아3 harvest conditions)
//
// 저장하는 상태가 없다. 지역 r 에서 계절 s(90일)에 조건이 시작하는지, 그 종류·강도·길이는 (시드, r, s) 의 해시로 정한다.
// 그래서 어느 날이든 그날의 조건을 다시 계산할 수 있고, 저장·불러오기와 무작위 수열(rand)에 영향이 없다.
// - 진원지: 계절마다 TUNE.harvestChance 확률. 종류는 셋 중 고르게, 강도는 TUNE.harvestIntensity 안에서 고르게,
//   길이는 1~HARVEST_MAX_SEASONS 계절. 첫 계절(0)에는 없다
// - 번짐: 그 계절에 진원지가 된 지역의 이웃마다 HARVEST_SPREAD 확률로 같은 조건(종류·강도·기간)이 걸린다 (빅토리아3 range 1)
// - 한 지역에는 한 번에 하나: 조건이 걸린 지역은 새로 진원지가 되지도, 번져 오는 것을 받지도 않는다.
//   같은 계절이면 자기 진원지가 이웃보다 먼저다

/** 정수 4개 → 0..1 (같은 입력이면 늘 같은 값) */
export function hash01(a: number, b: number, c: number, d: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be59b, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1) ^ Math.imul(d + 0x7f4a7c15, 0x9e3779b1);
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 지역 regionId 가 계절 s 에 진원지가 될 패인가: 그 조건 (start·end 는 틱). 그 지역이 비어 있어야 실제로 시작한다 */
function originAt(seed: number, regionId: number, s: number): HarvestCondition | null {
  if (s < 1 || !(hash01(seed, regionId, s, 1) < TUNE.harvestChance)) return null;
  const def = HARVEST_KINDS[Math.floor(hash01(seed, regionId, s, 2) * HARVEST_KINDS.length)];
  const [lo, hi] = TUNE.harvestIntensity;
  const intensity = lo + Math.floor(hash01(seed, regionId, s, 3) * (hi - lo + 1));
  const seasons = 1 + Math.floor(hash01(seed, regionId, s, 4) * HARVEST_MAX_SEASONS);
  return {
    kind: def.id, lands: def.lands, intensity, cut: Math.min(1, intensity * HARVEST_STEP), origin: regionId,
    start: s * HARVEST_SEASON_DAYS, end: (s + seasons) * HARVEST_SEASON_DAYS,
  };
}

/**
 * 계절마다 각 지역(w.regions 순서)에 걸린 조건. 앞 계절에서 이어진 것을 알아야 새로 시작하는지 정할 수 있어서 계절 1부터 차례로 센다.
 * 값은 시드·지역·조정값만으로 정해지므로 캐시는 결과를 바꾸지 않는다 (불러온 세계는 처음부터 다시 센다)
 */
const harvestCache = {
  seed: NaN, regions: null as Region[] | null, chance: NaN, lo: NaN, hi: NaN,
  index: new Map<number, number>(), seasons: [] as (HarvestCondition | null)[][],
};

function seasonList(w: World, s: number): (HarvestCondition | null)[] {
  const h = harvestCache, [lo, hi] = TUNE.harvestIntensity;
  if (h.seed !== w.seed || h.regions !== w.regions || h.chance !== TUNE.harvestChance || h.lo !== lo || h.hi !== hi) {
    Object.assign(h, { seed: w.seed, regions: w.regions, chance: TUNE.harvestChance, lo, hi });
    h.index = new Map(w.regions.map((r, i) => [r.id, i]));
    h.seasons = [w.regions.map(() => null)];
  }
  const list = h.seasons;
  while (list.length <= s) {
    const s1 = list.length, t = s1 * HARVEST_SEASON_DAYS, prev = list[s1 - 1];
    // 지난 계절의 조건이 아직 이어지는 지역은 비어 있지 않다
    const busy = prev.map((c) => (c && t < c.end ? c : null));
    const own = w.regions.map((r, i) => (busy[i] ? null : originAt(w.seed, r.id, s1)));
    list.push(w.regions.map((r, i) => {
      if (busy[i] || own[i]) return busy[i] ?? own[i];
      for (const n of r.neighbors) {
        const o = own[h.index.get(n) ?? -1];
        if (o && hash01(w.seed, r.id, s1, 100 + n) < HARVEST_SPREAD) return o;
      }
      return null;
    }));
  }
  return list[s];
}

/**
 * 정해 둔 기상 조건 (실험·시나리오가 넣는다. 본 게임은 빈 목록이고 저장하지 않는다. src/lab/micro.ts 'harvest' 충격).
 * 그 지역·날짜에 걸린 것이 있으면 무작위 조건보다 먼저다
 */
export const SCRIPTED_HARVESTS: (HarvestCondition & { regionId: number })[] = [];

function scriptedHarvest(regionId: number, tick: number): HarvestCondition | null {
  for (const h of SCRIPTED_HARVESTS) if (h.regionId === regionId && h.start <= tick && tick < h.end) return h;
  return null;
}

/** 무작위 조건도 정해 둔 조건도 없다 */
const noHarvest = () => !(TUNE.harvestChance > 0) && SCRIPTED_HARVESTS.length === 0;

/** 이 지역에 tick 날 걸린 기상 조건 (없으면 null) */
export function harvestCondition(w: World, regionId: number, tick = w.tick): HarvestCondition | null {
  if (noHarvest() || tick < 0) return null;
  if (SCRIPTED_HARVESTS.length) { const h = scriptedHarvest(regionId, tick); if (h) return h; }
  if (!(TUNE.harvestChance > 0)) return null;
  const list = seasonList(w, Math.floor(tick / HARVEST_SEASON_DAYS));
  return list[harvestCache.index.get(regionId) ?? -1] ?? null;
}

/** 이 지역 이 땅의 tick 날 산출 배율 (1 = 평년). 소작 수확과 농지·산림·광맥 건물의 투입·산출에 곱한다 (효율과 따로) */
export function harvestFactor(w: World, regionId: number, land: LandType | undefined, tick = w.tick): number {
  if (noHarvest() || !land || land === 'plot') return 1;
  const c = harvestCondition(w, regionId, tick);
  return c && c.lands.includes(land) ? 1 - c.cut : 1;
}

/**
 * 하루 rate 로 움직이는 이동평균(시장 공급 EMA)에 남아 있는 배율: lag 일 전부터 거꾸로 90일 동안의 배율을 그 이동평균과 같은 가중치로 더한다.
 * 조건이 시작한 직후에는 1에 가깝고, 끝난 뒤 몇 주 동안은 1보다 작다 (outlook.ts 가 줄어든 공급을 평년 양으로 되돌릴 때 쓴다)
 */
export function harvestFactorEma(w: World, regionId: number, land: LandType | undefined, rate: number, lag: number): number {
  if (noHarvest() || !land || land === 'plot') return 1;
  let f = 0, wt = rate;
  for (let k = 0; k < HARVEST_SEASON_DAYS; k++, wt *= 1 - rate) f += wt * harvestFactor(w, regionId, land, w.tick - lag - k);
  return f + wt / rate; // 그보다 오래된 날은 평년으로 본다 (남은 가중치 (1 − rate)^90)
}

/** 라벨: "가뭄 농지 −20% · 45일" / "Drought farmland −20% · 45 d" (조건이 없으면 null). 화면과 알림이 같이 쓴다 */
export function harvestLabel(w: World, regionId: number, en = false): string | null {
  const c = harvestCondition(w, regionId);
  if (!c) return null;
  const def = HARVEST_KINDS.find((d) => d.id === c.kind)!;
  const pct = Math.round(c.cut * 100), days = c.end - w.tick;
  return en
    ? `${def.nameEn} ${c.lands.map((l) => LAND_NAMES_EN[l].toLowerCase()).join(', ')} −${pct}% · ${days} d`
    : `${def.name} ${c.lands.map((l) => LAND_NAMES[l]).join('·')} −${pct}% · ${days}일`;
}

// ---------------------------------------------------------------- 소작지 재해 (시제품, TUNE.quakeChance 기본 0 = 끔)
//
// 한 줄 규칙: 재해(지진·홍수)가 나면 그 지역 소작지 칸의 quakeLoss(반올림)가 quakeYears 년 동안 소작농을 받지 못한다.
// 기상 조건과 같이 저장하는 상태가 없다: 해 y(1부터)에 지역 r 에서 재해가 나는지, 그해 며칠째인지, 종류는 (시드, r, y) 해시로 정한다.
// 한 지역에 재해가 겹치면 손실은 더하지 않고 늦게 난 것이 끝날 때까지 이어진다. 칸이 준 뒤의 일(넘친 소작농 해고 → 실업 → 채용·이주)은 지금 규칙 그대로다.

const QUAKE_KINDS: { id: QuakeKind; name: string; nameEn: string }[] = [
  { id: 'quake', name: '지진', nameEn: 'Earthquake' },
  { id: 'flood', name: '홍수', nameEn: 'Flood' },
];

/** 정해 둔 재해 (실험·시나리오가 넣는다. 본 게임은 빈 목록이고 저장하지 않는다. src/lab/micro.ts 'quake' 충격) */
export const SCRIPTED_QUAKES: Quake[] = [];

/** 해 y 에 지역 regionId 에서 나는 재해 (없으면 null). 첫해(0)에는 없다 */
function quakeOrigin(seed: number, regionId: number, y: number): Quake | null {
  if (y < 1 || !(hash01(seed, regionId, y, 1001) < TUNE.quakeChance)) return null;
  const start = y * TICKS_PER_YEAR + Math.floor(hash01(seed, regionId, y, 1002) * TICKS_PER_YEAR);
  const kind = QUAKE_KINDS[Math.floor(hash01(seed, regionId, y, 1003) * QUAKE_KINDS.length)].id;
  return { kind, regionId, loss: TUNE.quakeLoss, start, end: start + Math.round(TUNE.quakeYears * TICKS_PER_YEAR) };
}

/** 이 지역에 tick 날 걸린 소작지 재해 (여럿이면 늦게 시작한 것, 없으면 null) */
export function quakeAt(w: World, regionId: number, tick = w.tick): Quake | null {
  let best: Quake | null = null;
  for (const q of SCRIPTED_QUAKES) if (q.regionId === regionId && q.start <= tick && tick < q.end && (!best || q.start > best.start)) best = q;
  if (TUNE.quakeChance > 0 && tick >= 0) {
    const y = Math.floor(tick / TICKS_PER_YEAR);
    for (let k = y - Math.ceil(TUNE.quakeYears) - 1; k <= y; k++) {
      const q = quakeOrigin(w.seed, regionId, k);
      if (q && q.start <= tick && tick < q.end && (!best || q.start > best.start)) best = q;
    }
  }
  return best;
}

/** 재해로 못 쓰는 소작지 칸: 빈 농지 칸 free 중 손실 비율만큼 (반올림). 재해가 없으면 0 */
export function quakeLostCells(free: number, q: Quake | null): number {
  return q ? Math.round(free * q.loss) : 0;
}

/** 라벨: "지진 소작지 −25% (3칸) · 1080일" / "Earthquake tenant land −25% (3 cells) · 1080 d" (재해가 없으면 null). 사건 열과 사전이 같이 쓴다 */
export function quakeLabel(w: World, regionId: number, en = false): string | null {
  const q = quakeAt(w, regionId);
  if (!q) return null;
  const def = QUAKE_KINDS.find((d) => d.id === q.kind)!;
  const cells = quakeLostCells(Math.max(0, Math.floor(landFree(w, regionId, 'arable'))), q);
  const pct = Math.round(q.loss * 100), days = q.end - w.tick;
  return en ? `${def.nameEn} tenant land −${pct}% (${cells} cells) · ${days} d` : `${def.name} 소작지 −${pct}% (${cells}칸) · ${days}일`;
}

// ---------------------------------------------------------------- 탐광
//
// 광맥 잠재량(REGIONS veins)은 지형으로 고정이고, 그중 찾은 만큼이 Region.deposits 다 (광산은 찾은 광맥에만 짓는다).
// 시작할 때 잠재량 × TUNE.prospectStart 를 안다. 계절(90일)이 바뀌는 날마다 지역·자원마다 남은 잠재량이 있으면
// (시드, 지역, 계절, 자원) 해시로 TUNE.prospectChance 확률에 잠재량 × TUNE.prospectFind 를 찾는다.
// 무작위 수열(rand)을 쓰지 않고, 찾은 양은 deposits 에 저장되므로 저장·불러오기에도 같다.

const round10 = (x: number) => Math.max(0, Math.round(x / 10) * 10);

/** 시작할 때 알려진 광맥 */
export function knownVeins(veins: Record<DepositId, number>): Record<DepositId, number> {
  return Object.fromEntries(DEPOSITS.map((d) => [d, Math.min(veins[d], round10(veins[d] * TUNE.prospectStart))])) as Record<DepositId, number>;
}

/** 남은 (아직 못 찾은) 광맥 잠재량 */
export function veinsLeft(w: World, regionId: number, dep: DepositId): number {
  const def = ATLAS_REGIONS.find((d) => d.id === regionId);
  return Math.max(0, (def?.veins[dep] ?? 0) - regionById(w, regionId).deposits[dep]);
}

/** 계절이 바뀌는 날(w.tick 이 계절 첫날) 탐광: 찾은 광맥을 deposits 와 land.ore 에 더하고 그 지역 왕실에 알린다 */
export function prospect(w: World) {
  if (w.tick <= 0 || w.tick % HARVEST_SEASON_DAYS !== 0 || !(TUNE.prospectChance > 0)) return;
  const s = w.tick / HARVEST_SEASON_DAYS;
  for (const r of w.regions) {
    const def = ATLAS_REGIONS.find((d) => d.id === r.id);
    if (!def) continue;
    DEPOSITS.forEach((dep, i) => {
      const left = veinsLeft(w, r.id, dep);
      if (left <= 0 || !(hash01(w.seed, r.id, s, 300 + i) < TUNE.prospectChance)) return;
      const found = Math.min(left, Math.max(10, round10(def.veins[dep] * TUNE.prospectFind)));
      r.deposits[dep] += found;
      r.land.ore = DEPOSITS.reduce((a, d) => a + r.deposits[d], 0);
      const crown = w.kingdoms.find((k) => k.id === r.kingdomId)?.governmentId ?? null;
      logEvent(w, crown, `${r.name} ${VEIN_NAMES[dep]} +${found}`, { kind: 'info', regionId: r.id, en: `${regionNameEn(r.id)} ${VEIN_NAMES_EN[dep]} +${found}` });
    });
  }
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
      // AI 회사의 지역 웃돈 (ai.ts adjustPremium, 왕실 선구 건물은 crownPioneerPremium)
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

/**
 * 건축사무소 방식의 이익률 (매출 대비): 방식 단계에 따라 30% + 단계 × 10% (목조 30%, 목재 비계 40%, 철골 50%).
 * 2026-12-24 사용자가 세트 여섯 비교(DECISIONS 7-78)에서 E안을 골랐다 (7-79, 그 전 20/30/40%). 방식 사다리(단계마다 이익 ×2)와는 다르다.
 */
export const OFFICE_MARGIN = { base: 0.3, step: 0.1 };
export function officeMargin(methodId: string): number {
  const i = BUILDING_BY_ID.builder.methods.findIndex((m) => m.id === methodId);
  return OFFICE_MARGIN.base + OFFICE_MARGIN.step * Math.max(0, i);
}

/**
 * 건축사무소 수수료 배율: 다 돌 때의 비용 × 이 값 = 비용 ÷ (1 − 이익률). 포인트당 값은 officePrice 가 정하고, 왕실 공사도 같은 값을 낸다
 */
export function officeFeeMult(methodId: string): number {
  return 1 / (1 - officeMargin(methodId));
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

/** 레벨 주인 하나: 국가, 또는 어느 지역의 저택·금융가 (ownerBuildingId = 그 소유 건물 id, regionId = 그 지역) */
export interface LevelOwner { owner: 'state' | 'manor' | 'finance' | 'trading_post'; ownerBuildingId?: number; regionId?: number; levels: number }

/**
 * 건물 레벨의 주인 목록 (화면의 소유 비율 막대용). 국영 건물은 모두 국가, 민간 건물은 owners (공사비를 낸 저택·금융가, 소유 건물 id 순).
 * 자동 건물(소작지·저택·금융가)은 빈 목록
 */
export function levelOwnersOf(w: World, b: Building): LevelOwner[] {
  if (BUILDING_BY_ID[b.typeId].auto) return [];
  if (b.stateOwned) return b.level > 0 ? [{ owner: 'state', levels: b.level }] : [];
  const out: LevelOwner[] = [];
  for (const id of Object.keys(b.owners ?? {}).map(Number).sort((a, c) => a - c)) {
    const n = b.owners![id];
    const o = w.buildings.find((x) => x.id === id);
    if (n > 0 && o) out.push({ owner: o.typeId === TRADING_POST ? TRADING_POST : o.typeId === 'manor' ? 'manor' : 'finance', ownerBuildingId: id, regionId: o.regionId, levels: n });
  }
  return out;
}

/** 소유 건물(저택·금융가)인가 */
export function isOwnerBuilding(typeId: string): boolean {
  return !!BUILDING_BY_ID[typeId].ownership;
}

/** 민간 건물 b 에서 소유 건물 ownerId 의 레벨을 n 만큼 늘리거나(+) 줄인다 (0이 되면 지운다) */
export function addOwnerLevels(b: Building, ownerId: number, n: number) {
  const o = (b.owners ??= {});
  const v = (o[ownerId] ?? 0) + n;
  if (v > 0) o[ownerId] = v; else delete o[ownerId];
}

/** 소유 건물(저택·금융가)이 가진 것: 'full'/'share' 민간 건물의 레벨 (share = 가진 레벨 ÷ 건물 레벨, 다른 지역 건물도 된다), 'rent' 소작지(지대, 같은 지역 저택만) */
export interface Holding { building: Building; kind: 'full' | 'share' | 'rent'; share: number }
export function holdingsOf(w: World, owner: Building): Holding[] {
  const out: Holding[] = [];
  for (const b of w.buildings) {
    if (b === owner) continue;
    if (isSubsistence(b.typeId)) { if (owner.typeId === 'manor' && b.regionId === owner.regionId) out.push({ building: b, kind: 'rent', share: 1 }); continue; }
    const n = b.owners?.[owner.id] ?? 0;
    if (n <= 0 || b.level <= 0) continue;
    out.push({ building: b, kind: n >= b.level ? 'full' : 'share', share: n / b.level });
  }
  return out;
}

/** 이 자리는 임금 대신 배당을 받는가: 민간 건물의 소유 직종 자리 (국영 건물은 국가가 주인이라 모두 임금) */
export function paysDividend(stateOwned: boolean | undefined, s: Skill): boolean {
  return !stateOwned && (OWNERS as Skill[]).includes(s);
}

/** 건물 b 의 직종 s 자리는 임금 대신 몫(배당·지대)을 받는가: 소유 건물(저택·금융가)의 모든 자리 + paysDividend */
export function paysShare(b: Building, s: Skill): boolean {
  return !!BUILDING_BY_ID[b.typeId].ownership || paysDividend(b.stateOwned, s);
}

/** 소유 건물에서 직종 1명이 받는 몫: 소유 직종 1, 하급 귀족 TUNE.gentryShare */
export function shareWeight(s: PopClass): number {
  return s === 'gentry' ? TUNE.gentryShare : 1;
}

/** 소유 건물에서 직종 s 한 사람이 받는 하루 몫 추정: 이익 이동평균 × 1명 몫 ÷ 앉은 사람의 몫 합 (s 는 적어도 1명으로 센다) */
export function shareWage(b: Building, s: Skill): number {
  // 금융가 전문가: 보장 임금 + 성과급 (받은 배당 이동평균 × TUNE.financeBonus ÷ 인원)
  if (b.typeId === 'finance') return TUNE.financeWage + (Math.max(0, b.profitEma) * TUNE.financeBonus) / Math.max(ABS_LIMITS.shareMin, b.employed.expert);
  // 저택 지분(TUNE.manorShares): 저택 수입은 앉은 사람이 아니라 지분 주인에게 가므로 저택 자리의 소득은 0 이다
  if (TUNE.manorShares && b.typeId === 'manor') return 0;
  let total = 0;
  for (const k of SKILLS) total += shareWeight(k) * (k === s ? Math.max(ABS_LIMITS.shareMin, b.employed[k]) : b.employed[k]);
  return (Math.max(0, b.profitEma) * shareWeight(s)) / total;
}

export function emptyJobs(): Record<Skill, number> {
  return { unskilled: 0, farmer: 0, skilled: 0, expert: 0, gentry: 0, capitalist: 0, aristocrat: 0 };
}

export interface EfficiencyParts {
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

export interface MethodEstimate {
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
 * 수요 이동평균이 FLOW_ZERO 이하이면 null (S/D 를 정의하지 않는다). AI 증설 검사(ai.ts reserveLevels, TUNE.aiGlutSD, methodSD 를 거쳐 상품마다)와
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
 * (이것을 쓰던 0b′ AI 감축·철거 sdExit·sellDemo 는 2026-11-02 wt-simplify 1-G 에서 지웠다. 읽기 함수로 남긴다)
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

export interface ConstructionEstimate {
  pointsPerDay: number;
  costPerDay: number;
  days: number;
  cost: number;
  required: number;
  /** 이 회사가 내는 돈 ÷ 다 돌 때의 사무소 운영비: 민간은 수수료 배율(사무소 방식별 officeFeeMult 의 운영비 가중 평균), 왕실은 자기 사무소가 지은 몫만큼 1 에 가깝다 (그 이익이 국고로 돌아온다) */
  feeMult: number;
  /** 포인트당 값 (officePrice, 공사가 실제로 내는 값)과 다 돌 때의 포인트당 운영비 */
  feePerPoint: number;
  costPerPoint: number;
}

/** 회사의 건축사무소로 이 건물 1레벨을 지을 때 걸리는 날과 비용 추정 */
/** 이 회사의 공사가 들어가는 공사 명단의 주인: 그 왕국 왕실. 왕국의 건축사무소는 주인이 누구든 이 명단을 함께 짓는다 (officesOf) */
export function builderOf(w: World, c: Company): Company {
  if (c.state) return c;
  const k = w.kingdoms.find((x) => x.id === c.kingdomId);
  return (k && companyById(w, k.governmentId)) ?? c;
}

/** 공사 명단의 주인 builder(왕실)의 왕국에 있는 건축사무소 모두 (왕실 것과 민간 것, 2026-12-23 사용자) */
export function officesOf(w: World, builder: Company): Building[] {
  const out: Building[] = [];
  for (const b of w.buildings) if (getMethod(b.typeId, b.methodId).construction && regionById(w, b.regionId).kingdomId === builder.kingdomId) out.push(b);
  return out;
}

/** 사무소 하나가 일꾼과 자재를 다 받고 다 돌 때의 하루 포인트·임금·자재비 (지금 임금과 지금 그 지역 시장 가격) */
export function officeFull(w: World, b: Building, owner: Company, wages = wagesAt(owner, b.typeId, w, b.regionId)) {
  const e = estimateMethod(w, b.regionId, b.typeId, b.methodId, wages, owner.state);
  return { points: getMethod(b.typeId, b.methodId).construction! * b.level * efficiency(b), wages: e.wageCost * b.level, inputs: e.inputCost * b.level };
}

/**
 * 왕국의 공사 포인트당 값 (하나뿐이다. 2026-12-24 사용자): 다 돌 때의 비용 ÷ (1 − 이익률) ÷ 그때의 포인트. 사무소가 여럿이면 모두 더해 나눈다.
 * 놀거나 자재가 모자라도 값은 그대로이고, 그 손해는 사무소가 진다. cost 는 이익률을 빼고 센 포인트당 비용
 */
export function officePrice(w: World, builder: Company): { fee: number; cost: number } {
  let points = 0, cost = 0, fee = 0;
  for (const b of officesOf(w, builder)) {
    const owner = companyById(w, b.companyId);
    if (!owner || !b.active) continue;
    const f = officeFull(w, b, owner), c = f.wages + f.inputs;
    points += f.points; cost += c; fee += c * officeFeeMult(b.methodId);
  }
  return points > 0 ? { fee: fee / points, cost: cost / points } : { fee: 0, cost: 0 };
}

/** withEstimateCache 안에서는 사무소 합계를 사무소마다 한 번만 센다 (그동안 건물이 안 바뀌는 구간에서만 쓴다) */
let officeCache: Map<number, { pointsPerDay: number; costPerDay: number; ownPoints: number; price: { fee: number; cost: number } }> | null = null;
export function withEstimateCache<T>(fn: () => T): T {
  const outer = officeCache;
  officeCache = new Map();
  try { return fn(); } finally { officeCache = outer; }
}

function officeTotals(w: World, builder: Company) {
  const hit = officeCache?.get(builder.id);
  if (hit) return hit;
  let pointsPerDay = 0, costPerDay = 0, ownPoints = 0;
  for (const b of officesOf(w, builder)) {
    const owner = companyById(w, b.companyId);
    if (!owner || !b.active) continue;
    const m = getMethod(b.typeId, b.methodId);
    const st = b.idle ? 1 : Math.max(0.3, b.last.staffing);
    const points = m.construction! * b.level * b.utilization * st * efficiency(b);
    pointsPerDay += points;
    if (owner === builder) ownPoints += points;
    const f = officeFull(w, b, owner);
    costPerDay += (f.wages + f.inputs) * b.utilization * st;
  }
  const t = { pointsPerDay, costPerDay, ownPoints, price: officePrice(w, builder) };
  officeCache?.set(builder.id, t);
  return t;
}

export function constructionEstimate(w: World, c: Company, typeId: string): ConstructionEstimate {
  const required = buildPointsOf(typeId);
  const builder = builderOf(w, c);
  const { pointsPerDay, costPerDay, ownPoints, price } = officeTotals(w, builder);
  // 한 공사는 레벨당 하루 MAX_POINTS_PER_LEVEL_DAY 까지만 받는다. 비용은 쓴 포인트 × 포인트당 값(officePrice)이다.
  // costPerDay 는 사무소 운영비, cost 는 이 회사가 실제로 내는 돈 (민간은 수수료, 왕실은 다 돌 때의 사무소 운영비)
  // 왕실은 자기 사무소가 지은 몫의 이익만 돌려받는다 (수수료는 포인트 비율로 나눈다)
  const fee = price.cost > 0 ? price.fee / price.cost : 1;
  const feeMult = builder === c ? (ownPoints < pointsPerDay ? fee - (fee - 1) * ownPoints / pointsPerDay : 1) : fee;
  const days = pointsPerDay > 0 ? required / Math.min(pointsPerDay, MAX_POINTS_PER_LEVEL_DAY) : Infinity;
  return { pointsPerDay, costPerDay, days, cost: pointsPerDay > 0 ? required * price.cost * feeMult : Infinity, required, feeMult, feePerPoint: price.fee, costPerPoint: price.cost };
}

export function hasBuilder(w: World, c: Company): boolean {
  const builder = builderOf(w, c);
  return w.buildings.some((b) => getMethod(b.typeId, b.methodId).construction && regionById(w, b.regionId).kingdomId === builder.kingdomId);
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

// ---------------------------------------------------------------- 돈

/**
 * 주인 없는 돈(fund)을 뺀 돈 계정 전부를 정해진 순서로 f 에 넘기고 돌려받은 값으로 바꾼다.
 * 지금 sim 안에서 부르는 곳은 없다 (A0 에서 totalMoney 가 직접 더하게 바뀜). 계정 목록의 기준으로 남겨 둔다: 돈을 가진 계정을 새로 두면 여기와 totalMoney 에 같이 넣는다
 */
export function mapMoney(w: World, f: (x: number) => number): void {
  w.traders.cash = f(w.traders.cash);
  for (const c of w.companies) c.cash = f(c.cash);
  for (const p of w.pops) p.savings = f(p.savings);
  for (const b of w.buildings) if (b.cash !== undefined) b.cash = f(b.cash);
  for (const k of w.constructions) if (k.escrow !== undefined) k.escrow = f(k.escrow);
}

/** 화폐 총량. 세계에 쓰지 않는 읽기 함수라 mapMoney 와 같은 계정을 같은 순서로 더한다 (순서가 같아야 합이 비트까지 같다) */
export function totalMoney(w: World): number {
  let t = w.fund;
  t += w.traders.cash;
  for (const c of w.companies) t += c.cash;
  for (const p of w.pops) t += p.savings;
  for (const b of w.buildings) if (b.cash !== undefined) t += b.cash;
  for (const k of w.constructions) if (k.escrow !== undefined) t += k.escrow;
  return t;
}

/** 국가가 지금까지 새로 만든 돈 (주조 + 국채 발행 − 상환 − 이자 − 상한 소멸) */
export function netMinted(w: World): number {
  const m = w.mint;
  return m.minted + m.issued - m.retired - m.interest;
}

/** 대륙 안의 화폐 + 해외 계정 − 국가가 만든 돈 = 항상 일정해야 한다 (검증용) */
export function moneyIdentity(w: World): number {
  return totalMoney(w) - netMinted(w);
}

/** 왕국의 연간 총생산: 그 왕국 pop 의 소득 합 × 1년 */
export function kingdomGdp(w: World, kingdomId: number): number {
  let daily = 0;
  for (const p of w.pops) if (regionById(w, p.regionId).kingdomId === kingdomId) daily += p.gdpEma ?? p.incomeEma;
  return daily * 360;
}

/**
 * 왕실만 빌린다: 국고가 모자라면 국채를 찍어 빌리고(새 돈), 남으면 갚는다(그 돈은 사라진다). 민간 상회는 빌리지 않는다 (한도 0).
 * 국채 한도 = 기본 한도 + 연간 총생산 × STATE_CREDIT_GDP
 */
export const BASE_CREDIT = ABS_LIMITS.baseCredit;
/** 국채 한도 = 연간 총생산 × 이 비율 */
export const STATE_CREDIT_GDP = 0.25;
export function creditLimit(w: World, c: Company): number {
  return c.state ? ABS_LIMITS.baseCredit + kingdomGdp(w, c.kingdomId) * STATE_CREDIT_GDP : 0;
}

/** 왕실이 국채를 찍어 빌린다. 민간은 0 (빌리지 않는다) */
export function borrow(w: World, c: Company, amount: number): number {
  if (!c.state) return 0;
  const take = Math.max(0, Math.min(amount, creditLimit(w, c) - c.debt));
  if (take <= 0) return 0;
  w.mint.issued += take;
  c.cash += take;
  c.debt += take;
  return take;
}

/** 왕실이 국채를 갚는다 (갚은 돈은 사라진다) */
export function repay(w: World, c: Company, amount: number): number {
  const pay = Math.max(0, Math.min(amount, c.debt, c.cash));
  c.cash -= pay;
  c.debt -= pay;
  w.mint.retired += pay;
  return pay;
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
