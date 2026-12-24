import {recordPopIncome} from './popIncome';
import { ABS_LIMITS, TICKS_PER_WEEK, TICKS_PER_YEAR, TUNE, WORKFORCE_RATIO, getMethod } from './data';
import { popSol } from './economy';
import { yearlyGrowth } from './household';
import { strKey } from './rng/aiRand';
import { hash01 } from './rng/hash01';
import { ipow, ipowBin } from './rng/ipow';
import { POP_CLASSES, wealthOf } from './types';
import type { GoodBag, Household, PopIncomeSource, Pop, PopClass, World } from './types';

// pop: 같은 지역, 같은 직종, 같은 일터의 사람 묶음. 사람이 움직일 때는 저축·자격·부를 함께 들고 간다.

export const workforce = (p: Pop) => p.size * WORKFORCE_RATIO;

const PROF_INDEX = Object.fromEntries(POP_CLASSES.map((s, i) => [s, i])) as Record<PopClass, number>;
/** (지역, 직종) 의 숫자 키 */
const key = (regionId: number, prof: PopClass) => regionId * POP_CLASSES.length + PROF_INDEX[prof];
/** 일터 → (지역, 직종) → pop 색인. 직렬화하지 않고 필요할 때 다시 만든다 */
type PopIndex = Map<number, Map<number, Pop>>;
interface Indexed { map: PopIndex; n: number }
const indexes = new WeakMap<World, Indexed>();
/** 마지막으로 쓴 세계와 그 색인 (매번 WeakMap 을 찾지 않게). 늘 indexes.get(lastWorld) 와 같다 */
let lastWorld: World | null = null, lastIndexed: Indexed | undefined;

function indexed(w: World): Indexed | undefined {
  if (w !== lastWorld) { lastWorld = w; lastIndexed = indexes.get(w); }
  return lastIndexed;
}

function put(map: PopIndex, p: Pop) {
  let byWork = map.get(p.work);
  if (!byWork) map.set(p.work, (byWork = new Map()));
  byWork.set(key(p.regionId, p.prof), p);
}

function index(w: World): PopIndex {
  let ix = indexed(w);
  if (!ix || ix.n !== w.pops.length) {
    const map: PopIndex = new Map();
    for (const p of w.pops) put(map, p);
    ix = { map, n: w.pops.length };
    indexes.set(w, ix);
    lastIndexed = ix;
  }
  return ix.map;
}

export function findPop(w: World, regionId: number, prof: PopClass, work: number): Pop | undefined {
  return index(w).get(work)?.get(key(regionId, prof));
}

/** 그 자리의 pop. 없으면 빈 pop 을 만든다 */
export function getPop(w: World, regionId: number, prof: PopClass, work: number): Pop {
  const found = findPop(w, regionId, prof, work);
  if (found) return found;
  const p: Pop = {
    id: w.nextId++, regionId, prof, work, size: 0, savings: 0, wealth: 5, quals: {}, sol: 0, growth: 0,
    incomeEma: 0, lastIncome: 0, lastSpend: 0, fulfillment: 1, food: 1, living: 0, unscored: { days: 0, food: 0, living: 0 }, inKind: {},
  };
  w.pops.push(p);
  const ix = indexed(w);
  if (ix) { put(ix.map, p); ix.n = w.pops.length; }
  return p;
}

/** 지역 → pop 목록 (w.pops 순서). w.pops 는 끝에 붙거나 통째로 바뀌므로, 같은 배열이면 새로 붙은 것만 더한다 */
const byRegion = new WeakMap<World, { list: Pop[]; seen: number; of: Map<number, Pop[]> }>();
const NO_POPS: readonly Pop[] = [];

