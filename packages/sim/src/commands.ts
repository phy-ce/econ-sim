import { BUILDING_BY_ID, buildPointsOf, DEPOSIT_NAMES, DEPOSIT_NAMES_EN, LAND_NAMES, SKILL_DEFS, TECH_BY_ID, TRADING_POST, TUNE, tradeEscrowPerLevel } from './data';
import { availableMethods, freeLevels, ownBuildingAt, companyById, emptyJobs, isGovernment, knowsTech, logEvent, regionById, sellsShares } from './economy';
import { constructionEstimate, hasBuilder } from './construction';
import { depositFree, landFree } from './land';
import { applyStateWages } from './finance';
import { chooseFunders } from './owners';
import { kingdomById, toTreasury } from './kingdoms';
import { buildingNameEn, landNameEn, regionNameEn, techNameEn } from './i18n';
import { round2 } from './rng';
import { validAllocation, validBand } from './allocation';
import { GOODS, GOOD_IDS, buildingTier } from './data';
import { DEFAULT_ALLOCATION, DEFAULT_PRICE_BAND } from './types';
import { writePool } from './round';
import { BUDGET_ITEMS, BUDGET_STEPS, INVEST_LAWS, TAX_LAWS, WELFARE_LAWS } from './types';
import { lawSteer, lawUnlocked, startLawChange } from './policy';
import type { Building, Command, World } from './types';

/** 명령 오류: 한국어 문장과 같은 내용의 영어 문장 */
export interface CommandError { text: string; textEn: string }
const fail = (text: string, textEn: string): CommandError => ({ text, textEn });
const govRunError = () => fail('정부 건물은 늘 다 가동합니다.', 'Government buildings always run at full capacity.');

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
  const cmd: Command = upgradeId == null ? {type:'build', typeId, regionId, methodId}
    : {type:'upgradeBuilding', buildingId:upgradeId, levels:1};
  return !runCommand(w, firm.id, cmd, { [post.id]: cost });
}

