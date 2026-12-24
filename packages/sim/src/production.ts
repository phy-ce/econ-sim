import { BUILDING_BY_ID, buildPointsOf, GOODS, GOOD_IDS, TICKS_PER_WEEK, TRADING_POST, MAX_POINTS_PER_LEVEL_DAY, OWNER_SEATS_PER_LEVEL, OWNERSHIP_SEATS, TUNE, WORKFORCE_RATIO, getMethod, tradeReserveOf } from './data';
import { addOwnerLevels, ownBuildingAt, builderOf, officesOf, companyById, efficiency, harvestFactor, isBudgetFunded, isGovernment, landFree, logEvent, newBuilding, officePrice, quakeAt, quakeLabel, quakeLostCells, regionById } from './economy';
import { SKILLS } from './types';
import { workforce } from './pops';
import { flow, kingdomById, toTreasury } from './kingdoms';
import { buildingNameEn, regionNameEn } from './i18n';
import { clamp } from './rng';
import type { Building, Company, Construction, GoodBag, GoodId, World } from './types';
import { budgetEmaWeight, weeklyOutputValue } from './finance';

/** 숙련도가 하루에 오르는 양 (0..1 에서 3.5%p, 약 한 달이면 최대) */
export const EXP_GAIN = 0.035;
/** 작업 인원이 실제 충원율을 따라가는 하루 비율 */
export const CREW_RATE = 0.08;

/**
 * 소작지는 지역의 빈 농지 전부다. 농장이 들어서면 줄고, 헐리면 다시 늘어난다.
 * 지역마다 하나이고 그 지역 왕국 민간의 소유로 둔다. 짓거나 헐 수 없다.
 * 소작지 재해(economy.ts quakeAt, 기본 끔)가 걸린 동안은 그 칸의 손실 비율만큼 빠진다. 넘친 소작농은 노동시장(labor.ts laborMarket)이 실업으로 돌린다.
 * 재해가 시작하는 날과 끝나는 날에 그 지역 왕실에게 사건을 남긴다.
 */
export function updateSubsistence(w: World) {
  for (const r of w.regions) {
    const free = Math.max(0, Math.floor(landFree(w, r.id, 'arable')));
    const q = quakeAt(w, r.id);
    const level = free - quakeLostCells(free, q);
    if (q && q.start === w.tick) {
      logEvent(w, kingdomById(w, r.kingdomId).governmentId, `${r.name} ${quakeLabel(w, r.id)}`, { kind: 'warn', regionId: r.id, en: `${regionNameEn(r.id)} ${quakeLabel(w, r.id, true)}` });
    } else if (!q && w.tick > 0) {
      const prev = quakeAt(w, r.id, w.tick - 1);
      if (prev && prev.end === w.tick) logEvent(w, kingdomById(w, r.kingdomId).governmentId, `${r.name} 소작지 복구`, { kind: 'info', regionId: r.id, en: `${regionNameEn(r.id)} tenant land restored` });
    }
    let b = w.buildings.find((x) => x.regionId === r.id && x.typeId === 'subsistence');
    const owner = kingdomById(w, r.kingdomId).privateIds[0];
    if (!b) {
      b = newBuilding(w.nextId++, 'subsistence', r.id, owner, 'subsistence', level, false);
      b.exp = 1; b.crew = 1;
      w.buildings.push(b);
    }
    b.companyId = owner; b.stateOwned = false;
    b.level = level;
  }
  updateOwnership(w);
}

/**
 * 저택의 상급 귀족 자리 (노동 인구, TUNE.nobleSeats 규칙). 기본은 'econ' (저택 주간 경제 규모 ÷ nobleEconPer, 하루 nobleAdjust 씩 다가간다, 6e4b001 부터).
 * 'fit' 은 정해진 자리 없이 지역 귀족이 다 앉는다 → undefined. 나머지는 비교용:
 * - owned: 저택이 가진 건물 레벨 × nobleSeatsPerLevel + 소작지 칸 × nobleSeatsPerCell
 * - income: 저택 수입(profitEma) ÷ 귀족 1명 목표 수입 nobleIncome (하루 1% 씩 다가간다. 처음에는 지금 귀족 수에서 시작한다)
 * - land: (소작지 칸 + 저택이 가진 건물 레벨) × nobleSeatsLand
 * - pop: 지역 인구 × noblePerMille / 1000 × 노동 인구 비율
 * 규칙이 있으면 상급 귀족 수는 이 자리에 맞춰 간다 (pops.ts matchNobles)
 */
function nobleSeatsOf(w: World, regionId: number, b: Building, own: number): number | undefined {
  const rule = TUNE.nobleSeats;
  if (rule === 'fit') return undefined;
  const cells = () => w.buildings.find((x) => x.regionId === regionId && x.typeId === 'subsistence')?.level ?? 0;
  if (rule === 'owned') return Math.round(own * TUNE.nobleSeatsPerLevel + cells() * TUNE.nobleSeatsPerCell);
  if (rule === 'land') return Math.round((own + cells()) * TUNE.nobleSeatsLand);
  if (rule === 'econ') {
    // 저택이 가진 경제 규모 (주간, 기본가): 가진 레벨의 산출 가치 + 그 지역 소작지 수확. 자리 목표 = 규모 ÷ nobleEconPer, 하루 1%씩 다가간다
    let value = 0;
    for (const x of w.buildings) {
      const n = x.owners?.[b.id];
      if (n) value += n * weeklyOutputValue(x.typeId, x.methodId);
      else if (x.regionId === regionId && x.typeId === 'subsistence') for (const [g, q] of Object.entries(x.last.output)) value += (q ?? 0) * GOODS[g as GoodId].basePrice * TICKS_PER_WEEK;
    }
    let prev = b.nobleSeats;
    if (prev === undefined) { prev = 0; for (const p of w.pops) if (p.regionId === regionId && p.prof === 'aristocrat') prev += workforce(p); }
    return prev + (value / TUNE.nobleEconPer - prev) * TUNE.nobleAdjust;
  }
  if (rule === 'pop') {
    let n = 0;
    for (const p of w.pops) if (p.regionId === regionId) n += p.size;
    return Math.round((n * TUNE.noblePerMille) / 1000 * WORKFORCE_RATIO);
  }
  let prev = b.nobleSeats;
  if (prev === undefined) { prev = 0; for (const p of w.pops) if (p.regionId === regionId && p.prof === 'aristocrat') prev += workforce(p); }
  return prev + (Math.max(0, b.profitEma) / TUNE.nobleIncome - prev) * 0.01;
}

