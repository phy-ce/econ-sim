import { BUILDING_BY_ID, buildingTier, buildPointsOf, DEPOSIT_NAMES, DEPOSIT_NAMES_EN, GOODS, GOOD_IDS, LAND_NAMES, SKILL_DEFS, TECH_BY_ID, TRADING_POST, TUNE, tradeEscrowPerLevel } from './data';
import { availableMethods, freeLevels, ownBuildingAt, companyById, emptyJobs, isGovernment, knowsTech, logEvent, regionById, sellsShares } from './economy';
import { constructionEstimate, hasBuilder } from './construction';
import { depositFree, landFree } from './land';
import { applyStateWages } from './finance';
import { chooseFunders } from './owners';
import { kingdomById, toTreasury } from './kingdoms';
import { buildingNameEn, landNameEn, regionNameEn, techNameEn } from './i18n';
import { round2 } from './rng';
import { validAllocation, validBand } from './allocation';
import { writePool } from './round';
import { BUDGET_ITEMS, BUDGET_STEPS, DEFAULT_ALLOCATION, DEFAULT_PRICE_BAND, INVEST_LAWS, TAX_LAWS, WELFARE_LAWS } from './types';
import { lawSteer, lawUnlocked, startLawChange } from './policy';
import type { Building, Command, Company, Construction, Kingdom, World } from './types';

/** 명령 오류: 한국어 문장과 같은 내용의 영어 문장 */
export interface CommandError { text: string; textEn: string }
const fail = (text: string, textEn: string): CommandError => ({ text, textEn });
const autoError = () => fail('자동으로 관리되는 시설입니다.', 'This facility is managed automatically.');
const notOwned = () => fail('소유한 건물이 아닙니다.', 'You do not own that building.');
const noProject = () => fail('해당 공사가 없습니다.', 'No such project.');
const crownWageError = () => fail('왕실의 생산 건물 임금은 시장 임금입니다.', 'Crown production wages follow the market.');
const overLevels = (w: World, b: Building) => fail(`이미 건 승급과 철거를 빼면 ${freeLevels(w, b)}레벨까지 할 수 있습니다.`, `Only ${freeLevels(w, b)} levels are free of other upgrades and demolitions.`);

export const MAX_CONCURRENT_CONSTRUCTIONS = 40;
/** 공사 하나의 최대 레벨 (1레벨이 일꾼 500명이 되어 1,000명 시절 50의 두 배) */
export const MAX_LEVELS_PER_PROJECT = 100;

/** 명령을 검증하고 적용한다. 플레이어와 AI 모두 이 경로만 거친다. 틱 안(AI)에서 쓴다 */
export function applyCommand(w: World, actor: number, cmd: Command): string | null {
  return runCommand(w, actor, cmd)?.text ?? null;
}

/**
 * 틱 밖에서 넣는 명령 (applyCommand 와 같은 검증·적용): 화면이 틱 사이에 바로 넣는 명령과 step 의 명령 목록이 이 길을 쓴다.
 * 적용하면 화면 표시용 사본(투자 풀)을 다시 쓴다 (round.ts writePool)
 */
export function applyCommandMsg(w: World, actor: number, cmd: Command): CommandError | null {
  const err = runCommand(w, actor, cmd);
  if (!err) writePool(w);
  return err;
}

// Internal only. A player command cannot select another building's vault.
export function orderFreightFacility(w: World, postId: number, typeId: 'harbor' | 'railway',
  methodId = BUILDING_BY_ID[typeId].methods[0].id, upgradeId?: number) {
  const post = w.buildings.find(b => b.id === postId);
  if (!post || post.typeId !== TRADING_POST || !post.active || post.shrinking) return false;
  const firm = companyById(w, post.companyId);
  if (!firm || firm.state || firm.isPlayer || !w.config.atlasTiers) return false;
  const regionId = post.regionId;
  if (!regionById(w, regionId).tradeLinks || w.constructions.some(k =>
    k.funders?.[post.id] || (k.regionId === regionId && k.typeId === typeId))) return false;
  const dest = ownBuildingAt(w,firm.id,regionId,typeId,methodId);
  if (dest && dest.owners?.[post.id] !== dest.level) return false;
  if (upgradeId != null) {
    const b = w.buildings.find(x => x.id === upgradeId);
    if (!b || b.regionId !== regionId || b.companyId !== firm.id || b.typeId !== typeId ||
      b.owners?.[post.id] !== b.level || BUILDING_BY_ID[typeId].methods[buildingTier(typeId,b.methodId)]?.id !== methodId) return false;
  }
  const cost = constructionEstimate(w, firm, typeId).cost * (upgradeId == null ? 1 : .5);
  if (!Number.isFinite(cost) || cost <= 0 || (post.cash ?? 0) < cost / 10) return false;
  const sponsor = { [post.id]: cost };
  return !(upgradeId == null ? build(w, firm, { type: 'build', typeId, regionId, methodId }, sponsor)
    : upgradeBuilding(w, firm, { type: 'upgradeBuilding', buildingId: upgradeId, levels: 1 }, sponsor));
}

