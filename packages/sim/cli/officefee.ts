// 건축사무소 손익과 목재 시장 진단 (Atlas 시작 세계, 왕국마다): bash cli/fast.sh officefee.ts <출력 이름> [년] [atlas 시드]
// <출력>.week.jsonl = 주마다, <출력>.jsonl = 해마다 (cli/report.py 가 읽는다. run 칸 없이 왕국마다 파일 하나: <출력>.<왕국 id>.jsonl)
// 플레이어 왕국은 연구만 고르고 나머지 명령은 내리지 않는다 (packages/atlas/tools/campaign.mjs --auto 와 같다)
import { readFileSync, writeFileSync } from 'node:fs';
import { BUILDING_BY_ID, GOODS, TICKS_PER_WEEK, TICKS_PER_YEAR, TUNE, applyCommand, companyById, getMethod, migrateWorld, playerCompany, researchableTechs, step } from '../src/index';
import { officesOf } from '../src/economy';
import { officeLoad } from '../src/production';
import type { World } from '../src/types';
// @ts-ignore 형 정의가 없는 Atlas 도구
import { startAtlas } from '../../atlas/tools/start.mjs';

const out = process.argv[2], years = Number(process.argv[3] ?? 3);
const atlas = JSON.parse(readFileSync('../atlas/game/atlas.json', 'utf8'));
const seed = Number(process.argv[4] ?? atlas.seed);
const w: World = migrateWorld(startAtlas(seed, atlas.cities))!;
// 원인을 가르는 실험 (게임 규칙이 아니다). CASE=notools: 벌목장이 공구를 쓰지 않는다. CASE=range: 가계 새 규칙(값 범위 1/5~10배)을 켠다
if (process.env.CASE === 'notools') for (const m of BUILDING_BY_ID.lumber.methods) delete (m.inputs as Record<string, number>).tools;
if (process.env.CASE === 'range') w.config.households = true;
const T = 'timber' as const, base = GOODS[T].basePrice, MATS = ['timber', 'tools', 'fiber'] as const;
type Acc = Record<string, number>;
const week = new Map<number, Acc>(), year = new Map<number, Acc>();
const weekRows: string[] = [], yearRows = new Map<number, string[]>();
const built = new Map<number, number>();

const r3 = (x: number) => (Number.isFinite(x) ? Number(x.toPrecision(4)) : null);
function row(k: number, a: Acc) {
  const n = a.days, gov = companyById(w, w.kingdoms.find((x) => x.id === k)!.governmentId)!;
  const mine = w.buildings.filter((b) => w.regions[b.regionId - 1].kingdomId === k);
  const lv = (f: (b: World['buildings'][number]) => boolean) => mine.filter(f).reduce((s, b) => s + b.level, 0);
  const o: Record<string, number | null> = {
    '목재.가격비': a.px / n, '목재.가격비 최저 지역': a.pmin / n, '목재.가격비 최고 지역': a.pmax / n,
    '목재.바닥 근처 지역 비율': a.floor / n, '목재.부족 지역 비율': a.short / n,
    '목재.공급': a.sup / n, '목재.주문': a.dem / n, '목재.팔림': a.sold / n, '목재.못 산 비율': (a.dem - a.sold) / a.dem, '목재.안 팔린 비율': (a.sup - a.sold) / a.sup,
    '목재.사무소 주문': a.dOffice / n, '목재.가계 주문': a.dPop / n, '목재.다른 건물 주문': a.dBld / n, '목재.무역 주문': a.dTrade / n,
    '벌목장.레벨': lv((b) => b.typeId === 'lumber'), '벌목장.가동률': a.lUtil / a.lLv, '벌목장.충원율': a.lStaff / a.lLv, '벌목장.이익률': a.lProfit / a.lRev,
    '벌목장.공구 충족률': a.lFill / a.lLv, '벌목장.공구 못 산 비율': a.lMiss / a.lLv, '벌목장.공구를 만드는 지역에 있는 비율': a.lNear / a.lLv,
    '벌목장.내림: 공급이 수요보다 많음': a.cutSd, '벌목장.내림: 적자': a.cutLoss, '벌목장.내림: 이익이 줄어듦': a.cutFell, '벌목장.못 올림: 공구 부족': a.stuck, '벌목장.올림': a.raised,
    '공구.가격비': a.tpx / n, '공구.공급': a.tsup / n, '공구.주문': a.tdem / n, '공구.못 산 비율': (a.tdem - a.tsold) / a.tdem,
    '공방.레벨': lv((b) => b.typeId === 'workshop'), '공방.가동률': a.wUtil / a.wLv, '공방.자재 충족률': a.wFill / a.wLv, '공방.이익률': a.wProfit / a.wRev,
    '섬유.가격비': a.fpx / n, '섬유.공급': a.fsup / n, '섬유.주문': a.fdem / n, '섬유.못 산 비율': (a.fdem - a.fsold) / a.fdem,
    '사무소.레벨': lv((b) => b.typeId === 'builder'), '사무소.가동 비율': a.load / n, '사무소.충원율': a.oStaff / a.oLv, '사무소.자재 충족률': a.oFill / a.oRun,
    '사무소.목재 못 산 비율': a.miss_timber / a.oLv, '사무소.공구 못 산 비율': a.miss_tools / a.oLv, '사무소.섬유 못 산 비율': a.miss_fiber / a.oLv,
    '사무소.하루 포인트': a.pts / n, '사무소.포인트당 매출': a.fee / a.pts, '사무소.포인트당 비용': a.cost / a.pts,
    '사무소.왕실 매출': a.feeC / n, '사무소.왕실 손익': a.plC / n, '사무소.민간 매출': a.feeP / n, '사무소.민간 손익': a.plP / n,
    '건설.끝낸 공사 레벨': a.done, '건설.전체 레벨': lv((b) => !['subsistence', 'manor', 'finance'].includes(b.typeId)), '건설.남은 포인트': w.constructions.filter((c) => w.regions[c.regionId - 1].kingdomId === k).reduce((s, c) => s + c.required - c.points, 0),
    '왕실.국고': gov.cash, '왕실.빚': gov.debt,
  };
  for (const key in o) o[key] = r3(o[key]!);
  return o;
}
const add = (m: Map<number, Acc>, k: number, d: Acc) => { let a = m.get(k); if (!a) m.set(k, (a = {})); for (const x in d) a[x] = (a[x] ?? 0) + d[x]; };

