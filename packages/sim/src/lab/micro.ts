// 마이크로 세계 (2026-11-01 사용자: "작은 모델, 예를 들어 100명에 건물 규모 같은 것도 축소해서, 모든 사람을 추적하면서 체크하고, 그다음에 전체 게임에서 테스트").
// 왕국 1개·지역 1~2개·인구 약 400명(일하는 사람 약 100명). 세계 규칙은 본 게임 코드 그대로이고, 시작 상태와 건물 표의 '레벨당 양'만 축소 배율로 줄인다.
// lab 은 sim 을 import 해도 되지만 sim 코어는 lab 을 import 하지 않는다 (test/core/layers.test.ts).
//
// 축소는 표(data.ts)를 제자리에서 고친다: createMicroWorld 가 켜고 restoreMicroScale 이 되돌린다. 켜진 동안 같은 프로세스의 본 게임 세계도
// 축소된 표로 돈다. 한 번에 한 축소만 쓴다.
//
// 축소 배율 s (기본 1/50): 레벨당 일꾼·원료·산출·소작지 1칸 인원·무역소 유보액 × s. 값(가격·임금·이익률)은 그대로라 1인당 경제는 본 게임과 같다.
// - 공사 포인트는 그대로 둔다: 사무소 일꾼·자재가 s 배라 1레벨 공사비도 s 배다 (buildPointsOf 가 10 단위로 반올림해 포인트를 줄이면 깨진다).
//   건물 종류별 배율 typeScale 은 공사 포인트에도 곱한다 (data.ts MICRO_BUILD_SCALE). 안 곱하면 산출에 비해 공사비가 1/typeScale 배가 된다.
// - 고정 문턱(ABS_LIMITS)은 사람·양이 × s, 돈이 × 인구 비율 (마이크로 인구 ÷ 본 게임 같은 왕국 시작 인구).
// - 저택·금융가 크기 규칙은 레벨 단위의 비율이라 표 축소만으로 맞는다.
import { ABS_LIMITS, BUILDING_BY_ID, BUILDING_TYPES, GOOD_IDS, MICRO_BUILD_SCALE, SUBSISTENCE, TAX_PEOPLE_PER_LEVEL, TICKS_PER_YEAR, TIERS, TRADING_POST, TUNE, WORKFORCE_RATIO, tradeReserveOf } from '../data';
import { newBuilding } from '../economy';
import { SCRIPTED_HARVESTS, SCRIPTED_QUAKES } from '../land';
import { createWorld } from '../index';
import { getPop } from '../pops';
import { updateSubsistence } from '../production';
import { START_CASH, START_FIRM_CASH, addStartPops, finishStart, newMarketGood, setStartOwners, startOwner } from '../world';
import type { Building, GoodId, Kingdom, MethodDef, NeedId, Region, World } from '../types';
import { SKILLS } from '../types';

/** 시작 건물 하나 (지역은 opts.people 순번, 주인은 민간 상회 또는 왕실) */
export interface MicroBuilding { type: string; method?: string; levels: number; region?: number; owner?: 'firm' | 'crown' }