type Cmd<T extends Command['type']> = Extract<Command, { type: T }>;
type Result = CommandError | null;

/** 명령 종류마다 처리 함수 하나. 검증에 걸리면 오류를, 적용하면 null 을 돌려준다 */
function runCommand(w: World, actor: number, cmd: Command): Result {
  const company = companyById(w, actor);
  if (!company) return fail('존재하지 않는 회사입니다.', 'No such company.');
  switch (cmd.type) {
    case 'build': return build(w, company, cmd);
    case 'upgradeBuilding': return upgradeBuilding(w, company, cmd);
    case 'demolish': return demolish(w, company, cmd);
    case 'cancelDemolish': return cancelDemolish(w, company, cmd);
    case 'setMethod': return setMethod(w, company, cmd);
    case 'setActive': return setActive(w, company, cmd);
    case 'setPrivatize': return setPrivatize(w, company, cmd);
    // 화면 슬라이더를 지울 때까지 명령 이름만 남긴다
    case 'setUtilization': return fail('가동률은 건물이 공급과 수요를 보고 스스로 정합니다.', 'Buildings set their own utilisation from supply and demand.');
    case 'cancelConstruction': return cancelConstruction(w, company, cmd);
    case 'pauseConstruction': return pauseConstruction(w, company, cmd);
    case 'moveConstruction': return moveConstruction(w, company, cmd);
    case 'setWage': return setWage(company, cmd);
    case 'setWageOffset': return setWageOffset(company, cmd);
    case 'setResearch': return setResearch(company, cmd);
    case 'setBudget': return setBudget(w, actor, cmd);
    case 'setTaxLaw': return setTaxLaw(w, actor, cmd);
    case 'setInvestLaw': return setInvestLaw(w, actor, cmd);
    case 'setWelfareLaw': return setWelfareLaw(w, actor, cmd);
    case 'setImportRule':
    case 'setExportRule': return setTradeRule(w, actor, cmd);
    case 'setAllocationLaw': return setAllocationLaw(w, actor, cmd);
    case 'setPriceBand': return setPriceBand(w, actor, cmd);
    default: return fail('알 수 없는 명령입니다.', 'Unknown command.');
  }
}

const ownBuilding = (w: World, company: Company, id: number) => {
  const b = w.buildings.find((x) => x.id === id);
  return b && b.companyId === company.id ? b : undefined;
};
const ownProject = (w: World, company: Company, id: number) => w.constructions.find((x) => x.id === id && x.companyId === company.id);
/** actor 가 왕실인 왕국 (왕실이 아니면 undefined) */
const crownOf = (w: World, actor: number) => w.kingdoms.find((x) => x.governmentId === actor);

// ---------------------------------------------------------------- 공사 넣기

/** 넣을 공사 하나. target = 증설·승급·철거할 건물 (새 건물이면 null), kind 가 없으면 건설, sponsor = 공사비를 혼자 내는 무역회사의 약정 */
interface Job {
  regionId: number; typeId: string; methodId: string; target: number | null; levels?: number;
  kind?: 'upgrade' | 'demolition'; priority?: boolean; sponsor?: Record<number, number>;
}

/** 플레이어가 여러 레벨을 지으면 1레벨 공사를 그 수만큼 넣는다 (한 건씩 취소·순서 변경). 막히면 거기서 멈추고 넣은 공사는 둔다. AI 는 덩어리 공사 하나다 */
function startProjects(w: World, company: Company, job: Job): Result {
  const n = Math.floor(job.levels ?? 1);
  if (!company.isPlayer || !(n > 1) || n > MAX_LEVELS_PER_PROJECT) return startConstruction(w, company, job);
  const one = { ...job, levels: 1 };
  const first = startConstruction(w, company, one);
  for (let i = 1; i < n && !first; i++) if (startConstruction(w, company, one)) break;
  return first;
}

