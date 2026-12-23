// 해마다 이익률 (판정하지 않음, 새 실행 없음): 전체 시험이 남긴 .tmp/test-data/long-*.jsonl 의 대륙 줄을 읽는다.
//   npx tsx packages/sim/cli/marginyears.ts <폴더> [합치기 전 폴더]
// 방식마다 이익률 = margR(실제 ÷ 설계) × 설계 이익률 = 한 해의 (매출 − 원료 − 임금) ÷ 매출.
// 건물·산업 값은 어림이다: 자료에 방식별 매출이 없어 연말 레벨 × 기본가 매출로 가중한다. 정확히 내려면 Collector 가 margin 의 매출·원료·임금 합을 그대로 써야 한다.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { BUILDING_TYPES, GOODS, INDUSTRIES, SKILL_DEFS, industryOf } from '../src/data';
import type { GoodId, Skill } from '../src/types';
import { methodTier } from '../src/lab/metrics';

interface Info { type: string; tier: number; name: string; industry: string; revenue: number; design: number }
const METHODS = new Map<string, Info>();
for (const t of BUILDING_TYPES) for (const m of t.methods) {
  const sum = (o: object, price: (id: string) => number) => Object.entries(o).reduce((a, [id, n]) => a + (n as number) * price(id), 0);
  const base = (g: string) => GOODS[g as GoodId].basePrice;
  const revenue = sum(m.outputs, base);
  if (!revenue) continue;
  const design = (revenue - sum(m.inputs, base) - sum(m.workers, (s) => SKILL_DEFS[s as Skill].baseWage)) / revenue;
  const industry = industryOf(t.id, m.id);
  METHODS.set(`${t.id}.${m.id}`, { type: t.id, tier: methodTier(t.id, m.id), name: `${t.name} · ${m.name}`, industry: industry ? INDUSTRIES[industry].name : '기타', revenue, design });
}
interface Row { y: number; k: string; margR?: Record<string, number | null>; margR1?: number | null; lvType?: Record<string, Record<string, number>> }
const pct = (x: number | undefined) => (x === undefined || !Number.isFinite(x) ? '-' : (100 * x).toFixed(0));

function load(file: string) {
  const rows = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l) as Row & { meta?: { seed: number; commit: string } });
  const table = new Map<string, Map<number, number>>(), weight = new Map<string, Map<number, number>>();
  const put = (label: string, y: number, margin: number, w: number) => {
    const t = table.get(label) ?? new Map<number, number>(), ws = weight.get(label) ?? new Map<number, number>();
    const old = ws.get(y) ?? 0;
    t.set(y, ((t.get(y) ?? 0) * old + margin * w) / (old + w)); ws.set(y, old + w);
    table.set(label, t); weight.set(label, ws);
  };
  const basic = new Map<number, number>();
  for (const r of rows) {
    if (r.k !== 'all') continue;
    if (r.margR1 != null) basic.set(r.y, r.margR1 * 0.2);
    for (const [key, ratio] of Object.entries(r.margR ?? {})) {
      const m = METHODS.get(key);
      if (!m || ratio == null) continue;
      put(`방식 ${m.name}`, r.y, ratio * m.design, 1);
      const levels = r.lvType?.[m.type]?.[m.tier] ?? 0;
      if (levels > 0) put(`산업 ${m.industry}`, r.y, ratio * m.design, levels * m.revenue);
    }
  }
  table.set('기본 방식 전체 (매출 가중)', basic);
  return { meta: rows[0]?.meta, table };
}

const [dir, before] = process.argv.slice(2);
if (!dir) throw new Error('자료 폴더를 준다 (예: .tmp/test-data)');
for (const f of readdirSync(dir).filter((n) => /^long-\d+\.jsonl$/.test(n)).sort()) {
  const now = load(join(dir, f));
  const old = before && readdirSync(before).includes(f) ? load(join(before, f)) : null;
  const years = [...now.table.get('기본 방식 전체 (매출 가중)')!.keys()];
  console.log(`\n${f} · ${now.meta?.commit} · 이익률 % (매출 대비)${old ? ` · 앞줄 = 합치기 전 ${old.meta?.commit}` : ' · 합치기 전 자료 없음: 비교하지 못함'}`);
  console.log('| 구분 | ' + years.map((y) => `${y}년`).join(' | ') + ' |');
  console.log('|---|' + years.map(() => '--:|').join(''));
  for (const label of [...now.table.keys()].sort()) {
    const line = (t?: Map<number, number>) => years.map((y) => pct(t?.get(y))).join(' | ');
    if (old) console.log(`| 전 ${label} | ${line(old.table.get(label))} |`);
    console.log(`| ${label} | ${line(now.table.get(label))} |`);
  }
}
