import type { ConstructionActivity } from './constructionActivity';
import type { Command, HistoryPoint, World } from '@econ/sim';

/** 명령 오류 (영어 문장이 있으면 영어 화면에서 쓴다) */
export interface WorkerError {
  text: string;
  textEn?: string;
}

/** 메인 스레드 → 시뮬레이션 워커 */
export type ToWorker =
  | { type: 'tradeLinks'; links: { destinations: number[]; port: boolean; island?: number }[] }
  | { type: 'new'; seed: number }
  | { type: 'load'; world: unknown; manual?: boolean; dayProgress?: number; requireResearch?: boolean }
  | { type: 'speed'; ticksPerSecond: number }
  | { type: 'command'; cmd: Command }
  | { type: 'stepOnce' }
  | { type: 'save'; includeClock?: boolean };

/** 시뮬레이션 워커 → 메인 스레드. 히스토리는 새로 생긴 점만 보낸다 */
export type FromWorker =
  | { type: 'researchRequired' }
  | {
      type: 'state';
      householdAverages?: import('./householdAverages').HouseholdAverages;
      constructionActivity: ConstructionActivity | null;
      world: World;
      history: HistoryPoint[];
      resetHistory: boolean;
      errors: WorkerError[];
      hour: number;
    }
  | { type: 'hour'; hour: number }
  | { type: 'loadResult'; ok: boolean; manual: boolean }
  | { type: 'saved'; json: string; dayProgress?: number };