function startConstruction(w: World, company: Company, job: Job): Result {
  const { regionId, typeId, methodId, target, kind, sponsor } = job;
  const levels = Math.floor(job.levels === undefined ? 1 : job.levels);
  const blocked = siteError(w, company, job, levels);
  if (blocked) return blocked;
  const funding = fundProject(w, company, job, levels);
  if ('text' in funding) return funding;
  const { funders, escrow, escrowFrom } = funding;
  const project: Construction = {
    id: w.nextId++, companyId: company.id, regionId, typeId, methodId, targetBuildingId: target,
    points: 0, required: buildPointsOf(typeId) * levels * (kind === 'demolition' ? 0.2 : kind === 'upgrade' ? 0.5 : 1), spent: 0, ticksElapsed: 0,
    ...(levels > 1 ? { levels } : {}), ...(kind === 'upgrade' ? { upgrade: true } : {}), ...(kind === 'demolition' ? { demolition: true } : {}),
    ...(funders ? { funders } : {}), ...(escrow > 0 ? { escrow } : {}), ...(escrowFrom ? { escrowFrom } : {}),
  };
  // Keep active jobs and earlier sponsored facilities ahead of a new route.
  const before = sponsor ? w.constructions.findIndex(p => p.companyId === company.id && p.points === 0 &&
      !Object.keys(p.funders ?? {}).some(id => w.buildings.some(b => b.id === Number(id) && b.typeId === TRADING_POST)))
    : job.priority && company.isPlayer ? w.constructions.findIndex((p) => p.companyId === company.id) : -1;
  w.constructions.splice(before < 0 ? w.constructions.length : before, 0, project);
  if (!kind) recordStart(w, company, job, levels);
  return null;
}

/** 이 땅에 이 공사를 넣을 수 없는 이유 (넣을 수 있으면 null) */
function siteError(w: World, company: Company, { regionId, typeId, target, kind }: Job, levels: number): Result {
  if (!Number.isFinite(levels) || levels < 1 || levels > MAX_LEVELS_PER_PROJECT) return fail(`한 번에 1~${MAX_LEVELS_PER_PROJECT}레벨까지 지을 수 있습니다.`, `A project can build 1 to ${MAX_LEVELS_PER_PROJECT} levels.`);
  const def = BUILDING_BY_ID[typeId];
  const region = regionById(w, regionId);
  if (def.auto || (typeId === TRADING_POST && region.tradeLinks)) return autoError();
  if (typeId === 'harbor' && !region.tradeLinks?.port) return fail('항구 적합지에만 건설할 수 있습니다.', 'A suitable port site is required.');
  if (target != null && w.buildings.find((b) => b.id === target)?.shrinking) return fail('철거 중에는 같은 시설을 건설할 수 없습니다.', 'Wait for demolition to finish before building.');
  if (def.stateOnly && !company.state) return fail(`${def.name}은(는) 왕실만 지을 수 있습니다.`, `Only the crown can build a ${buildingNameEn(typeId).toLowerCase()}.`);
  if (region.kingdomId !== company.kingdomId) return fail(`${region.name}은(는) 다른 왕국의 땅이라 지을 수 없습니다.`, `${regionNameEn(regionId)} belongs to another kingdom, so you cannot build there.`);
  if (w.constructions.filter((k) => k.companyId === company.id).length >= MAX_CONCURRENT_CONSTRUCTIONS) {
    return fail(`동시 공사는 최대 ${MAX_CONCURRENT_CONSTRUCTIONS}건입니다.`, `At most ${MAX_CONCURRENT_CONSTRUCTIONS} projects can run at once.`);
  }
  if (!kind && def.land && landFree(w, regionId, def.land) < levels) {
    return fail(`${region.name}에 남은 ${LAND_NAMES[def.land]}가 ${levels === 1 ? '없습니다' : `${levels}칸이 안 됩니다`}.`, `${levels === 1 ? 'No' : `Fewer than ${levels} cells of`} free ${landNameEn(def.land).toLowerCase()} left in ${regionNameEn(regionId)}.`);
  }
  if (!kind && def.deposit && depositFree(w, regionId, def.deposit) < levels) {
    return fail(`${region.name}에 남은 ${DEPOSIT_NAMES[def.deposit]} 매장량이 ${levels === 1 ? '없습니다' : `${levels}레벨이 안 됩니다`}.`, `${levels === 1 ? 'No' : `Less than ${levels} levels of`} ${DEPOSIT_NAMES_EN[def.deposit].toLowerCase()} deposits left in ${regionNameEn(regionId)}.`);
  }
  if (!hasBuilder(w, company) && typeId !== 'builder') {
    return fail('건축사무소가 없습니다. 먼저 건축사무소를 지어야 다른 건물을 지을 수 있습니다.', 'You have no construction office. Build one first before building anything else.');
  }
  return null;
}