/** 그 지역의 pop (w.pops 순서, 읽기 전용). 돌려준 목록은 getPop 이 새 pop 을 만든 뒤 다시 부르면 길어질 수 있다 */
export function popsIn(w: World, regionId: number): readonly Pop[] {
  const pops = w.pops;
  let c = byRegion.get(w);
  if (!c || c.list !== pops || c.seen > pops.length) byRegion.set(w, (c = { list: pops, seen: 0, of: new Map() }));
  for (; c.seen < pops.length; c.seen++) {
    const p = pops[c.seen], l = c.of.get(p.regionId);
    if (l) l.push(p); else c.of.set(p.regionId, [p]);
  }
  return c.of.get(regionId) ?? NO_POPS;
}

/** 금융가 b 의 지분 수 (없으면 0) */
export function fundOf(p: Pop, b: number): number {
  const f = p.fund;
  if (!f) return 0;
  const ids = f.id;
  for (let i = 0; i < ids.length && ids[i] <= b; i++) if (ids[i] === b) return f.u[i];
  return 0;
}

/** 금융가 b 의 지분을 units 만큼 더한다 (없으면 id 순서 자리에 새로 넣는다) */
export function addFund(p: Pop, b: number, units: number): void {
  const f = (p.fund ??= { id: [], u: [] });
  const ids = f.id;
  let i = 0;
  for (; i < ids.length && ids[i] < b; i++);
  if (ids[i] === b) f.u[i] = f.u[i] + units;
  else if (i === ids.length) { ids.push(b); f.u.push(0 + units); }
  else { ids.splice(i, 0, b); f.u.splice(i, 0, 0 + units); }
}

/** 아직 증감에 쓰지 않은 날 (없으면 빈 기록을 만든다) */
const unscoredOf = (p: Pop) => (p.unscored ??= { days: 0, food: 0, living: 0 });

/** 계층 이동 기록의 키 `출발>도착` (미리 만들어 둔다) */
const MOBILITY_KEY = Object.fromEntries(
  POP_CLASSES.map((a) => [a, Object.fromEntries(POP_CLASSES.map((b) => [b, `${a}>${b}`]))]),
) as Record<PopClass, Record<PopClass, string>>;

/** 계층 이동 누적 기록 (분석·화면용) */
function track(w: World, from: PopClass, to: PopClass, people: number) {
  if (from === to || !(people > 0)) return;
  const m = (w.mobility ??= {});
  const k = MOBILITY_KEY[from][to];
  m[k] = (m[k] ?? 0) + people;
}

/**
 * 노동 인구 workers 명(과 그 부양가족)을 from 에서 to 로 옮긴다. 저축·소득·자격은 사람 수에 비례해 들고 가고,
 * 부·충족률은 도착 pop 에서 인구 가중 평균이 된다.
 * qualified 를 주면 옮겨 가는 사람은 그 직종 자격자 중에서 뽑힌 것이다 (그 자격은 쓰여서 줄어든다).
 * 직종이 바뀌면 원래 직종의 자격은 들고 간다 (빅토리아3).
 */