for (let day = 1; day <= years * TICKS_PER_YEAR; day++) {
  const me = playerCompany(w);
  if (me && !me.research.current) { const t = researchableTechs(me)[0]; if (t) applyCommand(w, me.id, { type: 'setResearch', techId: t }); }
  const before = new Map(w.constructions.map((c) => [c.id, { k: w.regions[c.regionId - 1].kingdomId, left: c.required - c.points, lv: c.demolition ? 0 : c.levels ?? 1 }]));
  const was = new Map(w.buildings.filter((b) => b.typeId === 'lumber' && b.active).map((b) => [b.id, { u: b.utilization, probe: b.probeProfit }]));
  const adjust = (w.tick + 1) % (TUNE.outputWeeks * TICKS_PER_WEEK) === 0;
  // 가동 비율은 그날 시작 때 값 (공사가 진행되기 전)
  const load = new Map(w.kingdoms.map((k) => [k.id, officeLoad(w, companyById(w, k.governmentId)!)]));
  step(w);
  built.clear();
  for (const c of w.constructions) before.delete(c.id);
  // 취소와 완공을 가른다: 하루에 받을 수 있는 포인트(레벨당 3.5) 안에 끝날 것이 사라졌으면 완공
  for (const c of before.values()) if (c.left <= 3.5 * Math.max(1, c.lv) + 1e-6) built.set(c.k, (built.get(c.k) ?? 0) + c.lv);
  for (const k of w.kingdoms) {
    const gov = companyById(w, k.governmentId)!, d: Acc = { days: 1, px: 0, pmin: Infinity, pmax: 0, floor: 0, short: 0, sup: 0, dem: 0, sold: 0, dOffice: 0, dPop: 0, dBld: 0, dTrade: 0,
      lLv: 0, lUtil: 0, lStaff: 0, lProfit: 0, lRev: 0, oLv: 0, oStaff: 0, oFill: 0, oRun: 0, pts: 0, fee: 0, cost: 0, feeC: 0, plC: 0, feeP: 0, plP: 0, miss_timber: 0, miss_tools: 0, miss_fiber: 0,
      lFill: 0, lMiss: 0, lNear: 0, cutSd: 0, cutLoss: 0, cutFell: 0, stuck: 0, raised: 0, tpx: 0, tsup: 0, tdem: 0, tsold: 0, fpx: 0, fsup: 0, fdem: 0, fsold: 0, wLv: 0, wUtil: 0, wFill: 0, wProfit: 0, wRev: 0,
      load: load.get(k.id)!, done: built.get(k.id) ?? 0 };
    const regs = w.regions.filter((r) => r.kingdomId === k.id);
    for (const r of regs) {
      const m = r.market[T], p = m.price / base;
      d.px += p / regs.length; d.pmin = Math.min(d.pmin, p); d.pmax = Math.max(d.pmax, p);
      if (p < 0.25) d.floor += 1 / regs.length;
      if (m.demand - m.sold > 0.05 * m.demand) d.short += 1 / regs.length;
      for (const [g, x] of [['tools', 't'], ['fiber', 'f']] as const) {
        const o = r.market[g];
        d[`${x}px`] += o.price / GOODS[g].basePrice / regs.length; d[`${x}sup`] += o.supply; d[`${x}dem`] += o.demand; d[`${x}sold`] += o.sold;
      }
      d.sup += m.supply; d.dem += m.demand; d.sold += m.sold;
      for (const [s, q] of Object.entries(m.demandBy ?? {})) d[s === 'bld:builder' ? 'dOffice' : s.startsWith('pop') ? 'dPop' : s.startsWith('bld') ? 'dBld' : 'dTrade'] += q;
    }
    for (const b of w.buildings) if (b.typeId === 'lumber' && b.active && w.regions[b.regionId - 1].kingdomId === k.id) {
      d.lLv += b.level; d.lUtil += b.level * b.utilization; d.lStaff += b.level * b.last.staffing;
      d.lFill += b.level * b.last.inputFill; d.lMiss += b.level * (b.missed?.tools ?? 0);
      if ((w.regions[b.regionId - 1].market.tools.supplyBy?.['bld:workshop'] ?? 0) > 0) d.lNear += b.level;
      const p = was.get(b.id);
      // 가동률을 움직인 까닭을 레벨 수로 센다 (production.ts adjustOutput 의 조건 순서, 그날 끝난 뒤 값으로 가른다)
      if (adjust && p) {
        const m = w.regions[b.regionId - 1].market[T];
        if (b.utilization > p.u + 1e-9) d.raised += b.level;
        else if (b.utilization < p.u - 1e-9) d[m.supplyEma / Math.max(1e-6, m.demandEma) > 1 + TUNE.outputBand ? 'cutSd' : p.probe != null && b.profitEma < p.probe ? 'cutFell' : 'cutLoss'] += b.level;
        else if (p.u < 1 && b.last.inputFill < 0.9) d.stuck += b.level;
      }
      d.lRev += b.last.revenue; d.lProfit += b.last.revenue - b.last.inputCost - b.last.wageCost;
    }
    for (const b of w.buildings) if (b.typeId === 'workshop' && b.active && w.regions[b.regionId - 1].kingdomId === k.id) {
      d.wLv += b.level; d.wUtil += b.level * b.utilization; d.wFill += b.level * b.last.inputFill;
      d.wRev += b.last.revenue; d.wProfit += b.last.revenue - b.last.inputCost - b.last.wageCost;
    }
    for (const b of officesOf(w, gov)) {
      const cost = b.last.inputCost + b.last.wageCost, own = b.companyId === gov.id;
      d.oLv += b.level; d.oStaff += b.level * b.last.staffing;
      if (!b.idle && b.active && d.load > 0) { d.oFill += b.level * b.last.inputFill; d.oRun += b.level; }
      for (const g of MATS) d[`miss_${g}`] += b.level * (b.missed?.[g] ?? 0);
      d.pts += b.last.points; d.fee += b.last.revenue; d.cost += cost;
      d[own ? 'feeC' : 'feeP'] += b.last.revenue; d[own ? 'plC' : 'plP'] += b.last.revenue - cost;
      if (!getMethod(b.typeId, b.methodId).construction) throw new Error('office');
    }
    add(week, k.id, d); add(year, k.id, d);
    if (day % TICKS_PER_WEEK === 0) { weekRows.push(JSON.stringify({ w: day / TICKS_PER_WEEK, k: k.id, ...row(k.id, week.get(k.id)!) })); week.delete(k.id); }
    if (day % TICKS_PER_YEAR === 0) {
      if (!yearRows.has(k.id)) yearRows.set(k.id, []);
      yearRows.get(k.id)!.push(JSON.stringify({ y: day / TICKS_PER_YEAR, seed, ...row(k.id, year.get(k.id)!) })); year.delete(k.id);
    }
  }
}
writeFileSync(`${out}.week.jsonl`, weekRows.join('\n') + '\n');
for (const [k, rows] of yearRows) writeFileSync(`${out}.${k}.jsonl`, rows.join('\n') + '\n');
console.log(w.kingdoms.map((k) => `${k.id} ${k.name}${k.governmentId === playerCompany(w)?.id ? ' (플레이어)' : ''}`).join(', '));