interface Funding { funders: Record<number, number> | null; escrow: number; escrowFrom: Record<number, number> | null }

/**
 * 공사비를 낼 곳을 정한다. 민간 공사는 저택·금융가 금고가 약정한다 (owners.ts chooseFunders). 왕실 공사는 국고가 다 내고 레벨도 다 갖는다.
 * 무역소는 공사비와 따로 레벨당 tradeEscrowPerLevel 을 착공할 때 내서 공사에 묶는다 (완공되면 금고 시작 돈). 민간이면 그 돈도 약정한 금고들이 약정 비율로 낸다
 */
function fundProject(w: World, company: Company, { regionId, typeId, sponsor }: Job, levels: number): Funding | CommandError {
  const escrowPer = typeId === TRADING_POST ? tradeEscrowPerLevel() : 0;
  const escrow = escrowPer * levels;
  if (sponsor) return { funders: sponsor, escrow, escrowFrom: null };
  if (company.state || company.isPlayer) {
    // 왕실·플레이어 민간 상회는 묶는 돈을 회사 현금에서 낸다
    if (escrow > 0) {
      if (company.cash < escrow) return fail('무역회사 금고에 넣을 돈이 모자랍니다.', 'Not enough cash to fund the trading post.');
      company.cash -= escrow;
    }
    return { funders: null, escrow, escrowFrom: null };
  }
  const cost = constructionEstimate(w, company, typeId).cost;
  const funders = chooseFunders(w, company.kingdomId, regionId, typeId, levels, cost + escrowPer, lawSteer(w, company.kingdomId));
  if (!funders) return fail('공사비를 낼 저택·금융가 금고가 모자랍니다.', 'The manors and financial districts lack the funds for this project.');
  if (!(escrow > 0)) return { funders, escrow, escrowFrom: null };
  // 약정액 중 묶는 돈의 몫을 지금 낸다 (마지막 금고가 남은 몫을 내서 합이 escrow 와 같다). 남은 약정이 공사비다
  const ids = Object.keys(funders).map(Number).sort((a, b) => a - b);
  const sum = ids.reduce((a, id) => a + funders[id], 0);
  const escrowFrom: Record<number, number> = {};
  let rest = escrow;
  ids.forEach((id, i) => {
    const pay = i === ids.length - 1 ? rest : (escrow * funders[id]) / sum;
    rest -= pay;
    const o = w.buildings.find((b) => b.id === id)!;
    o.cash = (o.cash ?? 0) - pay;
    escrowFrom[id] = pay;
    funders[id] -= pay;
  });
  return { funders, escrow, escrowFrom };
}

/** 착공 기록: 이달 착공 레벨과 소식 (증설은 소식에 남기지 않는다: 알림이 너무 많다, 2026-11-20 사용자) */
function recordStart(w: World, company: Company, { regionId, typeId, target }: Job, levels: number) {
  const starts = (kingdomById(w, company.kingdomId).startsMonth ??= {});
  const key = `${typeId}|${company.state ? 's' : 'p'}`;
  starts[key] = (starts[key] ?? 0) + levels;
  if (target != null) return;
  const lv = levels > 1 ? ` ${levels}레벨` : '', lvEn = levels > 1 ? ` (${levels} levels)` : '';
  logEvent(w, company.id, `${regionById(w, regionId).name} ${BUILDING_BY_ID[typeId].name}${lv} 건설 착공`,
    { regionId, en: `Construction started: ${buildingNameEn(typeId)} in ${regionNameEn(regionId)}${lvEn}` });
}