export interface MicroOptions {
  seed?: number;
  aiSalt?: number;
  /** AI 회사 판단을 돌린다 (기본 true) */
  ai?: boolean;
  /** 레벨당 일꾼·원료·산출 배율 (기본 1/50: 농장 1레벨 = 농부 10명) */
  scale?: number;
  /** 지역마다 인구 (식구 포함). 기본 [400] = 일하는 사람 100명 (WORKFORCE_RATIO 0.25). 길이 2면 지역 2개 (이웃) */
  people?: number[];
  /** 계층 비율·교육을 가져올 티어 1~4 (기본 1, data.ts TIERS) */
  tier?: number;
  /** 시작 건물 (기본 MICRO_DEFAULT_BUILDINGS). 일꾼은 그 지역 소작농에서 채워 시작한다 (본 게임 시작 건물과 같다) */
  buildings?: MicroBuilding[];
  /** 소작농 노동 인구를 다 앉힐 칸 × 이 배율이 소작지 칸 (기본 1, 티어 1과 같다) */
  arableSlack?: number;
  /** 지역마다 산림·공장 부지 칸 (기본: 시작 건물 레벨 + 2 / + 5) */
  forest?: number;
  plot?: number;
  /** 행정청 1레벨이 왕국 인구 × TUNE.adminStart 를 감당하게 맞춘다 (기본 true: 본 게임 시작과 같은 징수율) */
  adminFit?: boolean;
  /** 계층 인원을 이 단위의 정수배로 반올림한다 (기본 1명). 축소 대조 실행(배율 1, 인구 × 50)은 50 을 준다 */
  personUnit?: number;
  /** 돈 문턱의 인구 비율에 쓰는 인구 (기본: 지역 인구 합). 시작 인구만 줄이는 비교는 원래 인구를 준다 (본 게임 TUNE.startPopScale 도 돈 문턱을 바꾸지 않는다) */
  moneyPeople?: number;
  /** 고정 문턱(ABS_LIMITS)도 축소한다 (기본 true). false 는 축소가 무엇을 깨는지 보는 비교용 */
  floors?: boolean;
  /**
   * 건물 종류별 추가 축소 배율 (기본 1): 레벨당 일꾼·원료·산출에 scale 다음으로 더 곱한다. 값(이익률)은 그대로다.
   * 1레벨이 작은 세계의 수요보다 훨씬 큰 건물(공방 등)이 시장을 넘쳐 헐리는 것을 막는다
   */
  typeScale?: Record<string, number>;
}

/** 기본 시작 건물 (배율 1/50에서 일자리 약 59: 농장 2 = 농부 20, 섬유 농장 10, 벌목 10, 방직 6, 공방 6, 건축사무소 6, 행정청 하급 귀족 1) */
const MICRO_DEFAULT_BUILDINGS: MicroBuilding[] = [
  { type: 'farm', levels: 2 },
  { type: 'fiber_farm', levels: 1 },
  { type: 'lumber', levels: 1 },
  { type: 'textile', method: 'textile_hand', levels: 1 },
  { type: 'workshop', levels: 1 },
  { type: 'builder', levels: 1, owner: 'crown' },
  { type: 'admin', levels: 1, owner: 'crown' },
];

/** 마이크로 세계의 축소 정보 (세계마다) */
interface MicroInfo {
  scale: number;
  /** 마이크로 인구 ÷ 본 게임 같은 왕국의 시작 인구 (돈 문턱 배율) */
  popRatio: number;
  /** 마이크로 시작 민간 일자리 ÷ 본 게임 같은 왕국의 시작 민간 일자리 (시작 민간 돈 배율) */
  jobRatio: number;
  /** 행정청 징세 인구에 더 곱한 배율 (adminFit) */
  adminK: number;
  regionIds: number[];
  floors: boolean;
}
const INFO = new WeakMap<World, MicroInfo>();
export const microInfo = (w: World): MicroInfo | undefined => INFO.get(w);

// ---------------------------------------------------------------- 표 축소

interface MethodSnap { type: string; m: MethodDef; workers: Record<string, number>; inputs: Record<string, number>; outputs: Record<string, number>; seats?: number; taxCapacity?: number }
interface Snapshot { methods: MethodSnap[]; workersPerCell: number; tradeReserve: number; abs: typeof ABS_LIMITS; needMul: Record<string, number> }
let snapshot: Snapshot | null = null;
let active: { scale: number; popRatio: number; adminK: number; floors: boolean; typeScale: Record<string, number> } | null = null;

function takeSnapshot(): Snapshot {
  return {
    methods: BUILDING_TYPES.flatMap((t) => t.methods.map((m) => ({ t, m }))).map(({ t, m }) => ({
      type: t.id, m, workers: { ...m.workers } as Record<string, number>, inputs: { ...m.inputs } as Record<string, number>, outputs: { ...m.outputs } as Record<string, number>,
      seats: m.seats, taxCapacity: m.taxCapacity,
    })),
    workersPerCell: SUBSISTENCE.workersPerCell, tradeReserve: TUNE.tradeReserve, abs: { ...ABS_LIMITS }, needMul: { ...TUNE.needMul } as Record<string, number>,
  };
}