/**
 * 소유 건물(저택·금융가): 지역마다 하나씩, 그 지역 민간 소유.
 * 크기는 가진 건물 레벨(어느 지역 것이든) × OWNER_SEATS_PER_LEVEL 과, 자리가 있는 직종마다 다른 건물에서 일하지 않는 그 지역 노동 인구(실업자 + 여기 앉은 사람)가
 * 다 앉을 만큼 중 가장 큰 쪽이다 (저택: 귀족과, 다른 일자리가 없는 하급 귀족). 저택 상급 귀족 자리 규칙(nobleSeatsOf)이 있으면 귀족 자리는 그 값이고,
 * 저택 레벨은 그 자리와 하급 귀족이 다 앉을 만큼 중 큰 쪽이다.
 * 하루 받은 배당·지대(last.revenue)는 이동평균(profitEma)으로 남긴다 (자리 값).
 */
export function updateOwnership(w: World) {
  // 소유 건물 id → 가진 레벨 (어느 지역 건물이든)
  const owned = new Map<number, number>();
  for (const b of w.buildings) for (const id in b.owners) owned.set(+id, (owned.get(+id) ?? 0) + b.owners[+id]);
  for (const r of w.regions) {
    const owner = kingdomById(w, r.kingdomId).privateIds[0];
    for (const typeId of ['manor', 'finance']) {
      let b = w.buildings.find((x) => x.regionId === r.id && x.typeId === typeId);
      if (!b) {
        b = newBuilding(w.nextId++, typeId, r.id, owner, typeId, 0, false);
        b.exp = 1; b.crew = 1;
        w.buildings.push(b);
      }
      const workers = getMethod(typeId, typeId).workers;
      const own = owned.get(b.id) ?? 0;
      let levels = (own * OWNER_SEATS_PER_LEVEL) / OWNERSHIP_SEATS;
      const seats = typeId === 'manor' ? nobleSeatsOf(w, r.id, b, own) : undefined;
      if (seats !== undefined) { b.nobleSeats = seats; levels = seats / OWNERSHIP_SEATS; }
      // 금융가: 가진 레벨 1당 전문가 TUNE.financeStaff 자리 (실업자 수로 늘리지 않는다)
      if (typeId === 'finance') levels = (own * TUNE.financeStaff) / OWNERSHIP_SEATS;
      for (const s of SKILLS) {
        if (typeId === 'finance') break;
        const per = workers[s] ?? 0;
        if (!(per > 0) || (seats !== undefined && s === 'aristocrat')) continue;
        // 하급 귀족 자리 상한(TUNE.manorGentrySeats)이 있으면 하급 귀족은 저택을 키우지 않는다 (자리는 economy.ts manorGentrySeats)
        if (s === 'gentry' && seats !== undefined && TUNE.manorGentrySeats > 0) continue;
        // 저택 지분(TUNE.manorShares): 하급 귀족은 저택에 앉지 않는다
        if (s === 'gentry' && TUNE.manorShares) continue;
        let wf = 0;
        for (const p of w.pops) if (p.regionId === r.id && p.prof === s && (p.work === 0 || p.work === b.id)) wf += workforce(p);
        levels = Math.max(levels, wf / per);
      }
      b.companyId = owner; b.stateOwned = false;
      // 저택·금융가는 늘 다 가동한다 (가동률·원료 충족 100%)
      b.utilization = 1; b.last.inputFill = 1;
      b.level = Math.max(1, Math.ceil(levels));
      b.profitEma = b.profitEma * 0.95 + b.last.revenue * 0.05;
      b.last.revenue = 0;
    }
  }
}

/** 왕국에 공사가 없으면 그 왕국 건축사무소는 모두 쉰다 (포인트·자재 없음). TUNE.officeIdleDays 일을 넘게 쉬면 인부를 해산한다 (economy.ts slots) */
export function updateIdleOffices(w: World) {
  const busy = new Set<number>();
  for (const k of w.constructions) { const o = companyById(w, k.companyId); if (o) busy.add(builderOf(w, o).id); }
  for (const b of w.buildings) {
    if (!getMethod(b.typeId, b.methodId).construction) continue;
    b.idle = !busy.has(kingdomById(w, regionById(w, b.regionId).kingdomId).governmentId);
    if (b.idle) b.idleDays = (b.idleDays ?? 0) + 1; else if (b.idleDays) b.idleDays = 0;
  }
}

/** 투입 충족이 이 값 미만이면 가동률을 올리지 않는다 (올리면 더 모자란다). 근거 없음 */
export const RAISE_FILL = 0.9;
/** 가동률 하한 (adjustOutput). 근거 없음 */
export const MIN_UTILIZATION = 0.1;