export function movePeople(w: World, from: Pop, to: Pop, workers: number, qualified?: PopClass): number {
  if (from === to || !(workers > 0) || from.size <= 0) return 0;
  const frac = Math.min(1, workers / WORKFORCE_RATIO / from.size);
  const people = from.size * frac;
  const moved = people * WORKFORCE_RATIO;
  const fromProf = from.prof, toProf = to.prof;
  const total = to.size + people;
  const cap = total * WORKFORCE_RATIO;
  // 자격: 출발 pop 에서 덜어 도착 pop 에 더한다 (도착 pop 에 새 키는 출발 pop 의 키 순서대로, 원래 직종 키는 맨 뒤에 생긴다).
  // 직종이 바뀌면 원래 직종 자격을 들고 가고, 도착 직종의 자격은 들고 가지 않는다
  const fq = from.quals, tq = to.quals;
  const change = toProf !== fromProf;
  let ownCarried = false;
  // 고등 졸업자는 모두 기초 졸업자다: 전문가로 뽑히면 기초도 함께 가고, 기술자로 뽑히면 그 가운데 고등 졸업자 몫만큼 간다
  const basic = fq.skilled ?? 0;
  for (const k in fq) {
    const q = k as PopClass;
    const have = fq[q] ?? 0;
    const amt = q === qualified || (qualified === 'expert' && q === 'skilled') ? Math.min(have, moved)
      : qualified === 'skilled' && q === 'expert' ? have * (basic > 0 ? Math.min(1, moved / basic) : frac) : have * frac;
    fq[q] = have - amt;
    if (!change) tq[q] = Math.min(cap, (tq[q] ?? 0) + amt);
    else if (q === fromProf) { ownCarried = true; tq[q] = Math.min(cap, (tq[q] ?? 0) + (amt + moved)); }
    else if (q !== toProf) tq[q] = Math.min(cap, (tq[q] ?? 0) + amt);
  }
  if (change && !ownCarried) tq[fromProf] = Math.min(cap, (tq[fromProf] ?? 0) + moved);
  // 부·충족률은 인구 가중 평균
  const before = to.size;
  if (total > 0) {
    to.wealth = (to.wealth * before + from.wealth * people) / total;
    to.food = (to.food * before + from.food * people) / total;
    to.living = ((to.living ?? 0) * before + (from.living ?? 0) * people) / total;
    to.fulfillment = (to.fulfillment * before + from.fulfillment * people) / total;
  } else {
    to.wealth = from.wealth;
    to.food = from.food;
    to.living = from.living ?? 0;
    to.fulfillment = from.fulfillment;
  }
  if (from.life && !to.life) to.life = from.life;
  // 아직 증감에 쓰지 않은 날도 인구 가중 평균: 옮긴 사람의 날이 빠지거나 두 번 세이지 않는다
  if (total > 0) {
    const a = unscoredOf(from), b = unscoredOf(to);
    b.days = (b.days * before + a.days * people) / total;
    b.food = (b.food * before + a.food * people) / total;
    b.living = (b.living * before + a.living * people) / total;
  }
  const money = from.savings * frac, inc = from.incomeEma * frac;
  from.savings -= money; to.savings += money;
  // 금융가 지분도 사람을 따라간다
  const ff = from.fund;
  if (ff) for (let i = 0; i < ff.id.length; i++) { const u = ff.u[i] * frac; ff.u[i] -= u; addFund(to, ff.id[i], u); }
  from.incomeEma -= inc; to.incomeEma += inc;
  // 통계용 소득도 같은 비율로. 없으면 incomeEma 의 옮기기 전 값 (위에서 이미 inc 만큼 옮겼다)
  if (from.gdpEma !== undefined || to.gdpEma !== undefined) {
    const fg = from.gdpEma ?? from.incomeEma + inc, g = fg * frac;
    from.gdpEma = fg - g; to.gdpEma = (to.gdpEma ?? to.incomeEma - inc) + g;
  }
  from.size -= people;
  to.size = total;
  track(w, fromProf, toProf, people);
  return moved;
}

/** 다 빠져나간 pop 을 지운다. 남은 저축은 같은 지역·직종의 실업 pop 으로 (그 pop 도 이번에 지워지면 안 된다), 그것도 없으면 주인 없는 돈으로 */
export function prunePops(w: World) {
  const pops = w.pops;
  // 남길 목록은 지울 pop 이 처음 나올 때 만든다
  let keep: Pop[] | null = null;
  for (let i = 0; i < pops.length; i++) {
    const p = pops[i];
    if (p.size >= ABS_LIMITS.popMin) { if (keep) keep.push(p); continue; }
    if (!keep) keep = pops.slice(0, i);
    if (p.savings !== 0 || p.incomeEma !== 0 || p.fund) {
      const heir = p.work !== 0 ? findPop(w, p.regionId, p.prof, 0) : undefined;
      if (heir && heir !== p && heir.size >= ABS_LIMITS.popMin) {
        heir.savings += p.savings; heir.incomeEma += p.incomeEma;
        // 통계용 소득: 없으면 incomeEma (상속인은 더하기 전 값)
        heir.gdpEma = (heir.gdpEma ?? heir.incomeEma - p.incomeEma) + (p.gdpEma ?? p.incomeEma);
        const pf = p.fund;
        if (pf) for (let j = 0; j < pf.id.length; j++) addFund(heir, pf.id[j], pf.u[j]);
      } else w.fund += p.savings;
    }
  }
  if (keep) {
    w.pops = keep;
    indexes.delete(w);
    if (lastWorld === w) lastIndexed = undefined;
  }
}