function build(w: World, company: Company, cmd: Cmd<'build'>, sponsor?: Record<number, number>): Result {
  const { regionId, typeId, levels, priority } = cmd;
  const t = BUILDING_BY_ID[typeId];
  if (!t) return fail('알 수 없는 건물입니다.', 'Unknown building.');
  if (t.auto) return autoError();
  if (!w.regions.some((r) => r.id === regionId)) return fail('알 수 없는 지역입니다.', 'Unknown region.');
  const usable = availableMethods(company, t.id);
  if (usable.length === 0) return fail(`${t.name}을 지으려면 먼저 기술을 연구해야 합니다.`, `Research the required technology before building a ${buildingNameEn(t.id).toLowerCase()}.`);
  const methodId = cmd.methodId ?? usable[0].id;
  if (!usable.some((m) => m.id === methodId)) return fail('아직 쓸 수 없는 생산 방식입니다.', 'That production method is not available yet.');
  const existing = ownBuildingAt(w, company.id, regionId, typeId, methodId);
  // 증설은 그 건물이 지금 쓰는 방식으로 짓는다 (atlasTiers 가 아니면 주문한 방식과 다를 수 있다)
  return startProjects(w, company, { regionId, typeId, methodId: existing?.methodId ?? methodId, target: existing?.id ?? null, levels, priority, sponsor });
}

function upgradeBuilding(w: World, company: Company, cmd: Cmd<'upgradeBuilding'>, sponsor?: Record<number, number>): Result {
  const b = ownBuilding(w, company, cmd.buildingId);
  if (!w.config.atlasTiers || !b || BUILDING_BY_ID[b.typeId].auto || b.typeId === TRADING_POST || !Number.isInteger(cmd.levels) || cmd.levels < 1)
    return fail('승급 수량과 시설을 확인하세요.', 'Invalid upgrade.');
  if (cmd.levels > freeLevels(w, b)) return overLevels(w, b);
  const next = BUILDING_BY_ID[b.typeId].methods[buildingTier(b.typeId, b.methodId)];
  if (!next || !knowsTech(company, next.tech)) return fail('다음 티어를 연구해야 합니다.', 'Research the next tier first.');
  return startConstruction(w, company, { regionId: b.regionId, typeId: b.typeId, methodId: next.id, target: b.id, levels: cmd.levels, kind: 'upgrade', priority: cmd.priority, sponsor });
}

function demolish(w: World, company: Company, cmd: Cmd<'demolish'>): Result {
  const b = ownBuilding(w, company, cmd.buildingId), atlas = w.config.atlasTiers;
  if (!b) return notOwned();
  if (BUILDING_BY_ID[b.typeId].auto) return autoError();
  if (!atlas && w.constructions.some((k) => k.targetBuildingId === b.id)) return fail('공사 중인 건물은 철거할 수 없습니다.', 'A building under construction cannot be demolished.');
  const n = Math.max(1, Math.floor(cmd.levels ?? 1));
  if (atlas && (!Number.isInteger(n) || n > freeLevels(w, b))) return overLevels(w, b);
  if (atlas && company.isPlayer) {
    if (b.typeId === TRADING_POST) return autoError();
    return startConstruction(w, company, { regionId: b.regionId, typeId: b.typeId, methodId: b.methodId, target: b.id, levels: n, kind: 'demolition', priority: cmd.priority });
  }
  b.shrinking = Math.min(b.level, (b.shrinking ?? 0) + n);
  return null;
}

function cancelDemolish(w: World, company: Company, cmd: Cmd<'cancelDemolish'>): Result {
  const b = ownBuilding(w, company, cmd.buildingId);
  if (!b) return notOwned();
  b.shrinking = 0;
  return null;
}

// ---------------------------------------------------------------- 넣은 공사

