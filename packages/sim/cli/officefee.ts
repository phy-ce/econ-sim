// 건축사무소 손익과 목재 시장 진단 (Atlas 시작 세계, 왕국마다): bash cli/fast.sh officefee.ts <출력 이름> [년] [atlas 시드]
// <출력>.week.jsonl = 주마다, <출력>.jsonl = 해마다 (cli/report.py 가 읽는다. run 칸 없이 왕국마다 파일 하나: <출력>.<왕국 id>.jsonl)
// 플레이어 왕국은 연구만 고르고 나머지 명령은 내리지 않는다 (packages/atlas/tools/campaign.mjs --auto 와 같다)
import { readFileSync, writeFileSync } from 'node:fs';
import { BUILDING_BY_ID, GOODS, TICKS_PER_WEEK, TICKS_PER_YEAR, TUNE, applyCommand, companyById, getMethod, migrateWorld, playerCompany, researchableTechs, step } from '../src/index';
import { OFFICE_MARGIN, kingdomGdp, landFree, officesOf, regionPopulation } from '../src/economy';
import { officeLoad } from '../src/production';
import type { World } from '../src/types';
// @ts-ignore 형 정의가 없는 Atlas 도구
import { startAtlas } from '../../atlas/tools/start.mjs';

const out = process.argv[2], years = Number(process.argv[3] ?? 3);
const atlas = JSON.parse(readFileSync('../atlas/game/atlas.json', 'utf8'));
const seed = Number(process.argv[4] ?? atlas.seed);
// 사무소 수익성 세트 (DECISIONS 7-78, 게임 기본값이 아니다). CASE=0,A~F: 첫 단계 이익률(단계마다 +10%p)과 목조 일꾼 수. 비계·철골은 그때 값(400·300명). 시작 세계를 만들기 전에 바꾼다
// 0 = 7-79 전의 규칙 (4ea73ee), E = 사용자가 고른 세트. CASE 없음 = 지금 기본값 (E 에 비계·철골까지 맞춘 것)
const SETS: Record<string, { margin: number; crew300?: boolean }> = { 0: { margin: 0.2 }, A: { margin: 0.3 }, B: { margin: 0.4 }, C: { margin: 0.5 }, D: { margin: 0.2, crew300: true }, E: { margin: 0.3, crew300: true }, F: { margin: 0.5, crew300: true } };
const set = SETS[process.env.CASE ?? ''];
if (set) {
  OFFICE_MARGIN.base = set.margin;
  const [timber, scaffold, steel] = BUILDING_BY_ID.builder.methods;
  Object.assign(timber.workers, set.crew300 ? { unskilled: 270, skilled: 30 } : { unskilled: 450, skilled: 50 });
  Object.assign(scaffold.workers, { unskilled: 300, skilled: 100 });
  Object.assign(steel.workers, { unskilled: 150, skilled: 130, expert: 20 });
}
const w: World = migrateWorld(startAtlas(seed, atlas.cities))!;
// 원인을 가르는 실험 (게임 규칙이 아니다). CASE=notools: 벌목장이 공구를 쓰지 않는다. CASE=range: 가계 새 규칙(값 범위 1/5~10배)을 켠다
if (process.env.CASE === 'notools') for (const m of BUILDING_BY_ID.lumber.methods) delete (m.inputs as Record<string, number>).tools;
if (process.env.CASE === 'range') w.config.households = true;
// CASE=irontools: 1년째 끝에 모든 왕국에 개량 농기구를 준다 (2단계 방식으로 바꾸는지 본다)
// CASE=officetech: 1년째 끝에 모든 왕국에 목재 비계와 철골 건축을 준다 (사무소가 윗단계로 넘어가는지 본다)
const GRANTS: Record<string, string[]> = { irontools: ['iron_tools'], officetech: ['scaffolding', 'steel_frame'] };
const grant = GRANTS[process.env.CASE ?? ''] ?? [];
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
    ...Object.fromEntries((['grain', 'ore', 'metal'] as const).flatMap((g) => { const N = GOODS[g].name; return [[`${N}.가격비`, a[`p_${g}`] / n], [`${N}.공급`, a[`s_${g}`] / n], [`${N}.주문`, a[`d_${g}`] / n], [`${N}.못 산 비율`, (a[`d_${g}`] - a[`q_${g}`]) / a[`d_${g}`]]]; })),
    ...Object.fromEntries((['farm', 'fiber_farm'] as const).flatMap((t) => { const N = BUILDING_BY_ID[t].name; return [[`${N}.레벨`, lv((b) => b.typeId === t)], [`${N}.가동률`, a[`u_${t}`] / a[`l_${t}`]], [`${N}.충원율`, a[`st_${t}`] / a[`l_${t}`]], [`${N}.이익률`, a[`pr_${t}`] / a[`r_${t}`]]]; })),
    ...Object.fromEntries((['farm', 'fiber_farm', 'lumber', 'workshop'] as const).map((t) => [`${BUILDING_BY_ID[t].name}.2단계 이상 레벨 비율`, lv((b) => b.typeId === t && b.methodId !== BUILDING_BY_ID[t].methods[0].id) / lv((b) => b.typeId === t)])),
    '공방.꺼진 레벨': lv((b) => b.typeId === 'workshop' && !b.active),
    '섬유.소작지 밖 공급': a.fFarm / n, '섬유.안 팔린 비율': (a.fsup - a.fsold) / a.fsup, '섬유.가계 주문': a.fPop / n, '섬유.방직 주문': a.fTex / n, '섬유.사무소 주문': a.fOff / n, '섬유.다른 건물 주문': a.fOth / n, '섬유.무역 주문': a.fTrade / n,
    '섬유.만드는 지역 비율': a.fMade / n, '섬유.못 산 것 중 만드는 지역 비율': a.fMissHere / a.fMissAll,
    '섬유 농장.빈 농지': w.regions.filter((r) => r.kingdomId === k).reduce((s, r) => s + landFree(w, r.id, 'arable'), 0), '섬유 농장.공사 중': w.constructions.filter((c) => c.typeId === 'fiber_farm' && w.regions[c.regionId - 1].kingdomId === k).reduce((s, c) => s + (c.levels ?? 1), 0),
    '왕국.총생산': kingdomGdp(w, k), '왕국.인구': w.regions.filter((r) => r.kingdomId === k).reduce((s, r) => s + regionPopulation(r), 0), '왕국.아는 기술': gov.research.known.length,
    '왕국.개량 농기구': gov.research.known.includes('iron_tools') ? 1 : 0,
    '사무소.레벨': lv((b) => b.typeId === 'builder'), '사무소.가동 비율': a.load / n, '사무소.충원율': a.oStaff / a.oLv, '사무소.자재 충족률': a.oFill / a.oRun,
    '사무소.목재 못 산 비율': a.miss_timber / a.oLv, '사무소.공구 못 산 비율': a.miss_tools / a.oLv, '사무소.섬유 못 산 비율': a.miss_fiber / a.oLv,
    '사무소.하루 포인트': a.pts / n, '사무소.포인트당 매출': a.fee / a.pts, '사무소.포인트당 비용': a.cost / a.pts,
    '사무소.왕실 매출': a.feeC / n, '사무소.왕실 손익': a.plC / n, '사무소.민간 매출': a.feeP / n, '사무소.민간 손익': a.plP / n,
    '사무소.포인트당 값': a.fee / (a.useC + a.useP), '사무소.왕실 레벨': lv((b) => b.typeId === 'builder' && b.companyId === gov.id), '사무소.민간 레벨': lv((b) => b.typeId === 'builder' && b.companyId !== gov.id),
    '사무소.2단계 이상 레벨 비율': lv((b) => b.typeId === 'builder' && b.methodId !== 'build_manual') / lv((b) => b.typeId === 'builder'),
    '철광산.레벨': lv((b) => b.typeId === 'mine'), '제철소.레벨': lv((b) => b.typeId === 'smelter'),
    // 방식마다: 그해 평균 레벨 (켜져 있는 것), 하루 포인트, 하루 손익, 자재 충족률
    ...Object.fromEntries(BUILDING_BY_ID.builder.methods.flatMap((m) => [[`${m.name}.평균 레벨`, a[`${m.id}_lv`] / n], [`${m.name}.하루 포인트`, a[`${m.id}_pt`] / n], [`${m.name}.하루 손익`, a[`${m.id}_pl`] / n], [`${m.name}.자재 충족률`, a[`${m.id}_fill`] / a[`${m.id}_run`]]])),
    '공사.왕실 공사 포인트': a.useC / n, '공사.민간 공사 포인트': a.useP / n, '공사.왕실 공사비': a.payC / n, '공사.민간 공사비': (a.fee - a.payC) / n,
    // 왕실 사무소 손익 − 왕실 공사비 = 공사와 사무소로 국고에 실제로 드나든 현금 (왕실이 자기 사무소에 낸 돈은 상쇄된다)
    '공사.국고 실제 현금': (a.plC - a.payC) / n, '공사.왕실이 자기 사무소에 낸 돈': a.self / n, '공사.민간이 왕실 사무소에 낸 돈': (a.feeC - a.self) / n,
    '건설.끝낸 왕실 공사 레벨': a.doneC, '건설.끝낸 민간 공사 레벨': a.done - a.doneC,
    '건설.끝낸 공사 레벨': a.done, '건설.전체 레벨': lv((b) => !['subsistence', 'manor', 'finance'].includes(b.typeId)), '건설.남은 포인트': w.constructions.filter((c) => w.regions[c.regionId - 1].kingdomId === k).reduce((s, c) => s + c.required - c.points, 0),
    '왕실.국고': gov.cash, '왕실.빚': gov.debt,
  };
  for (const key in o) o[key] = r3(o[key]!);
  return o;
}
const add = (m: Map<number, Acc>, k: number, d: Acc) => { let a = m.get(k); if (!a) m.set(k, (a = {})); for (const x in d) a[x] = (a[x] ?? 0) + d[x]; };