/** pop 이 돈을 번다: 저축과 오늘 소득(출처별 기록 포함)에 더한다 */
export function earn(p: Pop, amt: number, source: PopIncomeSource) {
  p.savings += amt;
  p.lastIncome += amt;
  recordPopIncome(p, source, amt);
}

const bySize = (p: Pop) => p.size;

/** 조건에 맞는 pop 들에게 노동 인구 비례로 돈을 준다. 받을 pop 이 없으면 false */
export function payPops(pops: Pop[], amount: number, weight: (p: Pop) => number = bySize, source:PopIncomeSource = 'other'): boolean {
  if (amount <= 0) return true;
  let total = 0;
  for (const p of pops) total += weight(p);
  if (total <= 0) return false;
  for (const p of pops) earn(p, (amount * weight(p)) / total, source);
  return true;
}

/** payPops 와 같은 계산에 몫을 미리 센 배열로 (weights[i] = pops[i] 의 몫) */
export function payByWeights(pops: Pop[], weights: number[], amount: number, source: PopIncomeSource): void {
  if (amount <= 0) return;
  let total = 0;
  for (const v of weights) total += v;
  if (total <= 0) return;
  for (let i = 0; i < pops.length; i++) earn(pops[i], (amount * weights[i]) / total, source);
}

/** 지역의 그 직종에게 돈을 준다. 그 직종이 없으면 지역 전체, 그것도 없으면 주인 없는 돈 */
export function payProf(w: World, regionId: number, prof: PopClass, amount: number, source:PopIncomeSource = 'wages') {
  if (amount <= 0) return;
  // payPops 와 같은 계산을 목록 없이 한다
  let mine = 0, all = 0;
  const local = popsIn(w, regionId);
  for (const p of local) { if (p.prof === prof) mine += p.size; all += p.size; }
  const only = !(mine <= 0), total = only ? mine : all;
  if (total <= 0) { w.fund += amount; return; }
  for (const p of local) if (!only || p.prof === prof) earn(p, (amount * p.size) / total, source);
}

// ---------------------------------------------------------------- 자격 (빅토리아3 Qualifications)

/** 자격이 쌓이는 하루 속도 (계수 1, 노동 인구 1명당) */
export const QUAL_RATE = 0.00002;
/** 조건을 못 맞춘 자격이 사라지는 하루 비율 */
export const QUAL_DECAY = 0.001;

/** 신분 직종의 기본 계수 (W = 부). 재산만 본다. 0 이하면 자격이 쌓이지 않고 줄어든다. 기술자·전문가 자격은 학교가 준다 (updateSchooling) */
export const QUAL_FACTOR: Partial<Record<PopClass, (W: number) => number>> = {
  gentry: (W) => (W > 10 ? W / 20 : 0),
  capitalist: (W) => (W > 10 ? (W - 10) / 5 : 0),
  aristocrat: (W) => (W >= 15 ? (W - 14) / 20 + Math.max(0, (W - 20) / 5) : 0),
};
/** 출신 직종 배율: 가까운 직종에서 더 잘 옮겨 간다 */
export const QUAL_FROM: Partial<Record<PopClass, Partial<Record<PopClass, number>>>> = {
  gentry: { aristocrat: 5, expert: 2 },
  capitalist: { aristocrat: 5, skilled: 5, expert: 5 },
  aristocrat: { capitalist: 5, gentry: 5 },
};
const QUAL_TARGETS = Object.keys(QUAL_FACTOR) as PopClass[];
const QUAL_FNS = QUAL_TARGETS.map((t) => QUAL_FACTOR[t]!);
/** [대상 순번][출신 직종 순번] 의 출신 직종 배율 */
const QUAL_FROM_BY = QUAL_TARGETS.map((t) => POP_CLASSES.map((s) => QUAL_FROM[t]?.[s] ?? 1));