function runCommand(w: World, actor: number, cmd: Command, sponsor?: Record<number, number>): CommandError | null {
  const company = companyById(w, actor);
  if (!company) return fail('존재하지 않는 회사입니다.', 'No such company.');

  const ownBuilding = (id: number) => {
    const b = w.buildings.find((x) => x.id === id);
    return b && b.companyId === actor ? b : undefined;
  };
  const overLevels = (b: Building) => fail(`이미 건 승급과 철거를 빼면 ${freeLevels(w, b)}레벨까지 할 수 있습니다.`, `Only ${freeLevels(w, b)} levels are free of other upgrades and demolitions.`);
  const autoError = () => fail('자동으로 관리되는 시설입니다.', 'This facility is managed automatically.');

  // 플레이어가 여러 레벨을 지으면 1레벨 공사를 그 수만큼 넣는다 (한 건씩 취소·순서 변경). 막히면 거기서 멈추고 넣은 공사는 둔다. AI 는 덩어리 공사 하나다
  const startProjects = (regionId: number, typeId: string, methodId: string, targetBuildingId: number | null, levels = 1) => {
    const n = Math.floor(levels);
    if (!company.isPlayer || !(n > 1) || n > MAX_LEVELS_PER_PROJECT) return startConstruction(regionId, typeId, methodId, targetBuildingId, levels);
    const first = startConstruction(regionId, typeId, methodId, targetBuildingId, 1);
    for (let i = 1; i < n && !first; i++) if (startConstruction(regionId, typeId, methodId, targetBuildingId, 1)) break;
    return first;
  };
  const startConstruction = (regionId: number, typeId: string, methodId: string, targetBuildingId: number | null, levelsIn = 1, upgrade = false, demolition = false) => {
    const levels = Math.floor(levelsIn);
    if (!Number.isFinite(levels) || levels < 1 || levels > MAX_LEVELS_PER_PROJECT) return fail(`한 번에 1~${MAX_LEVELS_PER_PROJECT}레벨까지 지을 수 있습니다.`, `A project can build 1 to ${MAX_LEVELS_PER_PROJECT} levels.`);
    const def = BUILDING_BY_ID[typeId];
    const region = regionById(w, regionId);
    if (def.auto || (typeId === TRADING_POST && region.tradeLinks)) return autoError();
    if (typeId === 'harbor' && !region.tradeLinks?.port) return fail('항구 적합지에만 건설할 수 있습니다.', 'A suitable port site is required.');
    if (targetBuildingId != null && w.buildings.find((b) => b.id === targetBuildingId)?.shrinking) return fail('철거 중에는 같은 시설을 건설할 수 없습니다.', 'Wait for demolition to finish before building.');
    if (def.stateOnly && !company.state) return fail(`${def.name}은(는) 왕실만 지을 수 있습니다.`, `Only the crown can build a ${buildingNameEn(typeId).toLowerCase()}.`);
    if (region.kingdomId !== company.kingdomId) return fail(`${region.name}은(는) 다른 왕국의 땅이라 지을 수 없습니다.`, `${regionNameEn(regionId)} belongs to another kingdom, so you cannot build there.`);
    if (w.constructions.filter((k) => k.companyId === actor).length >= MAX_CONCURRENT_CONSTRUCTIONS) {
      return fail(`동시 공사는 최대 ${MAX_CONCURRENT_CONSTRUCTIONS}건입니다.`, `At most ${MAX_CONCURRENT_CONSTRUCTIONS} projects can run at once.`);
    }
    if (!upgrade && !demolition && def.land && landFree(w, regionId, def.land) < levels) {
      return fail(`${region.name}에 남은 ${LAND_NAMES[def.land]}가 ${levels === 1 ? '없습니다' : `${levels}칸이 안 됩니다`}.`, `${levels === 1 ? 'No' : `Fewer than ${levels} cells of`} free ${landNameEn(def.land).toLowerCase()} left in ${regionNameEn(regionId)}.`);
    }
    if (!upgrade && !demolition && def.deposit && depositFree(w, regionId, def.deposit) < levels) {
      return fail(`${region.name}에 남은 ${DEPOSIT_NAMES[def.deposit]} 매장량이 ${levels === 1 ? '없습니다' : `${levels}레벨이 안 됩니다`}.`, `${levels === 1 ? 'No' : `Less than ${levels} levels of`} ${DEPOSIT_NAMES_EN[def.deposit].toLowerCase()} deposits left in ${regionNameEn(regionId)}.`);
    }
    if (!hasBuilder(w, company) && typeId !== 'builder') {
      return fail('건축사무소가 없습니다. 먼저 건축사무소를 지어야 다른 건물을 지을 수 있습니다.', 'You have no construction office. Build one first before building anything else.');
    }
    // 민간 공사는 저택·금융가 금고가 공사비를 낸다 (owners.ts chooseFunders: 낼 곳과 약정액). 왕실 공사는 국고가 다 내고 레벨도 다 갖는다.
    // 무역소는 공사비와 따로 레벨당 tradeEscrowPerLevel 을 착공할 때 내서 공사에 묶는다 (완공되면 금고 시작 돈). 민간이면 그 돈도 약정한 금고들이 약정 비율로 낸다
    const escrowPer = typeId === TRADING_POST ? tradeEscrowPerLevel() : 0;
    const escrow = escrowPer * levels;
    let funders: Record<number, number> | null = null;
    let escrowFrom: Record<number, number> | null = null;
    if (sponsor) {
      funders = sponsor;
    } else if (!company.state && !company.isPlayer) {
      const cost = constructionEstimate(w, company, typeId).cost;
      funders = chooseFunders(w, company.kingdomId, regionId, typeId, levels, cost + escrowPer, lawSteer(w, company.kingdomId));
      if (!funders) return fail('공사비를 낼 저택·금융가 금고가 모자랍니다.', 'The manors and financial districts lack the funds for this project.');
      if (escrow > 0) {
        // 약정액 중 묶는 돈의 몫을 지금 낸다 (마지막 금고가 남은 몫을 내서 합이 escrow 와 같다). 남은 약정이 공사비다
        const ids = Object.keys(funders).map(Number).sort((a, b) => a - b);
        const sum = ids.reduce((a, id) => a + funders![id], 0);
        escrowFrom = {};
        let rest = escrow;
        ids.forEach((id, i) => {
          const pay = i === ids.length - 1 ? rest : (escrow * funders![id]) / sum;
          rest -= pay;
          const o = w.buildings.find((b) => b.id === id)!;
          o.cash = (o.cash ?? 0) - pay;
          escrowFrom![id] = pay;
          funders![id] -= pay;
        });
      }
    } else if (escrow > 0) {
      // 왕실·플레이어 민간 상회는 회사 현금에서 낸다
      if (company.cash < escrow) return fail('무역회사 금고에 넣을 돈이 모자랍니다.', 'Not enough cash to fund the trading post.');
      company.cash -= escrow;
    }
    w.constructions.push({
      id: w.nextId++, companyId: actor, regionId, typeId, methodId, targetBuildingId,
      points: 0, required: buildPointsOf(typeId) * levels * (demolition ? 0.2 : upgrade ? 0.5 : 1), spent: 0, ticksElapsed: 0, ...(levels > 1 ? { levels } : {}), ...(upgrade ? {upgrade:true} : {}), ...(demolition ? {demolition:true} : {}),
      ...(funders ? { funders } : {}), ...(escrow > 0 ? { escrow } : {}), ...(escrowFrom ? { escrowFrom } : {}),
    });
    if (sponsor) {
      // Keep active jobs and earlier sponsored facilities ahead of a new route.
      const job = w.constructions.pop()!;
      const first = w.constructions.findIndex(p => p.companyId === actor && p.points === 0 &&
        !Object.keys(p.funders ?? {}).some(id => w.buildings.some(b => b.id === Number(id) && b.typeId === TRADING_POST)));
      w.constructions.splice(first < 0 ? w.constructions.length : first, 0, job);
    } else if ("priority" in cmd && cmd.priority && company.isPlayer) {
      const job = w.constructions.pop()!;
      const first = w.constructions.findIndex(p=>p.companyId===actor);
      w.constructions.splice(first<0?w.constructions.length:first,0,job);
    }
    if (demolition || upgrade) return null;
    const starts = (kingdomById(w, company.kingdomId).startsMonth ??= {});
    const key = `${typeId}|${company.state ? 's' : 'p'}`;
    starts[key] = (starts[key] ?? 0) + levels;
    const lv = levels > 1 ? ` ${levels}레벨` : '', lvEn = levels > 1 ? ` (${levels} levels)` : '';
    // 증설 착공은 소식에 남기지 않는다 (알림이 너무 많다, 2026-11-20 사용자). 새 건물 착공만 남긴다
    if (targetBuildingId == null) logEvent(w, actor, `${region.name} ${def.name}${lv} 건설 착공`,
      { regionId, en: `Construction started: ${buildingNameEn(typeId)} in ${regionNameEn(regionId)}${lvEn}` });
    return null;
  };

  switch (cmd.type) {
    case 'build': {
      const t = BUILDING_BY_ID[cmd.typeId];
      if (!t) return fail('알 수 없는 건물입니다.', 'Unknown building.');
      if (t.auto) return autoError();
      if (!w.regions.some((r) => r.id === cmd.regionId)) return fail('알 수 없는 지역입니다.', 'Unknown region.');
      const usable = availableMethods(company, t.id);
      if (usable.length === 0) return fail(`${t.name}을 지으려면 먼저 기술을 연구해야 합니다.`, `Research the required technology before building a ${buildingNameEn(t.id).toLowerCase()}.`);
      const methodId = cmd.methodId ?? usable[0].id;
      if (!usable.some((m) => m.id === methodId)) return fail('아직 쓸 수 없는 생산 방식입니다.', 'That production method is not available yet.');
      const existing = ownBuildingAt(w, actor, cmd.regionId, cmd.typeId, methodId);
      if (existing) return startProjects(existing.regionId, existing.typeId, existing.methodId, existing.id, cmd.levels);
      return startProjects(cmd.regionId, cmd.typeId, methodId, null, cmd.levels);
    }
    case 'upgradeBuilding': {
      const b = ownBuilding(cmd.buildingId);
      if (!w.config.atlasTiers || !b || BUILDING_BY_ID[b.typeId].auto || b.typeId === TRADING_POST || !Number.isInteger(cmd.levels) || cmd.levels < 1)
        return fail('승급 수량과 시설을 확인하세요.', 'Invalid upgrade.');
      if (cmd.levels > freeLevels(w,b)) return overLevels(b);
      const next = BUILDING_BY_ID[b.typeId].methods[buildingTier(b.typeId,b.methodId)];
      if (!next || !knowsTech(company,next.tech)) return fail('다음 티어를 연구해야 합니다.', 'Research the next tier first.');
      return startConstruction(b.regionId,b.typeId,next.id,b.id,cmd.levels,true);
    }
    case 'setMethod': {
      if (w.config.atlasTiers && company.isPlayer) return fail('시설 승급을 이용하세요.', 'Use facility upgrades.');
      const b = ownBuilding(cmd.buildingId);
      if (!b) return fail('소유한 건물이 아닙니다.', 'You do not own that building.');
      if (BUILDING_BY_ID[b.typeId].auto) return autoError();
      const method = BUILDING_BY_ID[b.typeId].methods.find((m) => m.id === cmd.methodId);
      if (!method) return fail('이 건물에서 쓸 수 없는 생산 방식입니다.', 'That production method does not belong to this building.');
      if (!knowsTech(company, method.tech)) return fail(`'${TECH_BY_ID[method.tech!].name}' 기술이 필요합니다.`, `Requires the '${techNameEn(method.tech!)}' technology.`);
      if (b.methodId !== cmd.methodId) {
        if (w.config.atlasTiers) {
          if (b.typeId === TRADING_POST) return autoError();
          const oldTier = buildingTier(b.typeId,b.methodId), nextTier = buildingTier(b.typeId,cmd.methodId);
          if (nextTier < oldTier) return fail('하위 티어로 변경할 수 없습니다.', 'Cannot downgrade a facility.');
          if (nextTier > oldTier) return runCommand(w,actor,{type:'upgradeBuilding',buildingId:b.id,levels:1});
        }
        b.methodId = cmd.methodId;
        b.exp *= 0.5;
        b.lastSwitchTick = w.tick;
      }
      return null;
    }
    // 회사 임금표(생산 건물). 왕실도 생산 건물 임금은 이것으로 정한다. 왕실 정부 건물은 국영 임금(정책 단계 'wages')이다
    case 'setWage': {
      if (company.state && company.isPlayer) return fail('왕실의 생산 건물 임금은 시장 임금입니다.', 'Crown production wages follow the market.');
      const base = SKILL_DEFS[cmd.skill]?.baseWage;
      if (!base || !Number.isFinite(cmd.wage)) return fail('잘못된 임금입니다.', 'Invalid wage.');
      company.wages[cmd.skill] = round2(Math.min(base * 10, Math.max(base * 0.1, cmd.wage)));
      if (company.wageOffset) company.wageOffset = null;
      return null;
    }
    case 'setWageOffset': {
      if (company.state && company.isPlayer) return fail('왕실의 생산 건물 임금은 시장 임금입니다.', 'Crown production wages follow the market.');
      if (!SKILL_DEFS[cmd.skill] || !Number.isFinite(cmd.offset)) return fail('잘못된 임금 비율입니다.', 'Invalid wage ratio.');
      if (!company.wageOffset) company.wageOffset = emptyJobs();
      company.wageOffset[cmd.skill] = Math.min(1, Math.max(-0.5, cmd.offset));
      return null;
    }
    case 'setActive': {
      const b = ownBuilding(cmd.buildingId);
      if (!b) return fail('소유한 건물이 아닙니다.', 'You do not own that building.');
      if (BUILDING_BY_ID[b.typeId].auto) return autoError();
      if (company.state && isGovernment(b.typeId) && !cmd.active) return govRunError();
      b.active = cmd.active;
      return null;
    }
    // 화면 슬라이더를 지울 때까지 명령 이름만 남긴다
    case 'setUtilization':
      return fail('가동률은 건물이 공급과 수요를 보고 스스로 정합니다.', 'Buildings set their own utilisation from supply and demand.');
    case 'demolish': {
      const b = ownBuilding(cmd.buildingId);
      if (!b) return fail('소유한 건물이 아닙니다.', 'You do not own that building.');
      if (BUILDING_BY_ID[b.typeId].auto) return autoError();
      if (!w.config.atlasTiers && w.constructions.some((k) => k.targetBuildingId === b.id)) return fail('공사 중인 건물은 철거할 수 없습니다.', 'A building under construction cannot be demolished.');
      const n = Math.max(1, Math.floor(cmd.levels ?? 1));
      if (w.config.atlasTiers && (!Number.isInteger(n) || n > freeLevels(w,b))) return overLevels(b);
      if (w.config.atlasTiers && company.isPlayer) {
        if (b.typeId === TRADING_POST) return autoError();
        return startConstruction(b.regionId,b.typeId,b.methodId,b.id,n,false,true);
      }
      b.shrinking = Math.min(b.level, (b.shrinking ?? 0) + n);
      return null;
    }
    case 'cancelDemolish': {
      const b = ownBuilding(cmd.buildingId);
      if (!b) return fail('소유한 건물이 아닙니다.', 'You do not own that building.');
      b.shrinking = 0;
      return null;
    }
    case 'cancelConstruction': {
      const k = w.constructions.find((x) => x.id === cmd.constructionId && x.companyId === actor);
      if (!k) return fail('해당 공사가 없습니다.', 'No such project.');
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
      logEvent(w, actor, `${BUILDING_BY_ID[k.typeId].name} 공사 취소 (진행 ${prog}%, 들어간 비용 ƒ${lost} 손실)`,
        { kind: 'warn', regionId: k.regionId, en: `${buildingNameEn(k.typeId)} project cancelled (${prog}% done, ƒ${lost} spent and lost)` });
      return null;
    }
    case 'setResearch': {
      if (cmd.techId === null) { company.research.current = null; return null; }
      const tech = TECH_BY_ID[cmd.techId];
      if (!tech) return fail('알 수 없는 기술입니다.', 'Unknown technology.');
      if (company.research.known.includes(tech.id)) return fail('이미 연구한 기술입니다.', 'Already researched.');
      const missing = tech.requires.filter((r) => !company.research.known.includes(r));
      if (missing.length) return fail(`먼저 ${missing.map((r) => TECH_BY_ID[r].name).join(', ')}을(를) 연구해야 합니다.`, `Research ${missing.map(techNameEn).join(', ')} first.`);
      company.research.current = tech.id;
      return null;
    }
    case 'pauseConstruction': {
      const k = w.constructions.find((x) => x.id === cmd.constructionId && x.companyId === actor);
      if (!k) return fail('해당 공사가 없습니다.', 'No such project.');
      k.paused = !!cmd.paused;
      return null;
    }
    case 'moveConstruction': {
      const mine = w.constructions.filter((x) => x.companyId === actor);
      const from = mine.findIndex((x) => x.id === cmd.constructionId);
      if (from < 0) return fail('해당 공사가 없습니다.', 'No such project.');
      if (!Number.isFinite(cmd.index)) return fail('잘못된 순서입니다.', 'Invalid position.');
      const [k] = mine.splice(from, 1);
      mine.splice(Math.max(0, Math.min(mine.length, Math.round(cmd.index))), 0, k);
      let i = 0;
      w.constructions = w.constructions.map((x) => (x.companyId === actor ? mine[i++] : x));
      return null;
    }
    case 'setBudget': {
      const k = w.kingdoms.find((x) => x.governmentId === actor);
      if (!k) return fail('왕실만 정책 단계를 정할 수 있습니다.', 'Only a royal house can set policy levels.');
      if (!Number.isInteger(cmd.value) || cmd.value < 1 || cmd.value > BUDGET_STEPS || !BUDGET_ITEMS.includes(cmd.item)) return fail('정책 단계는 1~5입니다.', 'Policy level must be 1 to 5.');
      k.budget[cmd.item] = cmd.value;
      if (cmd.item === 'wages') applyStateWages(w, k);
      return null;
    }
    case 'setTaxLaw': {
      const k = w.kingdoms.find((x) => x.governmentId === actor);
      if (!k) return fail('왕실만 세법을 정할 수 있습니다.', 'Only a royal house can set the tax law.');
      if (!TAX_LAWS.includes(cmd.law)) return fail('잘못된 세법입니다.', 'Invalid tax law.');
      if (!lawUnlocked(w, k, cmd.law)) return fail('그 세법은 아직 기술로 열리지 않았습니다.', 'That tax law is not unlocked by research yet.');
      if (!startLawChange(w, k, 'tax', cmd.law)) return fail('금융가 자산 비율이 모자라 그 세법을 고를 수 없습니다.', 'The financial share is too low for that tax law.');
      return null;
    }
    case 'setInvestLaw': {
      const k = w.kingdoms.find((x) => x.governmentId === actor);
      if (!k) return fail('왕실만 투자법을 정할 수 있습니다.', 'Only a royal house can set the investment law.');
      if (!INVEST_LAWS.includes(cmd.law)) return fail('잘못된 투자법입니다.', 'Invalid investment law.');
      if (!lawUnlocked(w, k, cmd.law)) return fail('그 투자법은 아직 기술로 열리지 않았습니다.', 'That investment law is not unlocked by research yet.');
      if (!startLawChange(w, k, 'invest', cmd.law)) return fail('금융가 자산 비율이 모자라 그 투자법을 고를 수 없습니다.', 'The financial share is too low for that investment law.');
      return null;
    }
    case 'setImportRule':
    case 'setExportRule': {
      const k = w.kingdoms.find(x=>x.governmentId===actor);
      const {good,rule}=cmd;
      const partner=cmd.type==='setExportRule'?cmd.destination:cmd.origin;
      if (!k) return fail('왕실만 수출입 정책을 정할 수 있습니다.', 'Only the Crown may set trade rules.');
      if (!GOOD_IDS.includes(good) || GOODS[good].perishable || partner===k.id ||
          (partner!==0 && !w.kingdoms.some(other=>other.id===partner)))
        return fail('교역 가능한 상품과 상대국을 선택하세요.', 'Invalid product or trading partner.');
      if (rule!==null && (!rule || typeof rule.blocked!=='boolean' || !Number.isInteger(rule.percent) || rule.percent<0 || rule.percent>100))
        return fail('관세율은 0~100%로 설정하세요.', 'Choose a tariff from 0 to 100%.');
      if (cmd.type==='setExportRule') {
        if (rule) ((k.exportRules??={})[partner]??={})[good]={rate:rule.percent/100,blocked:rule.blocked};
        else if (k.exportRules?.[partner]) delete k.exportRules[partner][good];
      } else if (partner===0) {
        if (rule) {
          k.tariff[good]=rule.percent/100;
          (k.importBans??={})[good]=rule.blocked;
        } else {
          delete k.tariff[good];
          if (k.importBans) delete k.importBans[good];
        }
      } else {
        const rules=((k.partnerImports??={})[partner]??={});
        if (rule) rules[good]={rate:rule.percent/100,blocked:rule.blocked};
        else delete rules[good];
      }
      return null;
    }
    case 'setAllocationLaw': {
      const k = w.kingdoms.find((x) => x.governmentId === actor);
      if (!k) return fail('왕실만 배분법을 정할 수 있습니다.', 'Only the Crown can set distribution law.');
      if (!validAllocation(cmd.law)) return fail('배분율이 잘못되었습니다.', 'Invalid household share.');
      const { share } = cmd.law;
      const current = k.allocationLaw ?? DEFAULT_ALLOCATION;
      if (share === current.share) {
        if (k.lawChange) {
          delete k.lawChange.allocation;
          if (!Object.keys(k.lawChange).length) delete k.lawChange;
        }
      } else {
        (k.lawChange ??= {}).allocation = { to: { share }, startTick: w.tick, endTick: w.tick + TUNE.lawDays };
      }
      return null;
    }
    case 'setPriceBand': {
      const k = w.kingdoms.find((x) => x.governmentId === actor);
      if (!k) return fail('왕실만 가격 변동폭법을 정할 수 있습니다.', 'Only the Crown can set the price band.');
      if (!validBand(cmd.band)) return fail('가격 변동폭이 잘못되었습니다.', 'Invalid price band.');
      if (cmd.band === (k.priceBand ?? DEFAULT_PRICE_BAND)) {
        if (k.lawChange) {
          delete k.lawChange.priceBand;
          if (!Object.keys(k.lawChange).length) delete k.lawChange;
        }
      } else (k.lawChange ??= {}).priceBand = { to: cmd.band, startTick: w.tick, endTick: w.tick + TUNE.lawDays };
      return null;
    }
    case 'setWelfareLaw': {
      const k = w.kingdoms.find((x) => x.governmentId === actor);
      if (!k) return fail('왕실만 복지법을 정할 수 있습니다.', 'Only a royal house can set the welfare law.');
      if (!WELFARE_LAWS.includes(cmd.law)) return fail('잘못된 복지법입니다.', 'Invalid welfare law.');
      startLawChange(w, k, 'welfare', cmd.law);
      return null;
    }
    case 'setPrivatize': {
      const b = ownBuilding(cmd.buildingId);
      if (!b) return fail('소유한 건물이 아닙니다.', 'You do not own that building.');
      if (!company.state) return fail('왕실 건물만 민영화할 수 있습니다.', 'Only royal buildings can be privatised.');
      if (!sellsShares(b.typeId)) return fail('행정청, 학교, 무역회사는 민영화할 수 없습니다.', 'Administrations, schools and trading companies cannot be privatised.');
      if (cmd.on) b.privatize = true; else delete b.privatize;
      return null;
    }
    default:
      return fail('알 수 없는 명령입니다.', 'Unknown command.');
  }
}