for (let day = 1; day <= years * TICKS_PER_YEAR; day++) {
  const me = playerCompany(w);
  if (day === TICKS_PER_YEAR + 1) for (const c of w.companies) if (c.research) for (const id of grant) if (!c.research.known.includes(id)) c.research.known.push(id);
  if (me && !me.research.current) { const t = researchableTechs(me)[0]; if (t) applyCommand(w, me.id, { type: 'setResearch', techId: t }); }
  const before = new Map(w.constructions.map((c) => [c.id, { k: w.regions[c.regionId - 1].kingdomId, left: c.required - c.points, lv: c.demolition ? 0 : c.levels ?? 1, crown: !!companyById(w, c.companyId)?.state, points: c.points }]));
  const was = new Map(w.buildings.filter((b) => b.typeId === 'lumber' && b.active).map((b) => [b.id, { u: b.utilization, probe: b.probeProfit }]));
  const adjust = (w.tick + 1) % (TUNE.outputWeeks * TICKS_PER_WEEK) === 0;
  // 가동 비율은 그날 시작 때 값 (공사가 진행되기 전)
  const load = new Map(w.kingdoms.map((k) => [k.id, officeLoad(w, companyById(w, k.governmentId)!)]));
  step(w);
  built.clear();
  // 오늘 왕실·민간 공사가 받은 포인트와 끝난 왕실 공사
  const used = new Map<number, Acc>();
  for (const c of w.constructions) add(used, w.regions[c.regionId - 1].kingdomId, { [companyById(w, c.companyId)?.state ? 'useC' : 'useP']: c.points - (before.get(c.id)?.points ?? 0) });
  for (const c of w.constructions) before.delete(c.id);
  // 취소와 완공을 가른다: 하루에 받을 수 있는 포인트(레벨당 3.5) 안에 끝날 것이 사라졌으면 완공
  for (const c of before.values()) if (c.left <= 3.5 * Math.max(1, c.lv) + 1e-6) { built.set(c.k, (built.get(c.k) ?? 0) + c.lv); add(used, c.k, { [c.crown ? 'useC' : 'useP']: c.left, ...(c.crown ? { doneC: c.lv } : {}) }); }
  for (const k of w.kingdoms) {
    const gov = companyById(w, k.governmentId)!, d: Acc = { days: 1, px: 0, pmin: Infinity, pmax: 0, floor: 0, short: 0, sup: 0, dem: 0, sold: 0, dOffice: 0, dPop: 0, dBld: 0, dTrade: 0,
      lLv: 0, lUtil: 0, lStaff: 0, lProfit: 0, lRev: 0, oLv: 0, oStaff: 0, oFill: 0, oRun: 0, pts: 0, fee: 0, cost: 0, feeC: 0, plC: 0, feeP: 0, plP: 0, miss_timber: 0, miss_tools: 0, miss_fiber: 0,
      lFill: 0, lMiss: 0, lNear: 0, cutSd: 0, cutLoss: 0, cutFell: 0, stuck: 0, raised: 0, tpx: 0, tsup: 0, tdem: 0, tsold: 0, fpx: 0, fsup: 0, fdem: 0, fsold: 0, wLv: 0, wUtil: 0, wFill: 0, wProfit: 0, wRev: 0,
      load: load.get(k.id)!, done: built.get(k.id) ?? 0 };
    const ad = (x: string, v: number) => { d[x] = (d[x] ?? 0) + v; };
    for (const t of ['farm', 'fiber_farm'] as const) for (const x of ['l', 'u', 'st', 'pr', 'r']) ad(`${x}_${t}`, 0);
    for (const x of ['fPop', 'fTex', 'fOff', 'fOth', 'fTrade']) ad(x, 0);
    for (const b of w.buildings) if ((b.typeId === 'farm' || b.typeId === 'fiber_farm') && b.active && w.regions[b.regionId - 1].kingdomId === k.id) {
      ad(`l_${b.typeId}`, b.level); ad(`u_${b.typeId}`, b.level * b.utilization); ad(`st_${b.typeId}`, b.level * b.last.staffing);
      ad(`r_${b.typeId}`, b.last.revenue); ad(`pr_${b.typeId}`, b.last.revenue - b.last.inputCost - b.last.wageCost);
    }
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
      const fi = r.market.fiber, by = fi.demandBy ?? {}, made = fi.supplyBy?.['bld:fiber_farm'] ?? 0, miss = Math.max(0, fi.demand - fi.sold);
      for (const g of ['grain', 'ore', 'metal'] as const) { const x = r.market[g]; ad(`p_${g}`, x.price / GOODS[g].basePrice / regs.length); ad(`s_${g}`, x.supply); ad(`d_${g}`, x.demand); ad(`q_${g}`, x.sold); }
      ad('fFarm', made); ad('fMade', made > 0 ? 1 / regs.length : 0); ad('fMissAll', miss); ad('fMissHere', made > 0 ? miss : 0);
      for (const [s, q] of Object.entries(by)) ad(s.startsWith('pop') ? 'fPop' : s === 'bld:textile' ? 'fTex' : s === 'bld:builder' ? 'fOff' : s.startsWith('bld') ? 'fOth' : 'fTrade', q);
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
    for (const m of BUILDING_BY_ID.builder.methods) for (const x of ['lv', 'pt', 'pl', 'fill', 'run']) ad(`${m.id}_${x}`, 0);
    for (const b of officesOf(w, gov)) {
      const cost = b.last.inputCost + b.last.wageCost, own = b.companyId === gov.id;
      d.oLv += b.level; d.oStaff += b.level * b.last.staffing;
      if (!b.idle && b.active && d.load > 0) { d.oFill += b.level * b.last.inputFill; d.oRun += b.level; }
      for (const g of MATS) d[`miss_${g}`] += b.level * (b.missed?.[g] ?? 0);
      if (b.active) ad(`${b.methodId}_lv`, b.level); ad(`${b.methodId}_pt`, b.last.points); ad(`${b.methodId}_pl`, b.last.revenue - cost);
      if (!b.idle && b.active && d.load > 0) { ad(`${b.methodId}_fill`, b.level * b.last.inputFill); ad(`${b.methodId}_run`, b.level); }
      d.pts += b.last.points; d.fee += b.last.revenue; d.cost += cost;
      d[own ? 'feeC' : 'feeP'] += b.last.revenue; d[own ? 'plC' : 'plP'] += b.last.revenue - cost;
      if (!getMethod(b.typeId, b.methodId).construction) throw new Error('office');
    }
    const u = used.get(k.id) ?? {}, payC = k.budgetBase?.build ?? 0;
    Object.assign(d, { useC: u.useC ?? 0, useP: u.useP ?? 0, doneC: u.doneC ?? 0, payC, self: d.fee > 0 ? (payC * d.feeC) / d.fee : 0 });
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