export function updateQualifications(w: World, days = 1) {
  const gain = QUAL_RATE * TUNE.qualRate * days, keep = ipow(1 - QUAL_DECAY, days);
  for (const p of w.pops) {
    const wf = workforce(p);
    if (wf <= 0) continue;
    const quals = p.quals, prof = p.prof, from = PROF_INDEX[prof];
    const W = wealthOf(p);
    for (let i = 0; i < QUAL_TARGETS.length; i++) {
      const target = QUAL_TARGETS[i];
      if (target === prof) continue;
      const f = QUAL_FNS[i](W) * QUAL_FROM_BY[i][from];
      const have = quals[target] ?? 0;
      if (f > 0) quals[target] = Math.min(wf, have + wf * gain * f);
      else if (have > 0) quals[target] = have * keep;
    }
    for (const k in quals) {
      const q = k as PopClass;
      if ((quals[q] ?? 0) > wf) quals[q] = wf;
    }
  }
}

/**
 * 상급 귀족 수는 저택 자리에 맞춰 간다 (부와 상관없이):
 * 자리가 없는(실업) 상급 귀족은 하루 TUNE.nobleAdjust 씩 하급 귀족이 되고, 빈 자리는 하루 빈 자리 × nobleAdjust 만큼
 * 그 지역의 저택에 앉은 하급 귀족, 그다음 실업 하급 귀족이 채운다
 */
export function matchNobles(w: World) {
  const rate = TUNE.nobleAdjust;
  if (!(rate > 0)) return;
  const n = w.pops.length;
  for (let i = 0; i < n; i++) {
    const p = w.pops[i];
    if (p.prof !== 'aristocrat' || p.work !== 0 || p.size <= 0) continue;
    movePeople(w, p, getPop(w, p.regionId, 'gentry', 0), workforce(p) * rate);
  }
  for (const b of w.buildings) {
    if (b.typeId !== 'manor' || b.nobleSeats === undefined) continue;
    const seated = findPop(w, b.regionId, 'aristocrat', b.id);
    let gap = (b.nobleSeats - (seated ? workforce(seated) : 0)) * rate;
    if (!(gap > 1e-6)) continue;
    const dest = seated ?? getPop(w, b.regionId, 'aristocrat', b.id);
    for (const work of [b.id, 0]) {
      const src = findPop(w, b.regionId, 'gentry', work);
      if (!src || src.size <= 0 || gap <= 1e-6) continue;
      gap -= movePeople(w, src, dest, Math.min(gap, workforce(src)));
    }
  }
}

// ---------------------------------------------------------------- 학교

/** 학교 정원 가운데 기초 과정의 몫. 나머지는 고등 과정이다 */
export const BASIC_SEAT_SHARE = 0.8;
/** 과정 햇수: 기초를 마치면 기술자 자격, 그 뒤 고등을 마치면 전문가 자격 */
export const BASIC_YEARS = 2;
export const HIGHER_YEARS = 4;
/** 세대교체로 해마다 사라지는 졸업자 비율 (기술자·전문가로 일하는 사람은 그대로다) */
export const GENERATION_LOSS = 0.02;

/** 졸업자 (노동 인구). 고등 졸업자는 기초 졸업자에도 들어간다 */
export function basicOf(p: Pop): number {
  const wf = workforce(p);
  return p.prof === 'skilled' || p.prof === 'expert' ? wf : Math.min(wf, Math.max(p.quals.skilled ?? 0, p.quals.expert ?? 0));
}
export function higherOf(p: Pop): number {
  const wf = workforce(p);
  return p.prof === 'expert' ? wf : Math.min(wf, p.quals.expert ?? 0);
}
/** 졸업자 비율 0..1 */
export const basicShare = (p: Pop) => { const wf = workforce(p); return wf > 0 ? basicOf(p) / wf : 0; };

