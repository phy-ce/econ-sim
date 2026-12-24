import { BUILDING_BY_ID, CLASS_DEFS, GOOD_IDS, GOODS, TICKS_PER_WEEK, getMethod } from './data';
import { alertOnce, logEvent, regionById } from './economy';
import { builderOf, officesOf } from './construction';
import { harvestCondition, harvestLabel } from './land';
import { funderShares } from './production';
import { buildingNameEn, goodNameEn, regionNameEn } from './i18n';
import type { Building, Company, Construction, Region, World } from './types';

/** 기아 알림의 주어 */
const STARVING_KO = { unskilled: '노동자가', farmer: '농부가', peasant: '소작농이' } as const;

/** 같은 알림은 4주에 한 번만 */
const COOLDOWN = TICKS_PER_WEEK * 4;
/** 묶은 알림의 목록: 앞의 LIST_MAX 개만 쓰고 나머지는 개수로 */
const LIST_MAX = 3;
const listKo = (l: string[]) => l.slice(0, LIST_MAX).join(', ') + (l.length > LIST_MAX ? ` 외 ${l.length - LIST_MAX}곳` : '');
const listEn = (l: string[]) => l.slice(0, LIST_MAX).join(', ') + (l.length > LIST_MAX ? ` and ${l.length - LIST_MAX} more` : '');

/** 상태가 풀리면 지우는 알림 키의 앞부분 (기상 조건 소식은 logEvent 로 남기고 지우지 않는다). staff·spike 는 없앤 알림(2026-11-21 사용자)의 옛 저장 소식을 지우려고 남긴다 */
const RESOLVABLE = /^(unpaid|inputs|staff|nobuilder|nofunds|nopoints|spike|famine):/;

type Fire = (key: string, companyId: number | null, text: string, opts: Parameters<typeof alertOnce>[5], cooldown?: number) => void;

/**
 * 주 1회 상태를 점검해 회사·지역에 알림을 남긴다. 플레이어뿐 아니라 AI 회사에도 남기지만, 화면에서는 내 회사 것만 강조한다.
 * 각 알림은 같은 숫자로 만든 영어 문장(en)도 함께 남긴다. 이번 점검에서 조건이 걸리지 않은 키의 소식은 지운다 (해결된 소식은 남기지 않는다, 2026-11-20 사용자)
 */
export function weeklyAlerts(w: World) {
  const live = new Set<string>();
  const fire: Fire = (key, companyId, text, opts, cooldown = COOLDOWN) => { live.add(key); alertOnce(w, key, cooldown, companyId, text, opts); };
  buildingAlerts(w, fire);
  for (const c of w.companies) stalledAlert(w, c, fire);
  regionAlerts(w, fire);
  for (const k of Object.keys(w.alertState)) if (RESOLVABLE.test(k) && !live.has(k)) delete w.alertState[k];
  let n = 0;
  for (const e of w.events) if (!e.key || !RESOLVABLE.test(e.key) || live.has(e.key)) w.events[n++] = e;
  w.events.length = n;
}

/** 임금을 못 준 건물마다 하나, 투입재 부족은 회사마다 하나로 묶고 가장 나쁜 건물을 가리킨다 (건물마다 내면 너무 많다, 2026-11-20 사용자) */
function buildingAlerts(w: World, fire: Fire) {
  const inputs = new Map<number, { b: Building; ko: string; en: string }[]>();
  for (const b of w.buildings) {
    if (BUILDING_BY_ID[b.typeId].auto) continue;
    const name = `${regionById(w, b.regionId).name} ${BUILDING_BY_ID[b.typeId].name}(#${b.id})`;
    const nameEn = `${regionNameEn(b.regionId)} ${buildingNameEn(b.typeId)} (#${b.id})`;
    if (b.unpaid) {
      fire(`unpaid:${b.id}`, b.companyId,
        `${name}: 임금을 다 주지 못해 노동자가 떠나고 있습니다. 현금이나 대출 한도를 확인하세요.`,
        { kind: 'danger', regionId: b.regionId, buildingId: b.id, en: `${nameEn}: wages could not be paid in full and workers are leaving. Check your cash and credit limit.` });
    }
    if (b.active && !b.idle && b.last.staffing > 0 && b.last.inputFill < 0.5) {
      const method = getMethod(b.typeId, b.methodId);
      const shortIds = GOOD_IDS.filter((g) => method.inputs[g] && (b.stock[g] ?? 0) < method.inputs[g]! * b.level * 0.5);
      const fill = Math.round(b.last.inputFill * 100);
      const row = { b, ko: `${name} ${fill}%(${shortIds.map((g) => GOODS[g].name).join(', ') || '원료'})`,
        en: `${nameEn} ${fill}% (${shortIds.map(goodNameEn).join(', ') || 'materials'})` };
      const rows = inputs.get(b.companyId);
      if (rows) rows.push(row); else inputs.set(b.companyId, [row]);
    }
  }
  for (const [c, rows] of inputs) {
    rows.sort((x, y) => x.b.last.inputFill - y.b.last.inputFill);
    const worst = rows[0].b;
    fire(`inputs:${c}`, c, `투입재 부족 ${rows.length}곳: ${listKo(rows.map((x) => x.ko))}`,
      { kind: 'warn', regionId: worst.regionId, buildingId: worst.id, en: `Inputs short at ${rows.length}: ${listEn(rows.map((x) => x.en))}` });
  }
}