/** 이 건물 산출의 공급 ÷ 수요 (지역 시장, 기본가로 가중). 수요가 없으면 큰 값 */
function outputSD(w: World, b: Building): number | null {
  const r = regionById(w, b.regionId);
  let sum = 0, weight = 0;
  for (const [g, q] of Object.entries(getMethod(b.typeId, b.methodId).outputs) as [GoodId, number][]) {
    const mg = r.market[g], v = q * GOODS[g].basePrice;
    sum += v * (mg.supplyEma / Math.max(1e-6, mg.demandEma));
    weight += v;
  }
  return weight > 0 ? sum / weight : null;
}

/**
 * 생산량 탐색: 파는 건물은 TUNE.outputWeeks 주마다 가동률을 TUNE.outputStep 씩 움직인다. 가동률이 고용·투입·산출을 함께 움직인다.
 * 공급 ÷ 수요가 1 + TUNE.outputBand 를 넘거나, 유보 자산 없이 적자이거나, 지난번에 올린 뒤 이익이 줄었으면 내린다.
 * 그 밖에는 원료가 있으면 올려 본다: 수요는 고용과 임금이 늘어야 커지므로, 이익이 줄어들 때까지 먼저 늘린다
 */
export function adjustOutput(w: World) {
  if (w.tick % (TUNE.outputWeeks * TICKS_PER_WEEK) !== 0) return;
  for (const b of w.buildings) {
    if (!b.active || BUILDING_BY_ID[b.typeId].auto || b.typeId === TRADING_POST) continue;
    const sd = outputSD(w, b);
    if (sd === null) continue;
    const fell = b.probeProfit != null && b.profitEma < b.probeProfit;
    if (b.probeProfit != null) b.probeProfit = null;
    if (sd > 1 + TUNE.outputBand || fell || (b.profitEma < 0 && !b.reserve)) {
      b.utilization = Math.max(MIN_UTILIZATION, b.utilization - TUNE.outputStep);
    } else if (b.utilization < 1 && b.last.inputFill >= RAISE_FILL) {
      b.probeProfit = b.profitEma;
      b.utilization = Math.min(1, b.utilization + TUNE.outputStep);
    }
  }
}

/**
 * 건축사무소 회사가 오늘 맡은 공사에 쓸 수 있는 포인트 (allocateConstruction 의 한도와 같다):
 * 쉬지 않는 공사마다 min(레벨 × MAX_POINTS_PER_LEVEL_DAY, 남은 포인트). 낼 돈이 없는 민간 공사(약정 금고가 없거나, 내는 금고 중 하나가 비었다)는 0
 */
export function officeNeed(w: World, builder: Company): number {
  let need = 0;
  let byId: Map<number, Building> | undefined;
  for (const k of w.constructions) {
    if (k.paused) continue;
    const owner = companyById(w, k.companyId);
    if (!owner || builderOf(w, owner) !== builder) continue;
    if (owner !== builder) {
      if (k.funders) {
        if (!byId) { byId = new Map(); for (const b of w.buildings) byId.set(b.id, b); }
        if (!fundersPay(k.funders, byId)) continue;
      } else if (!(owner.cash > 0)) continue;
    }
    need += Math.min(MAX_POINTS_PER_LEVEL_DAY * (k.levels ?? 1), Math.max(0, k.required - k.points));
  }
  return need;
}

/** 공사 돈을 내기로 한 금고가 있고, 모두 돈이 남아 있다 (funderShares 와 같은 금고를 본다) */
function fundersPay(f: Record<number, number>, byId: Map<number, Building>): boolean {
  let any = false, total = 0;
  for (const id in f) {
    total += f[id];
    const o = f[id] > 0 ? byId.get(+id) : undefined;
    if (!o) continue;
    if (!((o.cash ?? 0) > 0)) return false;
    any = true;
  }
  return any && total > 0;
}

/** 오늘 produce 에서 쓸 작업 인원 (produce 가 b.crew 를 이 값으로 옮긴다) */
const nextCrew = (b: Building) => { const crew = b.crew ?? b.last.staffing; return crew + (b.last.staffing - crew) * CREW_RATE; };

/**
 * 건축사무소의 오늘 가동 비율 (그 왕국의 사무소 모두 같은 값, builder = 왕실) = min(1, 필요 포인트(officeNeed) ÷ 능력).
 * 능력 = 사무소마다 방식 포인트 × 레벨 × 가동률 × 작업 인원 × 효율 (자재 충족 전). 사무소는 이 비율만큼만 자재를 쓰고 포인트를 만든다. 일자리·임금은 그대로다
 */
export function officeLoad(w: World, builder: Company): number {
  const need = officeNeed(w, builder);
  if (!(need > 0)) return 0;
  let cap = 0;
  for (const b of officesOf(w, builder)) {
    if (!b.active || b.idle) continue;
    cap += getMethod(b.typeId, b.methodId).construction! * b.level * b.utilization * nextCrew(b) * harvestFactor(w, b.regionId, BUILDING_BY_ID[b.typeId].land) * efficiency(b);
  }
  return cap > 0 ? Math.min(1, need / cap) : 1;
}

/** 오늘 왕실 공사가 자기 사무소에 낸 수수료, 왕국 id 별 (저장하지 않는다. 예산 미리보기용) */
const crownFee = new Map<number, number>();