/** 소작농·노동자·농부만 기초 과정에 다닌다. 고등 과정은 기초를 마친 이 세 직업과 기술자 */
const pupil = (p: Pop) => p.prof === 'peasant' || p.prof === 'unskilled' || p.prof === 'farmer';

export interface Schooling {
  /** 노동 인구, 그 가운데 기초·고등 졸업자 */
  workforce: number; basic: number; higher: number;
  /** 교사와 원료가 찬 만큼 열린 정원 (명) */
  seats: number;
  /** 하루에 새로 나오는 졸업자 (노동 인구) */
  basicDay: number; higherDay: number;
  /** 아직 다니지 않은 사람 (노동 인구): 기초, 고등 */
  basicLeft: number; higherLeft: number;
}

/** 지역마다 졸업자와 열린 정원. 학생은 부양가족이라 일손을 줄이지 않고, 졸업자 가운데 노동 인구 몫만 자격이 된다 */
export function schooling(w: World): Map<number, Schooling> {
  const out = new Map<number, Schooling>();
  for (const r of w.regions) out.set(r.id, { workforce: 0, basic: 0, higher: 0, seats: 0, basicDay: 0, higherDay: 0, basicLeft: 0, higherLeft: 0 });
  for (const p of w.pops) {
    const s = out.get(p.regionId);
    if (!s) continue;
    const wf = workforce(p), b = basicOf(p), h = higherOf(p);
    s.workforce += wf; s.basic += b; s.higher += h;
    if (pupil(p)) s.basicLeft += wf - b;
    if (pupil(p) || p.prof === 'skilled') s.higherLeft += b - h;
  }
  for (const b of w.buildings) {
    const seats = b.active ? getMethod(b.typeId, b.methodId).seats : undefined, s = out.get(b.regionId);
    if (seats && s) s.seats += b.level * b.utilization * b.last.staffing * b.last.inputFill * seats;
  }
  for (const s of out.values()) {
    s.basicDay = Math.min(s.basicLeft, (s.seats * BASIC_SEAT_SHARE * WORKFORCE_RATIO) / (BASIC_YEARS * TICKS_PER_YEAR));
    s.higherDay = Math.min(s.higherLeft, (s.seats * (1 - BASIC_SEAT_SHARE) * WORKFORCE_RATIO) / (HIGHER_YEARS * TICKS_PER_YEAR));
  }
  return out;
}

/** 매일: 졸업자가 세대교체로 줄고, 새 졸업자가 아직 다니지 않은 사람 수대로 pop 에 나뉜다 */
export function updateSchooling(w: World) {
  const all = schooling(w), keep = 1 - GENERATION_LOSS / TICKS_PER_YEAR;
  for (const p of w.pops) {
    const s = all.get(p.regionId), q = p.quals, wf = workforce(p);
    if (!s || !(wf > 0)) continue;
    const b = basicOf(p), h = higherOf(p);
    const newB = pupil(p) && s.basicLeft > 0 ? (s.basicDay * (wf - b)) / s.basicLeft : 0;
    const newH = (pupil(p) || p.prof === 'skilled') && s.higherLeft > 0 ? (s.higherDay * (b - h)) / s.higherLeft : 0;
    if (p.prof !== 'skilled' && (newB > 0 || q.skilled)) q.skilled = Math.min(wf, (q.skilled ?? 0) * keep + newB);
    if (p.prof !== 'expert' && (newH > 0 || q.expert)) q.expert = Math.min(wf, (q.expert ?? 0) * keep + newH);
  }
}

// ---------------------------------------------------------------- 인구 증감

/**
 * 인구 증감을 채점하는 요일 0..6. 시드·지역·직종·일터 종류로 정해져 저장하지 않는다.
 * 일터는 건물 id 가 아니라 종류다 (실업은 ''): id 는 명령 하나에 밀려 결과가 달라진다 (rng/aiRand.ts 의 키 규칙)
 */
export const growthWeekday = (seed: number, regionId: number, prof: PopClass, workType: string) =>
  Math.floor(hash01(seed, regionId, PROF_INDEX[prof], strKey(workType)) * TICKS_PER_WEEK);