/** 표를 본 게임 값으로 되돌린다 (축소가 꺼져 있으면 아무것도 안 한다). 충격으로 바꾼 TUNE.needMul 도 되돌린다 */
export function restoreMicroScale(): void {
  SCRIPTED_QUAKES.length = 0;
  SCRIPTED_HARVESTS.length = 0;
  if (!snapshot || !active) return;
  for (const s of snapshot.methods) {
    Object.assign(s.m.workers, s.workers);
    Object.assign(s.m.inputs, s.inputs);
    Object.assign(s.m.outputs, s.outputs);
    if (s.seats !== undefined) s.m.seats = s.seats;
    if (s.taxCapacity !== undefined) s.m.taxCapacity = s.taxCapacity;
  }
  SUBSISTENCE.workersPerCell = snapshot.workersPerCell;
  TUNE.tradeReserve = snapshot.tradeReserve;
  Object.assign(ABS_LIMITS, snapshot.abs);
  for (const k of Object.keys(TUNE.needMul)) delete TUNE.needMul[k as NeedId];
  Object.assign(TUNE.needMul, snapshot.needMul);
  for (const k of Object.keys(MICRO_BUILD_SCALE)) delete MICRO_BUILD_SCALE[k];
  active = null;
}

/** 축소를 켠다 (켜져 있으면 먼저 되돌린 뒤 다시 켠다) */
function applyMicroScale(scale: number, popRatio: number, adminK: number, floors: boolean, typeScale: Record<string, number> = {}): void {
  restoreMicroScale();
  snapshot ??= takeSnapshot();
  const mul = (o: Record<string, number | undefined>, k: number) => { for (const key of Object.keys(o)) if (o[key] !== undefined) o[key] = o[key]! * k; };
  for (const s of snapshot.methods) {
    const k = scale * (typeScale[s.type] ?? 1);
    mul(s.m.workers as Record<string, number>, k);
    mul(s.m.inputs as Record<string, number>, k);
    mul(s.m.outputs as Record<string, number>, k);
    if (s.seats !== undefined) s.m.seats = s.seats * k;
    if (s.taxCapacity !== undefined) s.m.taxCapacity = s.taxCapacity * k * adminK;
  }
  SUBSISTENCE.workersPerCell = snapshot.workersPerCell * scale;
  TUNE.tradeReserve = snapshot.tradeReserve * scale;
  if (floors) {
    for (const k of ['popMin', 'hireRoom', 'hireMin', 'shareMin', 'unsuppliedQty'] as const) ABS_LIMITS[k] = snapshot.abs[k] * scale;
    for (const k of ['baseCredit', 'mintBase', 'reserveBase'] as const) ABS_LIMITS[k] = snapshot.abs[k] * popRatio;
  }
  Object.assign(MICRO_BUILD_SCALE, typeScale);
  active = { scale, popRatio, adminK, floors, typeScale };
}

/** 지금 켜진 축소 (없으면 null) */
export const microScaleActive = () => active;

// ---------------------------------------------------------------- 시작 상태

const peopleOf = (w: World, regionIds: number[]) => w.pops.reduce((a, p) => a + (regionIds.includes(p.regionId) ? p.size : 0), 0);
/** 건물들의 일자리 합 (지금 표 기준) */
const jobsOf = (bs: Building[]) => bs.reduce((a, b) => a + SKILLS.reduce((x, s) => x + (BUILDING_BY_ID[b.typeId].methods.find((m) => m.id === b.methodId)!.workers[s] ?? 0) * b.level, 0), 0);
/** 민간 상회의 생산 건물 일자리 */
const firmJobs = (w: World, k: Kingdom) => jobsOf(w.buildings.filter((b) => b.companyId === k.privateIds[0] && !BUILDING_BY_ID[b.typeId].auto));

/** 인구가 가장 많은 지역과 (count 2면) 그 이웃 중 인구가 가장 많은 지역 */
function pickRegions(base: World, mine: Region[], count: number): Region[] {
  const biggest = (rs: Region[]) => [...rs].sort((a, b) => peopleOf(base, [b.id]) - peopleOf(base, [a.id]) || a.id - b.id)[0];
  const first = biggest(mine);
  if (count < 2) return [first];
  const nb = biggest(mine.filter((r) => first.neighbors.includes(r.id)));
  if (!nb) throw new Error('micro: 이웃 지역이 없다');
  return [first, nb];
}