function cancelConstruction(w: World, company: Company, cmd: Cmd<'cancelConstruction'>): Result {
  const k = ownProject(w, company, cmd.constructionId);
  if (!k) return noProject();
  if (cmd.onlyIfUntouched && (k.spent !== 0 || k.points !== 0)) {
    return fail('공사에 투입이 발생했습니다. 취소를 다시 눌러 확인하세요.', 'Work has started. Press cancel again to confirm.');
  }
  // 약정만 하고 아직 안 낸 돈은 금고에 그대로 있다 (낸 돈은 돌려받지 못한다). 무역소 공사에 묶인 돈은 낸 곳으로 돌아간다
  w.constructions = w.constructions.filter((x) => x.id !== k.id);
  if (k.escrow) {
    if (k.escrowFrom) {
      for (const id of Object.keys(k.escrowFrom).map(Number).sort((a, b) => a - b)) {
        const o = w.buildings.find((b) => b.id === id);
        if (o) toTreasury(o, k.escrowFrom[id], 'tradeBack'); else w.fund += k.escrowFrom[id];
      }
    } else company.cash += k.escrow;
    k.escrow = 0;
  }
  const prog = Math.round((k.points / k.required) * 100), lost = Math.round(k.spent);
  logEvent(w, company.id, `${BUILDING_BY_ID[k.typeId].name} 공사 취소 (진행 ${prog}%, 들어간 비용 ƒ${lost} 손실)`,
    { kind: 'warn', regionId: k.regionId, en: `${buildingNameEn(k.typeId)} project cancelled (${prog}% done, ƒ${lost} spent and lost)` });
  return null;
}

function pauseConstruction(w: World, company: Company, cmd: Cmd<'pauseConstruction'>): Result {
  const k = ownProject(w, company, cmd.constructionId);
  if (!k) return noProject();
  k.paused = !!cmd.paused;
  return null;
}

function moveConstruction(w: World, company: Company, cmd: Cmd<'moveConstruction'>): Result {
  const mine = w.constructions.filter((x) => x.companyId === company.id);
  const from = mine.findIndex((x) => x.id === cmd.constructionId);
  if (from < 0) return noProject();
  if (!Number.isFinite(cmd.index)) return fail('잘못된 순서입니다.', 'Invalid position.');
  const [k] = mine.splice(from, 1);
  mine.splice(Math.max(0, Math.min(mine.length, Math.round(cmd.index))), 0, k);
  let i = 0;
  w.constructions = w.constructions.map((x) => (x.companyId === company.id ? mine[i++] : x));
  return null;
}

// ---------------------------------------------------------------- 건물 설정

/** 방식 바꾸기. atlasTiers 세계에서는 방식이 곧 티어라 승급 공사로 보낸다 */
function setMethod(w: World, company: Company, cmd: Cmd<'setMethod'>): Result {
  if (w.config.atlasTiers && company.isPlayer) return fail('시설 승급을 이용하세요.', 'Use facility upgrades.');
  const b = ownBuilding(w, company, cmd.buildingId);
  if (!b) return notOwned();
  if (BUILDING_BY_ID[b.typeId].auto) return autoError();
  const method = BUILDING_BY_ID[b.typeId].methods.find((m) => m.id === cmd.methodId);
  if (!method) return fail('이 건물에서 쓸 수 없는 생산 방식입니다.', 'That production method does not belong to this building.');
  if (!knowsTech(company, method.tech)) return fail(`'${TECH_BY_ID[method.tech!].name}' 기술이 필요합니다.`, `Requires the '${techNameEn(method.tech!)}' technology.`);
  if (b.methodId === cmd.methodId) return null;
  if (w.config.atlasTiers) {
    if (b.typeId === TRADING_POST) return autoError();
    const up = buildingTier(b.typeId, cmd.methodId) - buildingTier(b.typeId, b.methodId);
    if (up < 0) return fail('하위 티어로 변경할 수 없습니다.', 'Cannot downgrade a facility.');
    if (up > 0) return upgradeBuilding(w, company, { type: 'upgradeBuilding', buildingId: b.id, levels: 1 });
  }
  b.methodId = cmd.methodId;
  b.exp *= 0.5;
  b.lastSwitchTick = w.tick;
  return null;
}

function setActive(w: World, company: Company, cmd: Cmd<'setActive'>): Result {
  const b = ownBuilding(w, company, cmd.buildingId);
  if (!b) return notOwned();
  if (BUILDING_BY_ID[b.typeId].auto) return autoError();
  if (company.state && isGovernment(b.typeId) && !cmd.active) return fail('정부 건물은 늘 다 가동합니다.', 'Government buildings always run at full capacity.');
  b.active = cmd.active;
  return null;
}