/** 오늘 updateGrowth 로 지역마다 는 사람 수 (분석용, 저장하지 않는다) */
export const grownToday = new WeakMap<World, Map<number, number>>();

/** 오늘 생활수준을 pop 에 적는다 (매일) */
export function updateLiving(w: World) {
  for (const p of w.pops) p.sol = popSol(p);
}

/**
 * 오늘 채운 식량과 생활을 쌓고, 채점 요일인 pop 은 쌓인 날의 평균으로 연 증가율(household.ts yearlyGrowth)을 정해 그 날수만큼 적용한다.
 * 날수에 비례하게 더하므로(복리 아님) 사람이 pop 사이를 옮겨도 날마다의 몫이 그대로 남는다.
 */
export function updateGrowth(w: World) {
  const weekday = w.tick % TICKS_PER_WEEK, grown = new Map<number, number>();
  grownToday.set(w, grown);
  const workType = new Map(w.buildings.map((b) => [b.id, b.typeId]));
  for (const p of w.pops) {
    const u = unscoredOf(p);
    u.days += 1; u.food += p.life?.food ?? p.food; u.living += p.life?.living ?? p.living ?? 0;
    if (growthWeekday(w.seed, p.regionId, p.prof, workType.get(p.work) ?? '') !== weekday) continue;
    const g = yearlyGrowth(u.food / u.days, u.living / u.days) / TICKS_PER_YEAR, before = p.size;
    p.growth = (ipowBin(1 + g, TICKS_PER_YEAR) - 1) * 100;
    p.size = Math.max(0, before * (1 + g * u.days));
    grown.set(p.regionId, (grown.get(p.regionId) ?? 0) + p.size - before);
    u.days = 0; u.food = 0; u.living = 0;
  }
}

// ---------------------------------------------------------------- 화면용 요약

const emptyHousehold = (s: PopClass): Household => ({
  skill: s, population: 0, savings: 0, wealth: 0, sol: 0, fulfillment: 1, food: 1, inKind: {}, incomeEma: 0, lastIncome: 0, lastSpend: 0, consumed: {},
});

/** pop 을 지역·직종별로 합쳐 region.households 를 채운다 (화면과 기존 함수용) */
export function aggregateHouseholds(w: World) {
  /** 지역 id → 그 지역 합계 */
  const byId = new Map<number, Record<PopClass, Household>>();
  for (const r of w.regions) {
    const hh = {} as Record<PopClass, Household>;
    for (const s of POP_CLASSES) {
      // 그날 소비 기록은 이어서 쓴다
      hh[s] = emptyHousehold(s);
      hh[s].consumed = r.households?.[s]?.consumed ?? {};
    }
    byId.set(r.id, hh);
  }
  for (const p of w.pops) {
    const hh = byId.get(p.regionId);
    if (!hh) continue;
    const h = hh[p.prof];
    const n = h.population + p.size;
    if (n > 0) {
      h.wealth = (h.wealth * h.population + wealthOf(p) * p.size) / n;
      h.sol = (h.sol * h.population + popSol(p) * p.size) / n;
      h.fulfillment = (h.fulfillment * h.population + p.fulfillment * p.size) / n;
      h.food = (h.food * h.population + p.food * p.size) / n;
    }
    h.population = n;
    h.savings += p.savings;
    h.incomeEma += p.incomeEma;
    h.lastIncome += p.lastIncome;
    h.lastSpend += p.lastSpend;
    const kind = p.inKind, sum = h.inKind;
    for (const k in kind) {
      const g = k as keyof GoodBag;
      sum[g] = (sum[g] ?? 0) + (kind[g] ?? 0);
    }
  }
  for (const r of w.regions) {
    const hh = byId.get(r.id)!;
    for (const s of POP_CLASSES) { if (hh[s].population <= 0) { hh[s].wealth = 0; hh[s].sol = 0; } }
    r.households = hh;
  }
}