/** 지역 인구를 티어의 계층 비율로 나눈다 (나머지는 소작농) */
function classSizes(size: number, tier: number, unit: number) {
  const td = TIERS[Math.max(1, Math.min(TIERS.length, tier)) - 1];
  const whole = (x: number) => Math.round(x / unit) * unit;
  const aristocrat = whole(size * td.aristocrat * TUNE.aristStart), gentry = whole(size * td.gentry);
  const skilled = whole(size * td.skilled), expert = whole(size * td.expert);
  return { peasant: size - aristocrat - gentry - skilled - expert, skilled, expert, gentry, aristocrat };
}

function addSpecBuildings(w: World, specs: MicroBuilding[]) {
  const k = w.kingdoms[0];
  for (const b of specs) {
    const def = BUILDING_BY_ID[b.type];
    if (!def) throw new Error(`micro: 건물 ${b.type} 없음`);
    const crown = b.owner === 'crown';
    const nb = newBuilding(w.nextId++, b.type, w.regions[b.region ?? 0].id, crown ? k.governmentId : k.privateIds[0], b.method ?? def.methods[0].id, b.levels, crown);
    if (b.type === TRADING_POST) nb.cash = b.levels * tradeReserveOf(nb.methodId);
    w.buildings.push(nb);
  }
}

/** 시작 민간 돈: 본 게임 왕국 하나의 시작 돈 × 시작 민간 일자리 비율. 금고는 지역 인구 비례, 저택·금융가 반씩 */
function setStartMoney(w: World, jobRatio: number, people: number[], total: number) {
  const firm = w.companies[1];
  firm.cash = firm.weekStartCash = START_FIRM_CASH * jobRatio;
  w.regions.forEach((r, i) => {
    for (const typeId of ['manor', 'finance']) {
      const o = w.buildings.find((x) => x.regionId === r.id && x.typeId === typeId)!;
      o.cash = ((START_CASH - START_FIRM_CASH) * jobRatio * people[i]) / total / 2;
    }
  });
}

/**
 * 마이크로 세계를 만든다. 본 게임 세계(플레이어 없음)에서 왕국 1의 회사·지역 정의를 빌려 오고 시작 인구·건물·땅·돈만 새로 정한다.
 * 그 뒤의 시작 순서는 본 게임과 같다 (world.ts finishStart). 만든 뒤에도 축소가 켜져 있다 (끝나면 restoreMicroScale)
 */