export function produce(w: World) {
  for (const c of w.companies) { c.buildPoints = 0; c.buildCost = 0; }
  crownFee.clear();
  const ran: { b: Building; c: Company }[] = [];
  // 건축사무소 가동 비율은 crew·효율이 바뀌기 전에 왕국마다 한 번 센다
  const load = new Map<number, number>();
  for (const b of w.buildings) {
    if (!b.active || !getMethod(b.typeId, b.methodId).construction) continue;
    const c = companyById(w, b.companyId), pool = c && builderOf(w, c);
    if (pool && !load.has(pool.id)) load.set(pool.id, officeLoad(w, pool));
  }
  for (const b of w.buildings) {
    if (!b.active || BUILDING_BY_ID[b.typeId].auto) continue;
    const c = companyById(w, b.companyId);
    if (!c) continue;
    ran.push({ b, c });
    const method = getMethod(b.typeId, b.methodId);
    const st = (b.crew = nextCrew(b));
    b.last.points = 0;
    b.last.output = {};
    if (st > 1e-4) {
      // 기상 조건은 농지·산림·광맥 건물의 투입과 산출을 함께 줄인다 (빅토리아3 throughput, 일자리는 그대로). 효율은 행정청·사무소도 쓰므로 따로
      // 건축사무소는 맡은 공사에 필요한 만큼(가동 비율 officeLoad)만 자재를 쓰고 포인트를 만든다. 일자리·임금은 기상 조건처럼 그대로다
      const office = method.construction ? (load.get(builderOf(w, c).id) ?? 0) : 1;
      const idle = b.idle || !(office > 0);
      const run = b.level * b.utilization * st * harvestFactor(w, b.regionId, BUILDING_BY_ID[b.typeId].land) * office;
      let fill = 1;
      if (!idle) for (const g of GOOD_IDS) {
        const per = method.inputs[g];
        if (per) fill = Math.min(fill, (b.stock[g] ?? 0) / (per * run));
      }
      fill = idle ? 0 : clamp(fill, 0, 1);
      for (const g of GOOD_IDS) {
        const per = method.inputs[g];
        if (per) b.stock[g] = Math.max(0, (b.stock[g] ?? 0) - per * run * fill);
      }
      b.last.inputFill = idle ? 1 : fill;
      if (!idle && Object.keys(method.inputs).length) b.fillEma = (b.fillEma ?? 1) * 0.95 + fill * 0.05;
      const scale = run * fill * efficiency(b);
      for (const g of GOOD_IDS) {
        const per = method.outputs[g];
        if (!per) continue;
        const q = per * scale;
        b.last.output[g] = q;
        b.outStock[g] = q;
      }
      if (method.construction && !idle) {
        b.last.points = method.construction * scale;
        // 포인트는 그 왕국 왕실의 공사 명단에 모은다
        const pool = builderOf(w, c);
        pool.buildPoints += b.last.points;
        pool.buildCost += b.last.wageCost + b.last.inputCost;
      }
      b.exp = Math.min(1, b.exp + EXP_GAIN);
    } else {
      b.last.inputFill = 0;
    }
  }
  // 공사 수수료는 건축사무소의 매출이다: 포인트를 나눈 뒤 손익을 적는다
  allocateConstruction(w);
  for (const { b, c } of ran) {
    c.revenueEma = c.revenueEma * 0.98 + b.last.revenue * 0.02;
    const profit = b.last.revenue - b.last.inputCost - b.last.wageCost;
    b.profitEma = b.profitEma * 0.95 + profit * 0.05;
    c.weekProfit += profit;
    const fee = b.last.fee ?? 0;
    c.ledger.sales += b.last.revenue - (b.last.tax ?? 0) - fee;
    c.ledger.tax += b.last.tax ?? 0;
    c.ledger.buildFees += fee;
    c.ledger.inputs += b.last.inputCost;
    c.ledger.wages += b.last.wageCost;
    if (!c.state) continue;
    const spent = (kingdomById(w, c.kingdomId).spentWeek ??= { wages: 0, goods: 0 });
    if (isBudgetFunded(b.typeId)) {
      // 왕실 정부 건물(행정청·학교)의 운영비는 국정 지출로 따로 센다 (spendBudget 이 매주 lastBudget 에 적는다)
      spent.wages += b.last.wageCost;
      spent.goods += b.last.inputCost;
    } else {
      // 왕실 생산 건물과 건축사무소: 매출·원료·임금이 국고에 바로 들고 난다. 국정 수지의 국영 사업 손익 줄
      spent.firms = (spent.firms ?? 0) + profit;
      if (getMethod(b.typeId, b.methodId).construction) spent.office = (spent.office ?? 0) + profit;
      // 화면 전용 이동평균 (예산 미리보기)
      const a = budgetEmaWeight(w, 0.05), e = b.firmEma;
      b.firmEma = e ? { sales: e.sales * (1 - a) + b.last.revenue * a, inputs: e.inputs * (1 - a) + b.last.inputCost * a } : { sales: b.last.revenue, inputs: b.last.inputCost };
    }
  }
  // 오늘 왕실 공사가 사무소에 낸 수수료 (화면 전용, 저장됨). 예산 미리보기는 기록이 있는지만 본다 (값은 공사 목록으로 센다)
  for (const k of w.kingdoms) (k.budgetBase ??= {}).build = crownFee.get(k.id) ?? 0;
}

/**
 * 왕국 건축사무소(왕실 것과 민간 것)의 하루 포인트를 그 왕국 공사에 나눈다. 왕실 몫 50%, 민간 몫 50%이고, 각 몫 안에서는 공사 순서대로 쓴다.
 * 한 공사는 레벨당 하루 MAX_POINTS_PER_LEVEL_DAY 까지만 받는다 (빅토리아3). 한쪽이 다 못 쓴 몫은 다른 쪽이 쓴다.
 * 모든 공사(왕실 것도)는 쓴 포인트 × 포인트당 값(economy.ts officePrice: 일꾼과 자재를 다 받고 다 돌 때의 값)을 사무소에 낸다. 자재가 모자라거나 놀아도 값은 오르지 않는다. 수수료는 그날 포인트를 낸 사무소들의 매출이다.
 * 민간 사무소 몫은 그 회사 현금으로 간다. 왕실 공사 중 자기 사무소가 지은 몫은 국고가 자기에게 내므로 현금은 움직이지 않는다 (국정 수지에 왕실 공사 줄과 사무소 매출로 함께 적힌다)
 */
