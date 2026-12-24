import { BUILDING_TYPES, GOODS, INDUSTRIES, NEEDS, TECHS, TUNE } from '../data';
import type { World } from '../types';
import golden from '../../golden.json';

/**
 * 규칙 식별. 플레이어에게 보이지 않는 rulesHash 는 재생·공유의 '일치' 판정에만 쓰고, RULES_REV 는 플레이어에게 보이는 규칙 판 라벨이다.
 * - rulesHash: 규칙 표(TUNE·건물·상품·기술·산업·필요)를 키 정렬 JSON 으로 만든 해시. sweep·worldtune 이 표를 고치므로 부를 때마다 계산한다.
 *   식·AI 판단 같은 코드 변경은 안 잡힌다 (골든 이력 cli/golden.ts 가 맡는다).
 * - RULES_REV: 골든 이력(golden.json, 덧붙이기만 한다)의 길이. premerge 의 npm run golden:update 가 골든 해시가 바뀌었을 때만 늘린다.
 * 브라우저 워커에서도 돌므로 node:crypto 를 쓰지 않는다.
 */

export interface GoldenEntry { hash: string; date: string; commit: string }
const GOLDEN_HISTORY: readonly GoldenEntry[] = golden as GoldenEntry[];
export const RULES_REV = GOLDEN_HISTORY.length;

/** 키를 정렬한 JSON (undefined 칸은 빠진다) */
function sortedJson(v: unknown): string {
  return JSON.stringify(v, (_k, x: unknown) => {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
    const o = x as Record<string, unknown>;
    return Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
  });
}

/** 문자열 → 16자리 16진수 (32비트 해시 둘: FNV-1a 와 다른 곱수의 변형) */
function hash64(s: string): string {
  let a = 0x811c9dc5, b = 0x9747b28c;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995);
    b ^= b >>> 15;
  }
  a = Math.imul(a ^ (a >>> 16), 0x85ebca6b); a ^= a >>> 13;
  b = Math.imul(b ^ (b >>> 16), 0xc2b2ae35); b ^= b >>> 16;
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}

/** 지금 규칙 표의 해시 */
export function rulesHash(): string {
  return hash64(sortedJson({ TUNE, BUILDING_TYPES, GOODS, TECHS, INDUSTRIES, NEEDS }));
}

/** 새 세계에 지금 규칙 판·해시를 단다 (index.ts createWorld) */
export function stampRules(w: World): World {
  w.config.rulesRev = RULES_REV;
  w.config.rulesHash = rulesHash();
  return w;
}
