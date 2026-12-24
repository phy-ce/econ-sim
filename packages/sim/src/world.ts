import { BUILDING_BY_ID, GOOD_IDS, GOODS, PLOT_JITTER, ATLAS_REGIONS, EXPANDED_REGIONS, EXPANDED_TIER_COUNTS, REGIONS, SKILL_DEFS, SUBSISTENCE, TICKS_PER_WEEK, TIER_COUNTS, TIER_JITTER, TIERS, TRADING_POST, TUNE, WORKFORCE_RATIO, getMethod, lockedGoodsFor, tradeReserveOf } from './data';
import { collectionRatio, emptyJobs, isGovernment, newBuilding, slots, wageCostOf } from './economy';
import { paysDividend } from './ownership';
import { knownVeins } from './land';
import { addFund, aggregateHouseholds, findPop, getPop, movePeople, workforce } from './pops';
import { updateOwnership, updateSubsistence } from './production';
import { initMarketWages, syncEmployment } from './labor';
import { affordableWealth } from './needs';
import { affordableTenantWealth } from './harvest';
import { applyStateWages, taxCapacity, updateWageIndex } from './finance';
import { initManorShares } from './owners';
import { writePool } from './round';
import { round2 } from './rng';
import type { Building, Company, GoodId, Kingdom, MarketGood, PopClass, Region, RegionDef, Skill, World } from './types';
import { SKILLS, emptyLedger, isLowerJob } from './types';

/** 민간 상회의 시작 자금 (농장 약 다섯 레벨 공사비). 왕실 국고는 startTreasury 가 정한다 */
export const START_CASH = 30_000_000;
/** 그중 민간 상회가 운영 자금으로 갖는 돈. 나머지는 왕국 저택·금융가 금고로 (지역 인구 비례, 저택과 금융가 반씩) */
export const START_FIRM_CASH = 5_000_000;
/** 왕국마다 시작 무역소 레벨 (수도, 민간 상회 것). 금고는 가득 찬 채로 시작한다 (2026-10-23 사용자 설계) */
export const START_TRADE_LEVELS = 1;
/** 시작 정책 단계: 세금 수준, 국영 임금 수준, 복지 수준 모두 보통(3) */
const DEFAULT_BUDGET = { tax: 3, wages: 3, welfare: 3 };
/** 플레이어 회사 id (화면이 이 값을 쓴다) */
export const PLAYER_ID = 100;

const KINGDOMS = [
  { id: 1, name: '에스테라', nameEn: 'Estera', color: '#e11d48', gov: { id: PLAYER_ID, name: '에스테라 왕실' }, firm: { id: 3, name: '에스테라 민간', color: '#f59e0b' } },
  { id: 2, name: '벨로니아', nameEn: 'Belonia', color: '#3b82f6', gov: { id: 1, name: '벨로니아 왕실' }, firm: { id: 4, name: '벨로니아 민간', color: '#60a5fa' } },
  { id: 3, name: '카르텐', nameEn: 'Karten', color: '#10b981', gov: { id: 2, name: '카르텐 왕실' }, firm: { id: 5, name: '카르텐 민간', color: '#34d399' } },
];

/** 1인당 시작 저축 (부양가족 포함 1인 기준) */
export const START_SAVINGS: Record<PopClass, number> = { peasant: 5, unskilled: 20, farmer: 20, skilled: 100, expert: 300, gentry: 200, capitalist: 500, aristocrat: 500 };
/** 처음부터 아는 기술: 손베틀·손가구·목공구 등 수공업 방식 */
export const START_TECHS = ['spinning', 'guilds'];
/** 왕실이 갖고 시작하는 건축사무소 레벨 (목조 건설. 비교 안 함, DESIGN 11) */
export const START_OFFICE_LEVELS = 20;
/** 왕실마다 시작 학교 레벨 (수도, 귀족 가정교사, 2026-10-22 사용자) */
export const START_SCHOOL_LEVELS = 1;