function allocateConstruction(w: World) {
  for (const c of w.companies) {
    if (c.buildPoints <= 0) {
      if (c.state) c.buildUsed = (c.buildUsed ?? 0) * 0.9;
      continue;
    }
    const feePerPoint = officePrice(w, c).fee;
    const kd = c.state ? kingdomById(w, c.kingdomId) : undefined;
    const mine = w.constructions.filter((k) => { const o = companyById(w, k.companyId); return !!o && builderOf(w, o) === c; });
    const taken = new Map<number, number>();
    const byId = new Map(w.buildings.map((b) => [b.id, b] as const));
    const offices = officesOf(w, c).filter((b) => b.last.points > 0);
    /** 민간 사무소가 지은 몫 */
    const outside = offices.reduce((s, b) => s + (b.companyId === c.id ? 0 : b.last.points), 0) / c.buildPoints;
    let fees = 0, privFees = 0;
    const serve = (list: typeof mine, budget: number) => {
      for (const k of list) {
        if (budget <= 1e-9) break;
        if (k.paused) continue;
        const owner = companyById(w, k.companyId)!;
        const room = MAX_POINTS_PER_LEVEL_DAY * (k.levels ?? 1) - (taken.get(k.id) ?? 0);
        let take = Math.min(budget, room, k.required - k.points);
        // 민간 공사는 약정한 저택·금융가 금고가 약정액 비율로 낸다 (가장 모자란 금고만큼만 진행). 약정이 없으면 공사 주인 회사가 낸다
        const funds = k.funders ? funderShares(k, byId) : null;
        if (funds && funds.length === 0) continue;
        if (owner !== c && feePerPoint > 0) {
          if (funds) for (const [o, sh] of funds) {
            // Leave the desk working capital to buy the next day's cargo.
            const keep = o.typeId === TRADING_POST ? o.level * tradeReserveOf(o.methodId) * .6 : 0;
            take = Math.min(take, Math.max(0, (o.cash ?? 0) - keep) / (sh * feePerPoint));
          }
          else take = Math.min(take, Math.max(0, owner.cash) / feePerPoint);
        }
        // 왕실 공사도 민간 사무소 몫은 지금 있는 국고로 낸다 (오늘 민간 사무소에 넘길 돈은 뺀다)
        if (owner === c && outside > 0 && feePerPoint > 0) take = Math.min(take, Math.max(0, c.cash - fees * outside) / (feePerPoint * outside));
        if (!(take > 0)) continue;
        const fee = take * feePerPoint;
        if (owner !== c) {
          if (funds) {
            // 마지막 금고는 남은 몫을 내서 낸 돈의 합이 수수료와 같다
            let rest = fee;
            funds.forEach(([o, sh], i) => { const pay = i === funds.length - 1 ? rest : fee * sh; o.cash = (o.cash ?? 0) - pay; flow(`build.${o.typeId}`, pay); rest -= pay; });
          } else { owner.cash -= fee; owner.ledger.buildPaid += fee; }
          c.cash += fee;
          privFees += fee;
        } else {
          // 왕실 공사: 국고가 사무소에 낸다 (자기 사무소 몫의 현금은 그대로). 장부에는 공사비 지급으로 적고, 손익에서는 사무소 매출과 상쇄한다
          c.ledger.buildPaid += fee; c.weekProfit -= fee;
          if (kd) {
            const sp = (kd.spentWeek ??= { wages: 0, goods: 0 });
            sp.build = (sp.build ?? 0) + fee;
            crownFee.set(kd.id, (crownFee.get(kd.id) ?? 0) + fee);
          }
        }
        fees += fee;
        k.points += take;
        k.spent += fee;
        taken.set(k.id, (taken.get(k.id) ?? 0) + take);
        budget -= take;
      }
      return budget;
    };
    const crown = mine.filter((k) => companyById(w, k.companyId)!.state);
    const priv = mine.filter((k) => !companyById(w, k.companyId)!.state);
    const half = c.buildPoints / 2;
    const leftCrown = serve(crown, half);
    const leftPriv = serve(priv, c.buildPoints - half);
    const unused = serve(crown, leftPriv) + serve(priv, leftCrown);
    c.buildUsed = (c.buildUsed ?? 0) * 0.9 + Math.max(0, c.buildPoints - unused) * 0.1;
    // 수수료를 오늘 포인트를 낸 사무소들에 포인트 비율로 나눈다 (사무소의 매출)
    if (fees <= 0) continue;
    if (kd) kd.privateFeeWeek = (kd.privateFeeWeek ?? 0) + privFees * (1 - outside);
    for (const b of offices) {
      const amt = (fees * b.last.points) / c.buildPoints;
      b.last.revenue += amt;
      b.last.fee = (b.last.fee ?? 0) + amt;
      const owner = companyById(w, b.companyId)!;
      if (owner !== c) { c.cash -= amt; owner.cash += amt; }
    }
  }
}