export function createMicroWorld(opts: MicroOptions = {}): World {
  const seed = opts.seed ?? 1, scale = opts.scale ?? 1 / 50, tier = opts.tier ?? 1, floors = opts.floors ?? true;
  const people = opts.people ?? [400];
  if (people.length < 1 || people.length > 2) throw new Error('micro: 지역은 1~2개');
  const specs = opts.buildings ?? [...MICRO_DEFAULT_BUILDINGS, ...(people.length > 1 ? [{ type: TRADING_POST, levels: 1 } as MicroBuilding] : [])];

  // 1) 본 게임 값으로 빌려 올 세계 (축소를 끈 표로)
  restoreMicroScale();
  const base = createWorld(seed, { withPlayer: false, ai: opts.ai ?? true, aiSalt: opts.aiSalt ?? 0, warm: false });
  const k0 = base.kingdoms[0];
  const mine = base.regions.filter((r) => r.kingdomId === k0.id);
  const fullPeople = peopleOf(base, mine.map((r) => r.id));
  const fullJobs = firmJobs(base, k0);
  const chosen = pickRegions(base, mine, people.length);
  const ids = chosen.map((r) => r.id);
  const total = people.reduce((a, b) => a + b, 0);
  const popRatio = (opts.moneyPeople ?? total) / fullPeople;
  const adminK = (opts.adminFit ?? true) ? (total * TUNE.adminStart / TUNE.adminScale) / (TAX_PEOPLE_PER_LEVEL * scale) : 1;

  // 2) 축소를 켠다
  applyMicroScale(scale, popRatio, adminK, floors, opts.typeScale ?? {});

  // 3) 지역·왕국·회사
  const levelsOn = (i: number, land: string) => specs.filter((b) => (b.region ?? 0) === i && BUILDING_BY_ID[b.type]?.land === land).reduce((a, b) => a + b.levels, 0);
  const starts = people.map((size) => classSizes(size, tier, opts.personUnit ?? 1));
  const regions: Region[] = chosen.map((src, i) => {
    const st = starts[i];
    const market = {} as Region['market'];
    for (const g of GOOD_IDS) market[g as GoodId] = newMarketGood(g as GoodId);
    const arable = Math.ceil(((st.peasant + st.skilled + st.expert) * WORKFORCE_RATIO / SUBSISTENCE.workersPerCell) * (opts.arableSlack ?? 1)) + levelsOn(i, 'arable');
    return {
      ...structuredClone(src), neighbors: src.neighbors.filter((n) => ids.includes(n)), kingdomId: k0.id, tier,
      land: { arable, forest: opts.forest ?? levelsOn(i, 'forest') + 2, plot: opts.plot ?? levelsOn(i, 'plot') + 5, ore: 0 }, deposits: { iron: 0, coal: 0 },
      households: {} as Region['households'], market,
    };
  });
  const gov = structuredClone(base.companies.find((c) => c.id === k0.governmentId)!);
  const firm = structuredClone(base.companies.find((c) => c.id === k0.privateIds[0])!);
  const kingdom = { ...structuredClone(k0), privateIds: [firm.id], tariff: {}, investmentPool: 0, revenueWeek: 0 };

  const w: World = {
    ...base, config: { ...base.config }, tick: 0, seed, rngState: seed | 0, nextId: 1000,
    regions, kingdoms: [kingdom], pops: [], fund: 0, metrics: [],
    traders: { cash: 0, capital: 0, shipments: [] }, mint: { minted: 0, issued: 0, retired: 0, interest: 0 },
    companies: [gov, firm], buildings: [], constructions: [], salvage: [], history: [],
    events: [{ tick: 0, companyId: null, text: '마이크로 세계', textEn: 'Micro world', kind: 'info' }], alertState: {},
  };
  delete w.mobility;

  // 4) 시작 건물·돈·pop
  addSpecBuildings(w, specs);
  updateSubsistence(w);
  setStartOwners(w);
  const jobRatio = firmJobs(w, kingdom) / Math.max(1, fullJobs);
  setStartMoney(w, jobRatio, people, total);
  regions.forEach((r, i) => addStartPops(w, r, starts[i]));
  finishStart(w);
  INFO.set(w, { scale, popRatio, jobRatio, adminK, regionIds: ids, floors });
  return w;
}

// ---------------------------------------------------------------- 충격 (관측용 개입. 돈을 만들거나 없애지 않는다)

export type MicroShock =
  /** 건물 levels 레벨을 공사 없이 더한다 (같은 주인·종류·방식 건물이 있으면 증설). land 가 참이면(기본) 그만큼 땅도 더한다 (소작지가 줄지 않게) */
  | { t: number; kind: 'build'; type: string; method?: string; levels: number; region?: number; owner?: 'firm' | 'crown'; land?: boolean }
  /** 필요량 배율 (TUNE.needMul, restoreMicroScale 이 되돌린다) */
  | { t: number; kind: 'need'; mul: Partial<Record<NeedId, number>> }
  /** 소작농 n 명(식구 포함, 저축 0)을 더한다 */
  | { t: number; kind: 'people'; n: number; region?: number }
  /** 건물 하나를 없앤다 (종류·지역의 첫 건물). 일꾼은 다음 날 실업자가 된다 */
  | { t: number; kind: 'remove'; type: string; region?: number }
  /** 소작지 재해: t 일부터 years 년 동안 소작지 칸의 loss 를 못 쓴다 (land.ts SCRIPTED_QUAKES, restoreMicroScale 이 지운다) */
  | { t: number; kind: 'quake'; loss: number; years: number; region?: number }
  /** 흉작: t 일부터 days 일 동안 그 지역 소작지·농지(arable) 산출 × (1 − cut) (land.ts SCRIPTED_HARVESTS 가뭄, restoreMicroScale 이 지운다) */
  | { t: number; kind: 'harvest'; cut: number; days: number; region?: number }
  /** 민간 상회 현금을 0 으로: 그 돈을 레벨 주인(저택·금융가) 금고로 가진 레벨 수대로 옮긴다 (현금 0 함정 재현, DECISIONS 7-40) */
  | { t: number; kind: 'drain' };