/** 공사가 2주 넘게 포인트를 받지 못하는 까닭 하나. 공사는 그 왕국 사무소들이 함께 짓는다 (officesOf). 멈춘(paused) 공사는 세지 않는다 */
function stalledAlert(w: World, c: Company, fire: Fire) {
  const mine = w.constructions.filter((k) => k.companyId === c.id && !k.paused);
  if (mine.length === 0) return;
  const oldest = mine.reduce((a, k) => (k.ticksElapsed > a.ticksElapsed ? k : a));
  if (oldest.ticksElapsed < 14) return;
  const builder = builderOf(w, c), own = builder === c;
  const offices = officesOf(w, builder);
  const n = mine.length;
  const head = `공사 ${n}건이 멈췄습니다`, headEn = `${n} project${n === 1 ? ' is' : 's are'} stalled`;
  if (offices.length === 0) {
    fire(`nobuilder:${c.id}`, c.id, `${head}: ${own ? '' : '왕국에 '}건축사무소가 없습니다.`,
      { kind: 'danger', en: `${headEn}: ${own ? 'you have' : 'the kingdom has'} no construction office.` });
    return;
  }
  // 민간 공사는 약정한 금고(저택·금융가)가 하나라도 비면 포인트를 받지 못한다 (production.ts officeNeed 와 같은 조건)
  if (!own) {
    const byId = new Map(w.buildings.map((b) => [b.id, b] as const));
    const unfunded = (k: Construction) => {
      if (!k.funders) return !(c.cash > 0);
      const f = funderShares(k, byId);
      return !f.length || f.some(([o]) => !((o.cash ?? 0) > 0));
    };
    if (mine.every(unfunded)) {
      fire(`nofunds:${c.id}`, c.id, `${head}: 공사비를 낼 금고에 돈이 없습니다.`,
        { kind: 'warn', en: `${headEn}: the treasuries paying for ${n === 1 ? 'it are' : 'them are'} empty.` });
      return;
    }
  }
  if (!offices.every((b) => !b.active || b.last.points <= 0)) return;
  const noStaff = offices.some((b) => b.active && b.last.staffing <= 0);
  const noInputs = !noStaff && offices.some((b) => b.active && b.last.inputFill < 0.5);
  const who = own ? '건축사무소' : '왕국 건축사무소', whoEn = own ? 'Your construction offices' : "The kingdom's construction offices";
  const why = noStaff ? `${who}에 일꾼이 없습니다` : noInputs ? `${who}의 투입재(목재 등)가 없습니다` : `${who}가 멈춰 있습니다`;
  const whyEn = noStaff ? `${whoEn} have no workers` : noInputs ? `${whoEn} have no inputs (timber etc.)` : `${whoEn} are stopped`;
  fire(`nopoints:${c.id}`, c.id, `${head}: ${why}.`,
    { kind: 'warn', regionId: offices[0].regionId, buildingId: offices[0].id, en: `${headEn}: ${whyEn}.` });
}

/** 지역 알림(기상 조건·기아)은 그 지역 왕국의 왕실에게만 간다 */
function regionAlerts(w: World, fire: Fire) {
  const crownOf = (r: Region) => w.kingdoms.find((k) => k.id === r.kingdomId)?.governmentId ?? null;
  // 기상 조건: 지난 점검 뒤에 새로 걸린 조건마다 한 번 (조건은 날짜로 다시 계산하므로 따로 기억하지 않는다)
  for (const r of w.regions) {
    const now = harvestCondition(w, r.id);
    if (!now) continue;
    const before = harvestCondition(w, r.id, w.tick - TICKS_PER_WEEK);
    if (before && before.origin === now.origin && before.start === now.start) continue;
    logEvent(w, crownOf(r), `${r.name} ${harvestLabel(w, r.id)}`, { kind: 'warn', regionId: r.id, en: `${regionNameEn(r.id)} ${harvestLabel(w, r.id, true)}` });
  }
  // 기아는 부가 아니라 식량 충족률로 판단한다. 소작농은 원래 배를 곯으므로 더 심할 때만 알린다.
  // kind 는 'warn': 화면의 '위험 알림에 멈춤'(danger)으로 게임을 멈추지 않는다 (2026-11-20 사용자)
  for (const r of w.regions) {
    for (const cls of ['unskilled', 'farmer', 'peasant'] as const) {
      const h = r.households[cls];
      const line = cls === 'peasant' ? 0.6 : 0.8;
      if (h.population >= 5000 && h.food < line) {
        const food = Math.round(h.food * 100);
        fire(`famine:${r.id}:${cls}`, crownOf(r),
          `${r.name}의 ${STARVING_KO[cls]} 굶고 있습니다(식량 충족 ${food}%). 인구가 줄어듭니다.`,
          { kind: 'warn', regionId: r.id, en: `${CLASS_DEFS[cls].nameEn} in ${regionNameEn(r.id)} are starving (food ${food}%). The population is shrinking.` }, TICKS_PER_WEEK * 8);
      }
    }
  }
}