/**
 * 승급 (atlasTiers): 티어가 다르면 언제나 다른 건물이다 (2026-12-24 사용자). 몇 레벨이든 처리는 하나다:
 * b 에서 add 레벨을 빼고, 같은 회사·지역의 윗 티어 건물에 더한다 (없으면 새로 만든다). 일꾼은 옮기지 않는다. b 가 0레벨이 되면 없앤다.
 * 그때 남은 유보 자산·재고·금고와 b 를 가리키던 소유·약정·화물은 윗 티어 건물이 이어받는다
 */
export function moveTierLevels(w: World, b: Building, methodId: string, add: number): Building {
  let dest = ownBuildingAt(w, b.companyId, b.regionId, b.typeId, methodId);
  if (!dest) {
    dest = newBuilding(w.nextId++, b.typeId, b.regionId, b.companyId, methodId, 0, b.stateOwned);
    dest.regionalBonus = b.regionalBonus;
    dest.builtTick = w.tick;
    dest.materials = b.materials && { ...b.materials };
    w.buildings.push(dest);
  }
  dest.exp = (dest.exp * dest.level + b.exp * 0.5 * add) / (dest.level + add);
  let remaining = add;
  for (const [id, count] of Object.entries(b.owners ?? {})) {
    const n = Math.min(count, remaining);
    addOwnerLevels(b, +id, -n);
    addOwnerLevels(dest, +id, n);
    remaining -= n;
    if (!remaining) break;
  }
  b.level -= add;
  dest.level += add;
  dest.lastSwitchTick = w.tick;
  if (b.level <= 0) inherit(w, b, dest);
  return dest;
}

/** 0레벨이 된 건물 b 를 없애고 남은 것을 dest 에 넘긴다 */
function inherit(w: World, b: Building, dest: Building) {
  if (b.reserve) dest.reserve = (dest.reserve ?? 0) + b.reserve;
  if (b.cash) dest.cash = (dest.cash ?? 0) + b.cash;
  for (const kind of ['stock', 'outStock'] as const) for (const g of GOOD_IDS) {
    const q = b[kind][g];
    if (q) dest[kind][g] = (dest[kind][g] ?? 0) + q;
  }
  const move = (shares?: Record<number, number>) => {
    if (shares?.[b.id] === undefined) return;
    shares[dest.id] = (shares[dest.id] ?? 0) + shares[b.id];
    delete shares[b.id];
  };
  // 무역회사: 가진 항구·철도, 약정한 공사, 보낸 화물
  for (const x of w.buildings) move(x.owners);
  for (const k of w.constructions) { move(k.funders); move(k.escrowFrom); }
  for (const s of w.traders.shipments) if (s.post === b.id) s.post = dest.id;
  for (const sea of [w.traders.ocean, w.traders.eastOcean]) for (const lot of sea?.lots ?? []) if (lot.post === b.id) lot.post = dest.id;
  for (const lot of w.salvage) if (lot.ownerId === b.id) lot.ownerId = dest.id;
  w.buildings = w.buildings.filter((x) => x !== b);
}

export function advanceConstruction(w: World) {
  const done = w.constructions.filter((k) => { k.ticksElapsed += 1; return k.points >= k.required - 1e-6; });
  for (const k of done) {
    w.constructions = w.constructions.filter((x) => x.id !== k.id);
    const def = BUILDING_BY_ID[k.typeId];
    const rname = regionById(w, k.regionId).name;
    const add = k.levels ?? 1;
    if (k.demolition) {
      const b = w.buildings.find(x=>x.id===k.targetBuildingId);
      if (b) for (let i=0; i<add && b.level>0; i++) demolishLevel(w,b);
      continue;
    }
    if (k.upgrade) {
      const b = w.buildings.find(x => x.id === k.targetBuildingId);
      if (!b || b.level<add) continue;
      const dest = moveTierLevels(w,b,k.methodId,add);
      logEvent(w,k.companyId,`${rname} ${def.name} 승급 완료 · ${getMethod(k.typeId,k.methodId).name}`,{regionId:k.regionId,buildingId:dest.id,en:`${def.nameEn} upgrade complete`});
      continue;
    }
    // 증설은 주문한 티어로 완공된다: 그 건물이 없어졌으면 같은 티어 건물을 찾고, 없으면 새로 만든다
    const target = (k.targetBuildingId != null ? w.buildings.find((b) => b.id === k.targetBuildingId && (!w.config.atlasTiers || b.methodId === k.methodId)) : undefined)
      ?? ownBuildingAt(w, k.companyId, k.regionId, k.typeId, k.methodId);
    const mats = materialsPerLevel(w, companyById(w, k.companyId), k.typeId);
    // 무역소 공사에 묶인 돈은 완공되면 그 무역소 금고로 간다
    const escrow = k.escrow ?? 0;
    if (target) {
      if (escrow) target.cash = (target.cash ?? 0) + escrow;
      const old = target.materials ?? materialsPerLevel(w, undefined, k.typeId);
      target.materials = Object.fromEntries(GOOD_IDS.filter((g) => (old[g] ?? 0) + (mats[g] ?? 0) > 0)
        .map((g) => [g, ((old[g] ?? 0) * target.level + (mats[g] ?? 0) * add) / (target.level + add)]));
      target.exp *= target.level / (target.level + add);
      if (!target.stateOwned) giveLevels(w, k, target, add);
      target.level += add;
      // 증설 완료는 소식에 남기지 않는다 (2026-11-20 사용자)
    } else {
      const state = !!companyById(w, k.companyId)?.state;
      const b = newBuilding(w.nextId++, k.typeId, k.regionId, k.companyId, k.methodId, add, state);
      const perks = regionById(w,k.regionId).perks;
      if (perks) b.regionalBonus = perks[b.typeId] ?? 0;
      if (escrow) b.cash = escrow;
      b.builtTick = w.tick;
      if (!state) giveLevels(w, k, b, add);
      b.materials = mats;
      w.buildings.push(b);
      logEvent(w, k.companyId, `${rname} ${def.name} 신규 건설 완료. 사람을 뽑기 시작합니다.`,
        { regionId: k.regionId, buildingId: b.id, en: `New ${buildingNameEn(k.typeId).toLowerCase()} completed in ${regionNameEn(k.regionId)}. Hiring has begun.` });
    }
  }
}