/** 상회 현금을 레벨 주인 금고로 (마지막 주인이 나머지를 받는다) */
function drainFirm(w: World) {
  const firm = w.companies.find((c) => c.id === w.kingdoms[0].privateIds[0])!;
  const levels = new Map<number, number>();
  let total = 0;
  for (const b of w.buildings) if (b.companyId === firm.id) for (const [id, n] of Object.entries(b.owners ?? {})) { levels.set(Number(id), (levels.get(Number(id)) ?? 0) + n); total += n; }
  const ids = [...levels.keys()].sort((a, b) => a - b);
  const cash = Math.max(0, firm.cash);
  if (total <= 0 || cash <= 0) return;
  let left = cash;
  ids.forEach((id, i) => {
    const o = w.buildings.find((x) => x.id === id)!;
    const amt = i === ids.length - 1 ? left : (cash * levels.get(id)!) / total;
    left -= amt;
    o.cash = (o.cash ?? 0) + amt;
  });
  firm.cash -= cash;
}

/** 건물을 공사 없이 더한다 */
function addLevels(w: World, r: Region, s: Extract<MicroShock, { kind: 'build' }>) {
  const def = BUILDING_BY_ID[s.type], k = w.kingdoms[0];
  const crown = s.owner === 'crown';
  const companyId = crown ? k.governmentId : k.privateIds[0];
  const methodId = s.method ?? def.methods[0].id;
  if ((s.land ?? true) && def.land) {
    if (def.land === 'ore') r.deposits[def.deposit ?? 'iron'] += s.levels;
    r.land[def.land] += s.levels;
  }
  let b = w.buildings.find((x) => x.regionId === r.id && x.typeId === s.type && x.companyId === companyId && x.methodId === methodId);
  if (!b) {
    b = newBuilding(w.nextId++, s.type, r.id, companyId, methodId, 0, crown);
    b.exp = 1;
    b.builtTick = w.tick;
    w.buildings.push(b);
  }
  b.level += s.levels;
  if (!crown) {
    const o = startOwner(w, r.id, s.type);
    b.owners = { ...(b.owners ?? {}), [o.id]: (b.owners?.[o.id] ?? 0) + s.levels };
  }
  updateSubsistence(w);
}

export function applyMicroShock(w: World, s: MicroShock): void {
  if (s.kind === 'need') { Object.assign(TUNE.needMul, s.mul); return; }
  if (s.kind === 'drain') return drainFirm(w);
  const r = w.regions[s.region ?? 0];
  if (!r) throw new Error('micro: 충격 지역 없음');
  if (s.kind === 'people') {
    const subs = w.buildings.find((b) => b.regionId === r.id && b.typeId === 'subsistence')!;
    getPop(w, r.id, 'peasant', subs.id).size += s.n;
  } else if (s.kind === 'harvest') {
    SCRIPTED_HARVESTS.push({ kind: 'drought', lands: ['arable'], intensity: Math.round(s.cut / 0.05), cut: s.cut, origin: r.id, regionId: r.id, start: s.t, end: s.t + s.days });
  } else if (s.kind === 'quake') {
    SCRIPTED_QUAKES.push({ kind: 'quake', regionId: r.id, loss: s.loss, start: s.t, end: s.t + Math.round(s.years * TICKS_PER_YEAR) });
  } else if (s.kind === 'remove') {
    const i = w.buildings.findIndex((b) => b.regionId === r.id && b.typeId === s.type);
    if (i >= 0) w.buildings.splice(i, 1);
  } else addLevels(w, r, s);
}