export interface CreateWorldOptions {
  atlasBorders?: number[][];
  expanded?: boolean;
  withPlayer?: boolean;
  playerName?: string;
  /** 플레이어 왕실의 시작 국고 (없으면 다른 왕실과 같은 규칙, startTreasury) */
  playerCash?: number;
  ai?: boolean;
  /** false 면 시작 전 시장 돌리기(tick.ts warmUp)를 건너뛴다 (마이크로 세계) */
  warm?: boolean;
  /** AI 난수의 소금 (config.aiSalt, rng/aiRand.ts) */
  aiSalt?: number;
}

/** 이 옵션의 세계가 쓰는 지역 정의 */
const definitionsOf = (atlas: unknown, expanded: unknown) => (atlas ? ATLAS_REGIONS : expanded ? EXPANDED_REGIONS : REGIONS);

/** 시드 RNG (월드가 생기기 전에 쓰는 것) */
function seeded(seed: number) {
  let s = seed | 0;
  return () => {
    let t = (s = (s + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 지역을 왕국 수만큼 무작위로 나눈다. 조건: 각 왕국은 2지역 이상이고 자기 지역끼리 이웃으로 이어진다.
 * 무작위 씨앗 지역에서 번갈아 이웃으로 넓혀 가고, 조건을 못 맞추면 다시 뽑는다.
 */
export function splitKingdoms(seed: number, count = KINGDOMS.length, expanded = false, atlasBorders?: number[][]): Record<number, number> {
  const rnd = seeded(seed * 7919 + 17);
  const definitions = definitionsOf(atlasBorders, expanded);
  const ids = definitions.map((r) => r.id);
  const nb = new Map(definitions.map((r) => [r.id, atlasBorders?.[r.id-1] ?? r.neighbors]));
  for (let attempt = 0; attempt < 200; attempt++) {
    const owner: Record<number, number> = {};
    const pool = [...ids];
    for (let k = 1; k <= count; k++) owner[pool.splice(Math.floor(rnd() * pool.length), 1)[0]] = k;
    let progress = true;
    while (Object.keys(owner).length < ids.length && progress) {
      progress = false;
      for (let k = 1; k <= count; k++) {
        const frontier = ids.filter((id) => owner[id] === undefined && Object.entries(owner).some(([r, o]) => o === k && nb.get(Number(r))!.includes(id)));
        if (!frontier.length) continue;
        owner[frontier[Math.floor(rnd() * frontier.length)]] = k;
        progress = true;
      }
    }
    if (Object.keys(owner).length < ids.length) continue;
    const sizes = Array.from({ length: count }, (_, i) => ids.filter((id) => owner[id] === i + 1).length);
    if (sizes.every((n) => n >= 2)) return owner;
  }
  throw new Error('kingdom split failed');
}

function newCompany(id: number, name: string, color: string, kingdomId: number, state: boolean, isPlayer: boolean, cash: number): Company {
  // 보이는 값이라 소수 둘째 자리로 (기본 임금 3.5 × 0.8 = 2.8000…03)
  const wages = Object.fromEntries(SKILLS.map((s) => [s, round2(SKILL_DEFS[s].baseWage * (isPlayer ? 1 : 0.8))])) as Record<Skill, number>;
  return {
    id, name, color, isPlayer, kingdomId, state, cash, wages,
    // 플레이어는 시장 임금 + 0% 로 시작한다 (왕실 생산 건물에 쓴다. 정부 건물은 국영 임금 단계가 정한다)
    wageOffset: isPlayer ? emptyJobs() : null,
    weekProfit: 0, lastWeekProfit: 0, weekStartCash: cash, debt: 0, revenueEma: 0, ledger: emptyLedger(), lastLedger: emptyLedger(),
    distressWeeks: 0, buildPoints: 0, buildCost: 0,
    research: { points: 0, current: null, progress: {}, known: [...START_TECHS] },
  };
}

/** 한 지역의 새 상품 시장 (기본가, 거래 없음). 옛 저장에 없는 상품도 이것으로 채운다 (compat.ts) */
export function newMarketGood(g: GoodId): MarketGood {
  return {
    price: GOODS[g].basePrice, inventory: 0, demand: 0, supply: 0, demandEma: 0, supplyEma: 0,
    sold: 0, volumeEma: 0, shippedIn: 0, shippedOut: 0, demandBy: {}, supplyBy: {}, demandByEma: {}, supplyByEma: {},
  };
}

function newMarket(): Record<GoodId, MarketGood> {
  const market = {} as Record<GoodId, MarketGood>;
  for (const g of GOOD_IDS) market[g] = newMarketGood(g);
  return market;
}

/** 시드로 정한 지역 시작값. people0 = TUNE.startPopScale 을 곱하기 전 인구 (수도·시작 생산 건물·돈을 이것으로 센다) */
interface RegionStart { tier: number; population: Record<PopClass, number>; arable: number; plot: number; farms: number; people0: number }
type Starts = Map<number, RegionStart>;

/** 지역 티어를 시드로 배정한다 (counts = 티어별 지역 수, 각 왕국에 티어 2 이상 하나 이상) */
function assignTiers(rnd: () => number, ids: number[], counts: number[], owner: Record<number, number>): Record<number, number> {
  let tierOf: Record<number, number> = {};
  for (let attempt = 0; attempt < 200; attempt++) {
    const order = [...ids];
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    tierOf = {};
    let i = 0;
    counts.forEach((n, t) => { for (let j = 0; j < n; j++) tierOf[order[i++]] = t; });
    if (KINGDOMS.every((k) => ids.some((id) => owner[id] === k.id && tierOf[id] <= 1))) break;
  }
  return tierOf;
}

/**
 * 지역 시작값: 티어 수치에 ±TIER_JITTER, 공장 부지(RegionDef.plot)에 ±PLOT_JITTER (10칸 단위).
 * 경작지 = 소작농 노동 인구 ÷ 소작지 1칸 인원 × arableSlack + 시작 농장 칸
 */
function regionStarts(seed: number, owner: Record<number, number>): Starts {
  const rnd = seeded(seed * 104729 + 3);
  const count = Object.keys(owner).length, atlas = count === ATLAS_REGIONS.length, expanded = count === EXPANDED_REGIONS.length;
  const definitions = definitionsOf(atlas, expanded);
  const tierOf = assignTiers(rnd, definitions.map((r) => r.id), atlas ? [1, 4, 6, 3] : expanded ? EXPANDED_TIER_COUNTS : TIER_COUNTS, owner);
  const jit = (size = TIER_JITTER) => 1 + (rnd() * 2 - 1) * size;
  const out: Starts = new Map();
  for (const def of definitions) {
    const id = def.id, t = TIERS[tierOf[id]];
    const total = Math.round((t.pop[0] + rnd() * (t.pop[1] - t.pop[0])) / 1000) * 1000;
    const people = TUNE.startPopScale === 1 ? total : Math.round(total * TUNE.startPopScale);
    const ja = jit(), js = jit(), je = jit();
    const aristocrat = Math.round(people * t.aristocrat * TUNE.aristStart * ja), skilled = Math.round(people * t.skilled * js), expert = Math.round(people * t.expert * je);
    const gentry = Math.round(people * t.gentry);
    const peasant = people - aristocrat - gentry - skilled - expert;
    const farms = Math.round((total / 100_000) * t.farms * jit());
    // 소작지를 채울 사람 (소작농 + 자격만 가진 기술자·전문가): startPopLand 1 이면 원래 인구로 센다
    const lower = TUNE.startPopLand && people !== total ? total - Math.round(total * t.aristocrat * TUNE.aristStart * ja) - Math.round(total * t.gentry) : peasant + skilled + expert;
    const arable = Math.ceil((lower * WORKFORCE_RATIO / SUBSISTENCE.workersPerCell) * t.arableSlack * jit()) + farms;
    rnd(); // 옛 시작 교육 값의 자리: 지역 인구가 전과 같은 난수로 나오게 한 번 넘긴다
    out.set(id, {
      tier: tierOf[id] + 1,
      population: { peasant, unskilled: 0, farmer: 0, skilled, expert, gentry, capitalist: 0, aristocrat },
      arable, plot: Math.round((def.plot * jit(PLOT_JITTER)) / 10) * 10, farms, people0: total,
    });
  }
  return out;
}

function newRegion(def: RegionDef, st: RegionStart, kingdomId: number, neighbors: number[]): Region {
  const deposits = knownVeins(def.veins);
  return {
    id: def.id, name: def.name, description: def.description, spaceport: def.spaceport, neighbors: [...neighbors],
    kingdomId, lockedGoods: lockedGoodsFor(START_TECHS), tier: st.tier,
    land: { arable: st.arable, forest: def.forest, plot: st.plot, ore: deposits.iron + deposits.coal }, deposits,
    households: {} as Region['households'], market: newMarket(),
  };
}

function newKingdom(k: (typeof KINGDOMS)[number]): Kingdom {
  return {
    id: k.id, name: k.name, nameEn: k.nameEn, color: k.color, governmentId: k.gov.id, privateIds: [k.firm.id], tariff: {}, investmentPool: 0,
    taxLaw: TUNE.taxLaw, investLaw: 'nobles', welfareLaw: 'none', budget: { ...DEFAULT_BUDGET }, revenueWeek: 0,
  };
}

/** 왕국의 수도 = 인구가 가장 많은 지역. 시작 건물은 일꾼이 찬 채 시작하므로 사람이 있는 곳에 둔다 */
function capitalOf(w: World, starts: Starts, kingdomId: number): Region {
  return w.regions.filter((r) => r.kingdomId === kingdomId).sort((a, b) => starts.get(b.id)!.people0 - starts.get(a.id)!.people0 || a.id - b.id)[0];
}

function addBuilding(w: World, typeId: string, r: Region, companyId: number, methodId: string, level: number, stateOwned = false): Building {
  const b = newBuilding(w.nextId++, typeId, r.id, companyId, methodId, level, stateOwned);
  w.buildings.push(b);
  return b;
}

/** 수도의 시작 건물: 왕실 건축사무소·행정청(왕국 인구를 다 감당하는 레벨)·학교, 민간 상회의 무역소 */
function addCapitalBuildings(w: World, starts: Starts) {
  for (const k of KINGDOMS) {
    const capital = capitalOf(w, starts, k.id);
    w.kingdoms.find((x) => x.id === k.id)!.capitalId = capital.id;
    addBuilding(w, 'builder', capital, k.gov.id, 'build_manual', START_OFFICE_LEVELS, true);
    const people = w.regions.filter((r) => r.kingdomId === k.id).reduce((a, r) => a + Object.values(starts.get(r.id)!.population).reduce((x, y) => x + y, 0), 0);
    const admin = getMethod('admin', 'admin_hereditary');
    addBuilding(w, 'admin', capital, k.gov.id, admin.id, Math.max(1, Math.ceil((people * TUNE.adminStart) / (admin.taxCapacity! * TUNE.adminScale))), true);
    addBuilding(w, 'school', capital, k.gov.id, 'school_tutor', START_SCHOOL_LEVELS, true);
    const post = addBuilding(w, TRADING_POST, capital, k.firm.id, BUILDING_BY_ID[TRADING_POST].methods[0].id, START_TRADE_LEVELS);
    post.cash = START_TRADE_LEVELS * tradeReserveOf(post.methodId);
  }
}

/** 시작 민간 생산 건물: 지역마다 곡물 농장(티어)·벌목장·섬유 농장(인구 10만 명당), 수도마다 목공구 공방 (첫날 공구는 이것뿐이다) */
function addFirmBuildings(w: World, starts: Starts) {
  const firmOf = (kingdomId: number) => KINGDOMS.find((k) => k.id === kingdomId)!.firm.id;
  for (const r of w.regions) {
    const st = starts.get(r.id)!, firm = firmOf(r.kingdomId);
    const farms = Math.min(st.farms, r.land.arable);
    if (farms > 0) addBuilding(w, 'farm', r, firm, 'farm_basic', farms);
    const people = st.people0 / 100_000;
    const lumber = Math.min(r.land.forest, Math.round(people * TUNE.startLumber));
    if (lumber > 0) addBuilding(w, 'lumber', r, firm, 'lumber_manual', lumber);
    const fiber = Math.round(people * TUNE.startFiber);
    if (fiber > 0) { r.land.arable += fiber; addBuilding(w, 'fiber_farm', r, firm, 'fiber_basic', fiber); }
  }
  if (TUNE.startWorkshop > 0) for (const k of KINGDOMS) addBuilding(w, 'workshop', capitalOf(w, starts, k.id), k.firm.id, 'tools_wood', TUNE.startWorkshop);
}

const buildingIn = (w: World, regionId: number, typeId: string) => w.buildings.find((b) => b.regionId === regionId && b.typeId === typeId);
/** 시작 민간 건물의 레벨을 갖는 그 지역 소유 건물: 땅 건물은 저택, 그 밖은 금융가 */
export function startOwner(w: World, regionId: number, typeId: string): Building {
  const land = BUILDING_BY_ID[typeId].land;
  return buildingIn(w, regionId, land === 'arable' || land === 'forest' || land === 'ore' ? 'manor' : 'finance')!;
}
export function setStartOwners(w: World) {
  for (const b of w.buildings) if (!b.stateOwned && !BUILDING_BY_ID[b.typeId].auto) b.owners = { [startOwner(w, b.regionId, b.typeId).id]: b.level };
}

/** 시작 금고: 민간 시작 돈 중 상회 운영 자금을 뺀 나머지 (왕국마다 지역 인구 비례, 저택·금융가 반씩) */
function fillTreasuries(w: World, starts: Starts) {
  for (const k of w.kingdoms) {
    const mine = w.regions.filter((r) => r.kingdomId === k.id);
    const people = (r: Region) => starts.get(r.id)!.people0;
    const total = mine.reduce((a, r) => a + people(r), 0);
    for (const r of mine) for (const typeId of ['manor', 'finance']) {
      const o = buildingIn(w, r.id, typeId)!;
      o.cash = total > 0 ? ((START_CASH - START_FIRM_CASH) * people(r)) / total / 2 : 0;
    }
  }
}

/** 지역의 시작 pop: 귀족 말고는 전부 소작농. 숙련 인력은 소작지에 있으면서 자격만 갖고 있다. 귀족은 아직 자리가 없다 */
export function addStartPops(w: World, r: Region, st: Record<'peasant' | 'skilled' | 'expert' | 'gentry' | 'aristocrat', number>) {
  const subs = buildingIn(w, r.id, 'subsistence')!;
  const peasants = st.peasant + st.skilled + st.expert;
  const room = (subs.level * SUBSISTENCE.workersPerCell) / WORKFORCE_RATIO;
  const savings = st.peasant * START_SAVINGS.peasant + st.skilled * START_SAVINGS.skilled + st.expert * START_SAVINGS.expert;
  const placed = Math.min(peasants, room);
  for (const [work, size] of [[subs.id, placed], [0, peasants - placed]]) {
    if (size <= 0) continue;
    const p = getPop(w, r.id, 'peasant', work);
    const share = size / peasants;
    p.size = size; p.savings = savings * share;
    p.quals = { skilled: (st.skilled + st.expert) * WORKFORCE_RATIO * share, expert: st.expert * WORKFORCE_RATIO * share };
  }
  for (const cls of ['gentry', 'aristocrat'] as const) {
    const size = st[cls];
    if (size <= 0) continue;
    const p = getPop(w, r.id, cls, 0);
    p.size = size; p.savings = size * START_SAVINGS[cls];
  }
}

/** 상급 귀족은 저택에서 일하며 시작한다 (저택 자리는 시작 귀족이 다 앉을 만큼에서 시작한다) */
function seatNobles(w: World) {
  for (const b of w.buildings) if (b.typeId === 'manor') delete b.nobleSeats;
  updateOwnership(w);
  for (const o of w.buildings.filter((x) => BUILDING_BY_ID[x.typeId].ownership)) {
    const free = getPop(w, o.regionId, BUILDING_BY_ID[o.typeId].ownership!, 0);
    if (free.size > 0) movePeople(w, free, getPop(w, o.regionId, free.prof, o.id), Math.min(workforce(free), slots(o, free.prof as Skill)));
  }
}

/** 시작 건물은 일꾼이 찬 채로 시작한다: 그 직종 실업자 먼저, 모자라면 그 지역 소작농에서 (위 직종은 자격자만) */
function staffStartBuildings(w: World) {
  for (const b of w.buildings.filter((x) => !BUILDING_BY_ID[x.typeId].auto)) {
    const subs = buildingIn(w, b.regionId, 'subsistence');
    const src = subs && findPop(w, b.regionId, 'peasant', subs.id);
    if (!src) continue;
    for (const s of SKILLS) {
      const n = slots(b, s);
      if (n <= 0 || paysDividend(b.stateOwned, s)) continue;
      const own = findPop(w, b.regionId, s, 0);
      const fromOwn = own ? Math.min(n, workforce(own)) : 0;
      if (own && fromOwn > 0) movePeople(w, own, getPop(w, b.regionId, s, b.id), fromOwn);
      if (n - fromOwn > 0) movePeople(w, src, getPop(w, b.regionId, s, b.id), n - fromOwn, isLowerJob(s) ? undefined : s);
    }
    b.exp = 1;
  }
}

/** 남은 하급 귀족은 저택에 앉는다 (저택 지분 TUNE.manorShares 이면 자리가 0 이라 실업으로 시작한다) */
function seatGentry(w: World) {
  for (const o of w.buildings.filter((x) => x.typeId === 'manor')) {
    const free = findPop(w, o.regionId, 'gentry', 0);
    const room = slots(o, 'gentry');
    if (free && free.size > 0 && room > 0) movePeople(w, free, getPop(w, o.regionId, 'gentry', o.id), Math.min(room, workforce(free)));
  }
}

/** 시작 부: 하루 소득으로 감당할 수 있는 단계 (updateWealth 와 같은 소득). 처음에는 소작농만 소득이 있다 */
function setStartWealth(w: World) {
  for (const r of w.regions) {
    const subs = buildingIn(w, r.id, 'subsistence');
    const tenants = subs ? findPop(w, r.id, 'peasant', subs.id) : undefined;
    for (const p of w.pops.filter((x) => x.regionId === r.id)) {
      p.wealth = (p === tenants ? affordableTenantWealth(w, r, p.size, workforce(p)) : affordableWealth(r, p.size, p.incomeEma));
    }
  }
}

/** 금융가 시작 지분: 시작 금고를 지분 값 1로 나눠 그 지역 귀족(상급·하급)에게 인원대로 준다 */
function giveFinanceShares(w: World) {
  for (const f of w.buildings.filter((x) => x.typeId === 'finance')) {
    const nobles = w.pops.filter((p) => p.regionId === f.regionId && (p.prof === 'aristocrat' || p.prof === 'gentry') && p.size > 0);
    const n = nobles.reduce((a, p) => a + p.size, 0);
    f.nav = 1;
    if (n > 0) for (const p of nobles) addFund(p, f.id, ((f.cash ?? 0) * p.size) / n);
  }
}

/** 시작 순서의 뒤쪽 (마이크로 세계도 쓴다): 땅·건물·주인·금고·pop 이 있는 세계에 자리, 징수율, 부, 임금, 국고, 지분을 채운다 */
export function finishStart(w: World, playerCash?: number): World {
  seatNobles(w);
  staffStartBuildings(w);
  seatGentry(w);
  syncEmployment(w);
  // 매일 징수(finance.ts collectIncomeTax)와 같은 규칙
  for (const k of w.kingdoms) {
    let people = 0;
    for (const p of w.pops) if (w.regions.find((r) => r.id === p.regionId)?.kingdomId === k.id) people += p.size;
    k.taxRatio = collectionRatio(taxCapacity(w, k.id), people);
  }
  setStartWealth(w);
  initMarketWages(w);
  // 임금 지수 → 국영 임금 → 그 임금으로 센 국고
  for (const k of w.kingdoms) {
    updateWageIndex(w, k);
    applyStateWages(w, k);
    const gov = w.companies.find((c) => c.id === k.governmentId)!;
    gov.cash = gov.weekStartCash = gov.isPlayer && playerCash != null ? playerCash : startTreasury(w, gov);
  }
  giveFinanceShares(w);
  initManorShares(w);
  aggregateHouseholds(w);
  writePool(w);
  return w;
}

export function createWorld(seed = 1, opts: CreateWorldOptions = {}): World {
  const { withPlayer = true, playerName, playerCash, ai = true, aiSalt = 0 } = opts;
  const owner = splitKingdoms(seed, KINGDOMS.length, opts.expanded, opts.atlasBorders);
  const starts = regionStarts(seed, owner);
  const w: World = {
    version: 19, config: { ai, aiSalt }, tick: 0, seed, rngState: seed | 0, nextId: 1000,
    regions: definitionsOf(opts.atlasBorders, opts.expanded).map((def) => newRegion(def, starts.get(def.id)!, owner[def.id], opts.atlasBorders?.[def.id - 1] ?? def.neighbors)),
    kingdoms: KINGDOMS.map(newKingdom), pops: [], fund: 0, metrics: [],
    traders: { cash: 0, capital: 0, shipments: [] },
    mint: { minted: 0, issued: 0, retired: 0, interest: 0 },
    companies: KINGDOMS.flatMap((k) => {
      const player = withPlayer && k.gov.id === PLAYER_ID;
      return [
        newCompany(k.gov.id, player && playerName ? playerName : k.gov.name, k.color, k.id, true, player, 0),
        newCompany(k.firm.id, k.firm.name, k.firm.color, k.id, false, false, START_FIRM_CASH),
      ];
    }),
    buildings: [], constructions: [], salvage: [],
    history: [], events: [{ tick: 0, companyId: null, text: '대륙의 시장이 열렸습니다.', textEn: 'The markets of the continent are open.', kind: 'info' }], alertState: {},
  };
  addCapitalBuildings(w, starts);
  addFirmBuildings(w, starts);
  updateSubsistence(w);
  setStartOwners(w);
  fillTreasuries(w, starts);
  for (const r of w.regions) addStartPops(w, r, starts.get(r.id)!.population);
  return finishStart(w, playerCash);
}

/**
 * 왕실 시작 국고 = 시작 정부 건물을 다 돌리는 주간 운영비(시작 국영 임금, 기본가 원료) × TUNE.startTreasuryWeeks
 */
export function startTreasury(w: World, gov: Company): number {
  let daily = 0;
  for (const b of w.buildings) {
    if (b.companyId !== gov.id || !isGovernment(b.typeId)) continue;
    const m = getMethod(b.typeId, b.methodId);
    let inputs = 0;
    for (const g of GOOD_IDS) inputs += (m.inputs[g] ?? 0) * GOODS[g].basePrice;
    daily += (wageCostOf(m, gov.stateWages ?? gov.wages, true) + inputs) * b.level;
  }
  return daily * TICKS_PER_WEEK * TUNE.startTreasuryWeeks;
}