function setPrivatize(w: World, company: Company, cmd: Cmd<'setPrivatize'>): Result {
  const b = ownBuilding(w, company, cmd.buildingId);
  if (!b) return notOwned();
  if (!company.state) return fail('왕실 건물만 민영화할 수 있습니다.', 'Only royal buildings can be privatised.');
  if (!sellsShares(b.typeId)) return fail('행정청, 학교, 무역회사는 민영화할 수 없습니다.', 'Administrations, schools and trading companies cannot be privatised.');
  if (cmd.on) b.privatize = true; else delete b.privatize;
  return null;
}

// ---------------------------------------------------------------- 회사: 임금, 연구

/** 회사 임금표(생산 건물). 왕실도 생산 건물 임금은 이것으로 정한다. 왕실 정부 건물은 국영 임금(정책 단계 'wages')이다 */
function setWage(company: Company, cmd: Cmd<'setWage'>): Result {
  if (company.state && company.isPlayer) return crownWageError();
  const base = SKILL_DEFS[cmd.skill]?.baseWage;
  if (!base || !Number.isFinite(cmd.wage)) return fail('잘못된 임금입니다.', 'Invalid wage.');
  company.wages[cmd.skill] = round2(Math.min(base * 10, Math.max(base * 0.1, cmd.wage)));
  if (company.wageOffset) company.wageOffset = null;
  return null;
}

function setWageOffset(company: Company, cmd: Cmd<'setWageOffset'>): Result {
  if (company.state && company.isPlayer) return crownWageError();
  if (!SKILL_DEFS[cmd.skill] || !Number.isFinite(cmd.offset)) return fail('잘못된 임금 비율입니다.', 'Invalid wage ratio.');
  if (!company.wageOffset) company.wageOffset = emptyJobs();
  company.wageOffset[cmd.skill] = Math.min(1, Math.max(-0.5, cmd.offset));
  return null;
}

function setResearch({ research }: Company, cmd: Cmd<'setResearch'>): Result {
  if (cmd.techId === null) { research.current = null; return null; }
  const tech = TECH_BY_ID[cmd.techId];
  if (!tech) return fail('알 수 없는 기술입니다.', 'Unknown technology.');
  if (research.known.includes(tech.id)) return fail('이미 연구한 기술입니다.', 'Already researched.');
  const missing = tech.requires.filter((r) => !research.known.includes(r));
  if (missing.length) return fail(`먼저 ${missing.map((r) => TECH_BY_ID[r].name).join(', ')}을(를) 연구해야 합니다.`, `Research ${missing.map(techNameEn).join(', ')} first.`);
  research.current = tech.id;
  return null;
}

// ---------------------------------------------------------------- 왕국 정책과 법

function setBudget(w: World, actor: number, cmd: Cmd<'setBudget'>): Result {
  const k = crownOf(w, actor);
  if (!k) return fail('왕실만 정책 단계를 정할 수 있습니다.', 'Only a royal house can set policy levels.');
  if (!Number.isInteger(cmd.value) || cmd.value < 1 || cmd.value > BUDGET_STEPS || !BUDGET_ITEMS.includes(cmd.item)) return fail('정책 단계는 1~5입니다.', 'Policy level must be 1 to 5.');
  k.budget[cmd.item] = cmd.value;
  if (cmd.item === 'wages') applyStateWages(w, k);
  return null;
}

function setTaxLaw(w: World, actor: number, { law }: Cmd<'setTaxLaw'>): Result {
  const k = crownOf(w, actor);
  if (!k) return fail('왕실만 세법을 정할 수 있습니다.', 'Only a royal house can set the tax law.');
  if (!TAX_LAWS.includes(law)) return fail('잘못된 세법입니다.', 'Invalid tax law.');
  if (!lawUnlocked(w, k, law)) return fail('그 세법은 아직 기술로 열리지 않았습니다.', 'That tax law is not unlocked by research yet.');
  if (!startLawChange(w, k, 'tax', law)) return fail('금융가 자산 비율이 모자라 그 세법을 고를 수 없습니다.', 'The financial share is too low for that tax law.');
  return null;
}

function setInvestLaw(w: World, actor: number, { law }: Cmd<'setInvestLaw'>): Result {
  const k = crownOf(w, actor);
  if (!k) return fail('왕실만 투자법을 정할 수 있습니다.', 'Only a royal house can set the investment law.');
  if (!INVEST_LAWS.includes(law)) return fail('잘못된 투자법입니다.', 'Invalid investment law.');
  if (!lawUnlocked(w, k, law)) return fail('그 투자법은 아직 기술로 열리지 않았습니다.', 'That investment law is not unlocked by research yet.');
  if (!startLawChange(w, k, 'invest', law)) return fail('금융가 자산 비율이 모자라 그 투자법을 고를 수 없습니다.', 'The financial share is too low for that investment law.');
  return null;
}

