// 소유 레벨, 지분과 임금 몫
import { ABS_LIMITS, BUILDING_BY_ID, TUNE, TRADING_POST } from './data';
import { OWNERS, SKILLS } from './types';
import type { Building, PopClass, Skill, World } from './types';
import { isSubsistence } from './economy';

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
