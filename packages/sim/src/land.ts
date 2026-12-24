// 땅·매장량, 농번기 기상, 지진, 탐사
import { BUILDING_BY_ID, HARVEST_KINDS, HARVEST_MAX_SEASONS, HARVEST_SEASON_DAYS, HARVEST_SPREAD, HARVEST_STEP, LAND_NAMES, LAND_NAMES_EN, ATLAS_REGIONS, VEIN_NAMES, VEIN_NAMES_EN, TUNE, TRADING_POST, TICKS_PER_YEAR } from './data';
import { regionNameEn } from './i18n';
import { DEPOSITS } from './types';
import type { DepositId, HarvestCondition, LandType, Quake, QuakeKind, Region, World } from './types';
import { regionById, logEvent } from './economy';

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
function hash01(a: number, b: number, c: number, d: number): number {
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