/**
 * 1레벨을 짓는 데 드는 자재: 건설 포인트 × 그 회사 건축사무소 방식의 포인트당 자재.
 * 사무소가 없으면(시작 건물) 첫 건설 방식으로 센다
 */
export function materialsPerLevel(w: World, c: Company | undefined, typeId: string): GoodBag {
  const builder = c ? builderOf(w, c) : undefined;
  const office = builder ? officesOf(w, builder).find((b) => b.active) : undefined;
  const m = office ? getMethod(office.typeId, office.methodId) : BUILDING_BY_ID.builder.methods[0];
  const points = buildPointsOf(typeId);
  const out: GoodBag = {};
  for (const g of GOOD_IDS) if (m.inputs[g]) out[g] = (m.inputs[g]! / m.construction!) * points;
  return out;
}

/**
 * 철거 (매주): 철거 대기가 있는 건물은 1레벨씩 헐린다. 헐린 레벨의 자재 중 TUNE.salvageShare 를 회수해
 * TUNE.salvageDays 동안 지역 시장에 나눠 판다. 대금은 헐린 레벨의 주인이 받는다 (저택·금융가 레벨은 그 금고, 국영 레벨은 국고)
 */
export function progressDemolition(w: World) {
  for (const b of [...w.buildings]) {
    if (!b.shrinking || b.shrinking <= 0) continue;
    b.shrinking -= 1;
    demolishLevel(w,b);
  }
}

function demolishLevel(w: World,b: Building) {
    b.level -= 1;
    const starts = (kingdomById(w, regionById(w, b.regionId).kingdomId).startsMonth ??= {});
    starts[`${b.typeId}|d`] = (starts[`${b.typeId}|d`] ?? 0) + 1;
    const mats = b.materials ?? materialsPerLevel(w, undefined, b.typeId);
    // 헐리는 레벨: 민간 건물이면 레벨을 가장 많이 가진 소유 건물의 것 (같으면 id 가 작은 쪽). 국영 건물은 국가 것
    let ownerId: number | null = null;
    if (!b.stateOwned) {
      for (const [id, n] of Object.entries(b.owners ?? {})) if (ownerId === null || n > b.owners![ownerId] || (n === b.owners![ownerId] && Number(id) < ownerId)) ownerId = Number(id);
      if (ownerId !== null) addOwnerLevels(b, ownerId, -1);
    }
    // 무역소: 헐린 레벨 몫의 금고(금고 ÷ 헐리기 전 레벨)를 그 레벨 주인에게 돌려준다 (저택·금융가 레벨은 그 금고, 국영 레벨은 국고)
    if (b.cash) {
      const back = b.cash / (b.level + 1);
      b.cash -= back;
      const o = ownerId !== null ? w.buildings.find((x) => x.id === ownerId) : undefined;
      const c = o ? undefined : companyById(w, b.companyId);
      if (o) toTreasury(o, back, 'tradeBack'); else if (c) c.cash += back; else w.fund += back;
    }
    for (const g of GOOD_IDS) {
      const q = (mats[g] ?? 0) * TUNE.salvageShare;
      if (q > 0) w.salvage.push({ regionId: b.regionId, good: g, q, days: TUNE.salvageDays, companyId: b.companyId, ownerId });
    }
    if (b.level <= 0) removeBuilding(w, b);
}

function removeBuilding(w: World, b: Building) {
  w.buildings = w.buildings.filter((x) => x.id !== b.id);
  // 남은 금고(무역소)는 건물 주인 회사로 (헐릴 때마다 레벨 몫을 이미 돌려주므로 보통 0이다)
  if (b.cash) {
    const c = companyById(w, b.companyId);
    if (c) c.cash += b.cash; else w.fund += b.cash;
    b.cash = 0;
  }
  logEvent(w, b.companyId, `${regionById(w, b.regionId).name} ${BUILDING_BY_ID[b.typeId].name}(#${b.id}) 철거 완료`,
    { regionId: b.regionId, en: `Demolished: ${regionNameEn(b.regionId)} ${buildingNameEn(b.typeId)} (#${b.id})` });
}

/** 공사 k 의 약정 금고와 그 비율 (소유 건물 id 순) */
export function funderShares(k: Construction, byId: Map<number, Building>): [Building, number][] {
  // 정수 키는 늘 작은 수부터 나온다
  const f = k.funders!;
  let total = 0;
  for (const id in f) total += f[id];
  const out: [Building, number][] = [];
  if (total > 0) for (const id in f) if (f[id] > 0) { const o = byId.get(+id); if (o) out.push([o, f[id] / total]); }
  return out;
}

/**
 * 민간 공사 완공: add 레벨을 약정액 비율로 나눈다. 나눠떨어지지 않는 레벨은 약정액이 큰 쪽부터 1레벨씩 갖는다.
 * 그다음 실제로 낸 돈(공사비 × 약정 비율)과 가진 레벨 몫(공사비 × 레벨 ÷ add)의 차이를 정산한다: 더 가진 쪽이 덜 가진 쪽에 돌려준다.
 * TUNE.settleCap = 1 이면 더 가진 쪽은 금고에 있는 돈까지만 낸다 (모자란 몫은 덜 가진 쪽이 받지 못한다, 이슈 #10).
 * 0 이면 금고를 보지 않고 다 뺀다 (금고가 음수가 될 수 있다): 여러 금고가 함께 낸 레벨(chooseFunders 의 모아 내기)은 금고 돈을 다 약정한 쪽이 갖게 되기 쉽다.
 * 약정이 없는 공사(플레이어 민간 상회 등)는 그 지역 금융가 몫으로 적는다
 */
