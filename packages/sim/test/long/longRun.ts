import { execSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect } from 'vitest';
import { TECHS, TECH_BY_ID, colonyPopulation, createWorld, moneyIdentity, step } from '../../src/index';
import { Collector } from '../../src/lab/metrics';
import type { LabRow } from '../../src/lab/metrics';
import { laborerFood, ownerCashLow, stateFlags } from '../helpers';

export const LONG_TIMEOUT = 600_000;

// 장기 20년 (시드마다 파일을 나눠 병렬로 돈다). 시험은 코드 문제만 판정하고, 경제 결과는 데이터로 남긴다 (2026-11-01 사용자).
//
// 판정: 20년을 예외 없이 끝낸다 / 연말 화폐 어긋남(|보존량 − 시작| ÷ 시작)의 최댓값과 끝 값 < 1e-9 / 매일 상태 값 범위 (helpers.ts stateFlags).
//   음수 건물 금고(무역소 포함)는 판정하지 않고 세어 콘솔·meta 에 낸다.
// 데이터: src/lab/metrics.ts Collector 의 해마다 왕국별·대륙(k: 'all') 줄을 저장소 루트 .tmp/test-data/long-<시드>.jsonl 에 쓴다
//   (git 무시, 실행마다 덮어씀. LONG_DATA_DIR 로 바꾸고 LONG_DATA=0 이면 끈다. 수집은 step 시간의 약 8%).
//   첫 줄은 {"meta": {test, seed, years, date, commit, dirty, tick, ownerCashNeg}}, 나머지는 cli/report.py 가 읽는 줄 (run = "long@<커밋>").
//   보기: cd packages/sim && python cli/report.py <id> ../../.tmp/test-data/long-1.jsonl ../../.tmp/test-data/long-2.jsonl
const DATA_DIR = process.env.LONG_DATA_DIR ?? fileURLToPath(new URL('../../../../.tmp/test-data/', import.meta.url));

function gitInfo(): { commit: string | null; dirty: boolean | null } {
  const cwd = fileURLToPath(new URL('.', import.meta.url));
  try {
    const commit = execSync('git rev-parse --short HEAD', { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const dirty = execSync('git status --porcelain -- packages/sim', { cwd: join(cwd, '../../../..'), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() !== '';
    return { commit, dirty };
  } catch { return { commit: null, dirty: null }; }
}

export function longRun(seed: number) {
  const YEARS = 20;
  const w = createWorld(seed, { withPlayer: false });
  const m0 = moneyIdentity(w);
  const git = gitInfo();
  const col = process.env.LONG_DATA === '0' ? null : new Collector(w, { run: `long@${git.commit ?? 'unknown'}`, seed, salt: 0 });
  const rows: LabRow[] = [];
  const bad: string[] = [];
  const flag = (msg: string) => { if (bad.length < 20) bad.push(`${w.tick}일 ${msg}`); };
  // 콘솔 요약용 (판정하지 않음)
  const top = Math.max(...TECHS.map((t) => t.cost));
  const share: Record<number, number> = {};
  let allTechs: number | null = null, tier4: number | null = null;
  let minFood = Infinity, sumFood = 0, n = 0;
  let worstDrift = 0, worstYear = 0;
  // 음수 건물 금고 (무역소 포함, 판정하지 않고 센다. 저택·금융가는 stateFlags 가 판정한다)
  const neg = { days: 0, first: null as number | null, low: null as ReturnType<typeof ownerCashLow> };
  try {
    for (let t = 1; t <= 360 * YEARS; t++) {
      step(w);
      stateFlags(w, flag);
      if (col) rows.push(...col.after(w));
      const low = ownerCashLow(w);
      if (low) { neg.days++; neg.first ??= w.tick; if (!neg.low || low.cash < neg.low.cash) neg.low = { ...low, cash: Math.round(low.cash) }; }
      if (t > 360 * 2 && t % 30 === 0) { const f = laborerFood(w); minFood = Math.min(minFood, f); sumFood += f; n++; }
      if (t % 360 !== 0) continue;
      const y = t / 360;
      const total = w.pops.reduce((a, p) => a + p.size, 0);
      share[y] = colonyPopulation(w, 'peasant') / total;
      const govs = w.companies.filter((c) => c.state);
      if (allTechs === null && govs.some((c) => c.research.known.length === TECHS.length)) allTechs = y;
      if (tier4 === null && govs.some((c) => c.research.known.some((id) => TECH_BY_ID[id].cost === top))) tier4 = y;
      const drift = Math.abs(moneyIdentity(w) - m0) / m0;
      if (!(drift <= worstDrift)) { worstDrift = drift; worstYear = y; }
    }
  } finally {
    // 중간에 예외가 나도 거기까지의 데이터를 남긴다
    const meta = { test: 'long', seed, years: YEARS, date: new Date().toISOString(), ...git, tick: w.tick, ownerCashNeg: neg };
    if (col) try {
      mkdirSync(DATA_DIR, { recursive: true });
      writeFileSync(join(DATA_DIR, `long-${seed}.jsonl`), [JSON.stringify({ meta }), ...rows.map((r) => JSON.stringify(r))].join('\n') + '\n');
    } catch (e) { console.warn(`장기 시험 데이터를 쓰지 못함: ${String(e)}`); }
  }
  console.log(`seed ${seed}: 소작농 5년 ${(share[5] * 100).toFixed(0)}% 10년 ${(share[10] * 100).toFixed(0)}% 20년 ${(share[20] * 100).toFixed(0)}% | 기술 완료 ${allTechs}년 4단계 ${tier4}년 | 노동자 식량 최저 ${(minFood * 100).toFixed(0)}% 평균 ${((sumFood / n) * 100).toFixed(0)}% | 음수 건물 금고 ${neg.days}일 (첫 ${neg.first ?? '-'}일, 최저 ${neg.low ? `${neg.low.typeId} ${neg.low.id} ${neg.low.cash}` : '-'}) | 데이터 ${col ? join(DATA_DIR, `long-${seed}.jsonl`) : '끔'}`);
  expect.soft(w.tick, '20년 완주').toBe(360 * YEARS);
  // 화폐 보존은 20년 내내 지켜진다 (짧은 시험에서 안 보이는 누수). 해마다 보고 끝에서도 본다
  expect.soft(worstDrift, `가장 큰 어긋남: ${worstYear}년차`).toBeLessThan(1e-9);
  expect.soft(Math.abs(moneyIdentity(w) - m0) / m0).toBeLessThan(1e-9);
  expect.soft(bad, '상태 값 범위 (처음 20개)').toEqual([]);
}