function setWelfareLaw(w: World, actor: number, { law }: Cmd<'setWelfareLaw'>): Result {
  const k = crownOf(w, actor);
  if (!k) return fail('왕실만 복지법을 정할 수 있습니다.', 'Only a royal house can set the welfare law.');
  if (!WELFARE_LAWS.includes(law)) return fail('잘못된 복지법입니다.', 'Invalid welfare law.');
  startLawChange(w, k, 'welfare', law);
  return null;
}

/** 상품·상대국마다의 관세와 금수. 상대국 0 은 모든 나라에 쓰는 기본 수입 규칙이다. rule 이 null 이면 지운다 */
function setTradeRule(w: World, actor: number, cmd: Cmd<'setImportRule' | 'setExportRule'>): Result {
  const k = crownOf(w, actor), { good, rule } = cmd;
  const partner = cmd.type === 'setExportRule' ? cmd.destination : cmd.origin;
  if (!k) return fail('왕실만 수출입 정책을 정할 수 있습니다.', 'Only the Crown may set trade rules.');
  if (!GOOD_IDS.includes(good) || GOODS[good].perishable || partner === k.id || (partner !== 0 && !w.kingdoms.some((other) => other.id === partner)))
    return fail('교역 가능한 상품과 상대국을 선택하세요.', 'Invalid product or trading partner.');
  if (rule !== null && (!rule || typeof rule.blocked !== 'boolean' || !Number.isInteger(rule.percent) || rule.percent < 0 || rule.percent > 100))
    return fail('관세율은 0~100%로 설정하세요.', 'Choose a tariff from 0 to 100%.');
  if (cmd.type === 'setExportRule') {
    if (rule) ((k.exportRules ??= {})[partner] ??= {})[good] = { rate: rule.percent / 100, blocked: rule.blocked };
    else if (k.exportRules?.[partner]) delete k.exportRules[partner][good];
  } else if (partner === 0) {
    if (rule) {
      k.tariff[good] = rule.percent / 100;
      (k.importBans ??= {})[good] = rule.blocked;
    } else {
      delete k.tariff[good];
      if (k.importBans) delete k.importBans[good];
    }
  } else {
    const rules = ((k.partnerImports ??= {})[partner] ??= {});
    if (rule) rules[good] = { rate: rule.percent / 100, blocked: rule.blocked };
    else delete rules[good];
  }
  return null;
}

/** 바뀌던 법을 지금 값으로 되돌리면 그 변경을 취소한다 */
function cancelLawChange(k: Kingdom, law: 'allocation' | 'priceBand') {
  if (!k.lawChange) return;
  delete k.lawChange[law];
  if (!Object.keys(k.lawChange).length) delete k.lawChange;
}

function setAllocationLaw(w: World, actor: number, { law }: Cmd<'setAllocationLaw'>): Result {
  const k = crownOf(w, actor);
  if (!k) return fail('왕실만 배분법을 정할 수 있습니다.', 'Only the Crown can set distribution law.');
  if (!validAllocation(law)) return fail('배분율이 잘못되었습니다.', 'Invalid household share.');
  const { share } = law;
  if (share === (k.allocationLaw ?? DEFAULT_ALLOCATION).share) cancelLawChange(k, 'allocation');
  else (k.lawChange ??= {}).allocation = { to: { share }, startTick: w.tick, endTick: w.tick + TUNE.lawDays };
  return null;
}

function setPriceBand(w: World, actor: number, { band }: Cmd<'setPriceBand'>): Result {
  const k = crownOf(w, actor);
  if (!k) return fail('왕실만 가격 변동폭법을 정할 수 있습니다.', 'Only the Crown can set the price band.');
  if (!validBand(band)) return fail('가격 변동폭이 잘못되었습니다.', 'Invalid price band.');
  if (band === (k.priceBand ?? DEFAULT_PRICE_BAND)) cancelLawChange(k, 'priceBand');
  else (k.lawChange ??= {}).priceBand = { to: band, startTick: w.tick, endTick: w.tick + TUNE.lawDays };
  return null;
}
