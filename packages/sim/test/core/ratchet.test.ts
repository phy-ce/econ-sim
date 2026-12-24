// 돈이 움직이는 줄 수 래칫 (오버홀 T14): src/ 에서 돈 계정 칸을 바꾸는 줄이 파일별 표와 같아야 한다.
// 줄이 늘거나 줄면 표를 고친다 (늘릴 때는 몫의 장부 기록도 같이 넣는다). 힌트일 뿐이고 보증은 화폐 보존 시험과 장부 닫힘 시험(T8)이다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../../src', import.meta.url));
/** 돈 계정 칸: totalMoney(money.ts) 의 계정(traders·company cash, pop savings, building cash, construction escrow)과 w.fund, 국채(Company.debt).
 *  이름으로만 잡으므로 Pop.fund(금융가 지분 목록, compat.ts 10판 변환)처럼 돈이 아닌 같은 이름도 센다 */
const FIELDS = 'savings|cash|escrow|fund|debt';
/** (a) `.칸 +=` / `.칸 -=` */
const PLUS_MINUS = new RegExp(String.raw`\.(${FIELDS})\s*[-+]=`);
/** (b) `.칸 = …` 대입 (비교 ==·=== 와 => 는 뺀다) */
const ASSIGN = new RegExp(String.raw`\.(${FIELDS})\s*=(?![=>])`);

/** 파일 → [±= 줄 수, 대입 줄 수]. 2026-10-30 wt-a0 (main 9b46c2d) 에서 센 값: ±= 48줄, 대입 30줄 */
const EXPECTED: Record<string, [number, number]> = {
  // 유보로 증설비 (2026-11-02 기본, 스위치 aiReserveFund 는 wt-simplify 1-C 에서 지움): aiBuild.ts fundFromReserve 가 민간 회사 현금을 빼서 toTreasury(kingdoms.ts, 흐름 'reserveFund')로 금고에 넣는다
  'aiBuild.ts': [1, 0],
  'commands.ts': [3, 2],
  'compat.ts': [1, 2],
  // 저택 지분 (TUNE.manorShares, wt-manor): 팔기(sellManorUnits)·되사기(updateManorShares)는 redeem 한 곳에서 저택 금고 → pop 저축 (±= 1, 대입 1)
  // 쉬는 금융가 배당(financeIdle)의 금고 대입 1줄은 2026-11-02 wt-simplify 1-A 에서 스위치와 함께 지웠다
  'finance.ts': [5, 0],
  'owners.ts': [6, 4],
  'money.ts': [4, 0],
  'kingdoms.ts': [3, 1],
  'labor.ts': [2, 0],
  // 0b 측정 도구의 고갈 처방 drain (국고 0·부채 한도, 소멸은 w.mint.retired 에 적는다). 게임 번들 밖, 개발용 충격
  'lab/run.ts': [0, 2],
  // 마이크로 세계 시작 상태 (createMicroWorld: 시작 돈·저축·국고를 world.ts createWorld 와 같은 자리에 넣는다). 게임 번들 밖, 개발용.
  // drain 충격 (applyMicroShock, 현금 0 함정 재현 DECISIONS 7-40): 상회 현금을 레벨 주인 금고로 옮긴다 (±= 1, 대입 1)
  'lab/micro.ts': [1, 8],
  // 저택 지분 사기 (nobleInvest): pop 저축 → 저택·금융가 금고 (toTreasury) (±= 1)
  // 해상 시장 (Atlas): 산 무역회사 금고에서 값+관세를 빼고(charge), 값은 판 무역회사 금고(없으면 w.fund), 관세는 국고(payTariff)로 간다.
  // 자기 시장 clearBasin 과 옆 시장 매입 oceanOrders 에 한 벌씩 (±= 2, 대입 2)
  'market.ts': [4, 1],
  'trade.ts': [4, 4],
  'invest.ts': [3, 0],
  'harvest.ts': [1, 0],
  'pops.ts': [8, 0],
  // 승급 (moveTierLevels, 2026-12-24): 0레벨이 된 무역회사의 금고를 윗 티어 건물이 이어받는다. 같은 금액이고 옛 건물은 없어진다 (대입 1)
  'production.ts': [7, 9],
  // 무역회사 자동 성장: 민간 회사 현금 → 무역회사 금고, 같은 금액 (±= 1, 대입 1)
  'tradingPosts.ts': [1, 1],
  'welfare.ts': [2, 0],
  'world.ts': [0, 5],
};

/** 주석 줄(//, /*, *)은 세지 않는다. 한 줄에 두 형이 다 있으면 양쪽에 하나씩 센다 */
function count(): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const f of readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter((x) => x.endsWith('.ts')).sort()) {
    let pm = 0, as = 0;
    for (const line of readFileSync(join(SRC, f), 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) continue;
      if (PLUS_MINUS.test(line)) pm++;
      if (ASSIGN.test(line)) as++;
    }
    if (pm || as) out[f.replace(/\\/g, '/')] = [pm, as];
  }
  return out;
}

describe('돈 이동 줄 래칫 (T14)', () => {
  it('파일별 줄 수가 표와 같다', () => {
    const got = count();
    const changed: string[] = [];
    for (const f of new Set([...Object.keys(EXPECTED), ...Object.keys(got)])) {
      const [wp, wa] = EXPECTED[f] ?? [0, 0];
      const [gp, ga] = got[f] ?? [0, 0];
      if (wp !== gp || wa !== ga) changed.push(`${f}: ±= ${wp} -> ${gp}, 대입 ${wa} -> ${ga}`);
    }
    if (changed.length) expect.fail(`돈 이동 줄 수가 바뀌었다. 몫의 장부 기록을 확인하고 EXPECTED 를 고친다:\n${changed.join('\n')}`);
  });
});