function giveLevels(w: World, k: Construction, b: Building, add: number) {
  const byId = new Map(w.buildings.map((x) => [x.id, x] as const));
  const funds = k.funders ? funderShares(k, byId) : [];
  if (funds.length === 0) {
    const f = w.buildings.find((x) => x.regionId === k.regionId && x.typeId === 'finance');
    if (f) addOwnerLevels(b, f.id, add);
    return;
  }
  const got = funds.map(([o, sh]) => ({ o, sh, n: Math.floor(add * sh + 1e-9) }));
  let left = add - got.reduce((a, x) => a + x.n, 0);
  for (const x of [...got].sort((a, c) => c.sh - a.sh || a.o.id - c.o.id)) { if (left <= 0) break; x.n += 1; left -= 1; }
  for (const x of got) if (x.n > 0) addOwnerLevels(b, x.o.id, x.n);
  // 정산: 낸 돈 − 가진 레벨 몫. 음수인 쪽이 내고, 양수인 쪽이 받는다 (받는 쪽 비율대로)
  const diff = got.map((x) => ({ o: x.o, d: k.spent * x.sh - (k.spent * x.n) / add }));
  let pot = 0;
  for (const x of diff) if (x.d < 0) {
    const owe = -x.d;
    const pay = TUNE.settleCap ? Math.min(owe, Math.max(0, x.o.cash ?? 0)) : owe;
    // 진단용 흐름 (sim 은 읽지 않는다, cli/settlediag.ts): 낼 돈, 그중 금고에 없던 돈, 횟수, settleCap 으로 못 낸 돈
    flow(`settle.${x.o.typeId}`, owe); flow(`settleShort.${x.o.typeId}`, Math.max(0, owe - Math.max(0, x.o.cash ?? 0))); flow('settleN', 1);
    if (pay < owe) flow(`settleCap.${x.o.typeId}`, owe - pay);
    x.o.cash = (x.o.cash ?? 0) - pay; pot += pay;
  }
  const takers = diff.filter((x) => x.d > 0);
  const want = takers.reduce((a, x) => a + x.d, 0);
  // 마지막으로 받는 쪽이 남은 몫을 받아 받은 돈의 합이 낸 돈과 같다
  let rest = pot;
  takers.forEach((x, i) => { const get = i === takers.length - 1 ? rest : (pot * x.d) / want; x.o.cash = (x.o.cash ?? 0) + get; rest -= get; });
  if (takers.length === 0 && pot > 0) funds[0][0].cash = (funds[0][0].cash ?? 0) + pot;
}

/**
 * 민영화: 왕실 건물 b 의 1레벨을 소유 건물 buyer 가 price 에 산다. 값은 국고로 가고, 레벨은 같은 지역·같은 종류의 민간 건물로 옮겨 buyer 의 것이 된다
 * (민간 건물이 없으면 새로 생긴다. 숙련도·자재는 왕실 건물 것을 따른다)
 */
export function privatizeLevel(w: World, b: Building, buyer: Building, price: number) {
  const gov = companyById(w, b.companyId);
  const k = gov ? kingdomById(w, gov.kingdomId) : undefined;
  const firm = k ? companyById(w, k.privateIds[0]) : undefined;
  if (!gov || !firm || b.level < 1) return;
  buyer.cash = (buyer.cash ?? 0) - price;
  flow(`priv.${buyer.typeId}`, price);
  gov.cash += price; gov.ledger.investment += price;
  let p = ownBuildingAt(w, firm.id, b.regionId, b.typeId, b.methodId);
  if (p) {
    const q = p;
    const old = q.materials ?? materialsPerLevel(w, undefined, q.typeId), mats = b.materials ?? materialsPerLevel(w, undefined, b.typeId);
    q.materials = Object.fromEntries(GOOD_IDS.filter((g) => (old[g] ?? 0) + (mats[g] ?? 0) > 0)
      .map((g) => [g, ((old[g] ?? 0) * q.level + (mats[g] ?? 0)) / (q.level + 1)]));
    q.exp = (q.exp * q.level + b.exp) / (q.level + 1);
    q.level += 1;
  } else {
    p = newBuilding(w.nextId++, b.typeId, b.regionId, firm.id, b.methodId, 1, false);
    p.exp = b.exp;
    if (b.materials) p.materials = { ...b.materials };
    p.regionalBonus = b.regionalBonus;
    w.buildings.push(p);
  }
  addOwnerLevels(p, buyer.id, 1);
  b.level -= 1;
  if (k) { const starts = (k.startsMonth ??= {}); starts[`${b.typeId}|v`] = (starts[`${b.typeId}|v`] ?? 0) + 1; }
  if (b.shrinking) b.shrinking = Math.min(b.shrinking, b.level);
  const rname = regionById(w, b.regionId).name;
  logEvent(w, gov.id, `${rname} ${BUILDING_BY_ID[b.typeId].name} 1레벨 민영화 (ƒ${Math.round(price)})`,
    { regionId: b.regionId, buildingId: p.id, en: `${regionNameEn(b.regionId)} ${buildingNameEn(b.typeId)}: one level privatised (ƒ${Math.round(price)})` });
  if (b.level <= 0) removeBuilding(w, b);
}
