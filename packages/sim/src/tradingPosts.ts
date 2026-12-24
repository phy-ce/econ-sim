import { BUILDING_BY_ID, GOODS, GOOD_IDS, TICKS_PER_YEAR, TUNE, TRADING_POST, tradeReserveOf } from './data';
import { CARTAGE_RATE, GOODS_PER_FREIGHT, RAIL_RATE, companyById, newBuilding, knowsTech, wageCostOf, wagesAt } from './economy';
import { constructionEstimate } from './construction';
import { landFree } from './land';
import { borderCost } from './kingdoms';
import { applyCommand, orderFreightFacility } from './commands';
import { moveTierLevels } from './production';
import type { Building, MethodDef, Region, World } from './types';

// Estimate the best partner per good before either end has a working quay.
// Split the spread between the two desks and limit purchases to the sea budget.
function seaMargin(w: World, r: Region, capital: number, capacity: number) {
  const offers = [];
  for (const good of GOOD_IDS) {
    if (GOODS[good].perishable) continue;
    let best = { margin: 0, volume: 0, cost: 1 };
    for (const other of w.regions) {
      if (other === r || !other.tradeLinks?.port) continue;
      const legs = r.tradeLinks?.island === other.tradeLinks.island ? 2 : 3;
      for (const [from,to] of [[r,other],[other,r]]) {
        const a = from.market[good], b = to.market[good];
        const cost = a.price * (1 + borderCost(w,from.id,to.id,good));
        const margin = (b.price - cost - legs * GOODS.sea_transport.basePrice / GOODS_PER_FREIGHT) / 2;
        const volume = Math.min(a.supplyEma, b.demandEma);
        if (margin * volume > best.margin * best.volume) best = { margin, volume, cost };
      }
    }
    if (best.margin > 0) offers.push(best);
  }
  let profit = 0, funds = capital * .4;
  for (const o of offers.sort((a,b) => b.margin/b.cost - a.margin/a.cost)) {
    const q = Math.min(o.volume, funds/o.cost, capacity);
    profit += q * o.margin;
    funds -= q * o.cost;
    capacity -= q;
  }
  return profit;
}

type Freight = 'harbor' | 'railway';

export function managedFreight(w: World, b: Building) {
  return w.config.atlasTiers && (b.typeId === 'harbor' || b.typeId === 'railway') &&
    w.buildings.some(p => p.typeId === TRADING_POST && b.owners?.[p.id] === b.level);
}

// Compare whole networks before and after changing one level. Existing public
// capacity also serves local demand, but the desk can only retire its own units.
function assess(w: World, r: Region, post: Building, type: Freight) {
  const firm = companyById(w,post.companyId)!;
  const methods = BUILDING_BY_ID[type].methods;
  const output = type === 'harbor' ? 'sea_transport' : 'transport';
  const sites = w.buildings.filter(b => b.regionId === r.id && b.typeId === type);
  const units = (m: MethodDef) => m.outputs[output] ?? 0;
  const running = (m: MethodDef) => wageCostOf(m,wagesAt(firm,type,w,r.id),false)
    + GOOD_IDS.reduce((sum,g) => sum + (m.inputs[g] ?? 0) * r.market[g].price, 0);
  const capital = constructionEstimate(w,firm,type).cost / TICKS_PER_YEAR;
  const capacity = sites.reduce((n,b) => n + (b.active ? b.level * units(methods.find(m => m.id === b.methodId)!) : 0),0);
  // Price gaps can justify opening a route. Once open, idle capacity is
  // evidence against adding more, even if the speculative spread is large.
  const busy = capacity === 0 || r.market[output].demandEma >= capacity * .8;
  const value = (n: number) => type === 'harbor'
    ? seaMargin(w,r,post.cash ?? 0,Math.max(0,busy ? n : Math.min(n,capacity)) * GOODS_PER_FREIGHT)
    : Math.min(Math.max(0,n),r.market.transport.demandEma) * GOODS_PER_FREIGHT * (CARTAGE_RATE - RAIL_RATE);
  const current = value(capacity);
  const gain = (m: MethodDef) => value(capacity + units(m)) - current - running(m) - capital;
  return {firm, methods, sites, units, running, capital, capacity, value, current, gain};
}

export function freightSurplus(w: World, r: Region, post: Building, type: Freight) {
  return assess(w,r,post,type).gain(BUILDING_BY_ID[type].methods[0]);
}

interface FreightOption { type: Freight; method: string; gain: number; upgradeId?: number }

/** 무역회사마다 이득이 가장 큰 항구·철도 공사 하나를 맡긴다 */
export function investInFreight(w: World) {
  if (!w.config.atlasTiers) return;
  for (const r of w.regions) {
    if (!r.tradeLinks) continue;
    const post = w.buildings.find(b => b.regionId === r.id && b.typeId === TRADING_POST);
    if (!post || !post.active || post.shrinking) continue;
    const options = [...freightOptions(w,r,post,'harbor'), ...freightOptions(w,r,post,'railway')];
    for (const o of options.sort((a,b) => b.gain - a.gain)) {
      if (orderFreightFacility(w,post.id,o.type,o.method,o.upgradeId)) break;
    }
  }
}

/** 이득이 나는 새 시설과 승급. 오래 손해 본 자기 시설은 여기서 1레벨 헌다 */
function freightOptions(w: World, r: Region, post: Building, type: Freight): FreightOption[] {
  if (type === 'harbor' && !r.tradeLinks?.port) return [];
  // Reprice after the outstanding change completes, including manual orders.
  if (w.constructions.some(k => k.regionId === r.id && k.typeId === type)) return [];
  const a = assess(w,r,post,type);
  if (a.firm.state || a.firm.isPlayer || a.sites.some(b => b.shrinking)) return [];
  const choices: FreightOption[] = [];
  for (const m of a.methods) if (knowsTech(a.firm,m.tech)) choices.push({type, method:m.id, gain:a.gain(m)});
  let retire: Building | undefined;
  for (const b of a.sites) {
    if (b.companyId !== post.companyId || b.owners?.[post.id] !== b.level) continue;
    const i = a.methods.findIndex(m => m.id === b.methodId);
    const m = a.methods[i], next = a.methods[i+1];
    const without = a.capacity - (b.active ? a.units(m) : 0);
    const avoidable = a.running(m);
    const benefit = a.current - a.value(without);
    // Construction is sunk. Only sustained avoidable losses justify removal.
    if (benefit < avoidable && b.profitEma < 0) b.negWeeks = (b.negWeeks ?? 0) + 1;
    else b.negWeeks = 0;
    if (b.negWeeks >= TUNE.shrinkWeeks) retire = b;
    if (next && knowsTech(a.firm,next.tech)) {
      const gain = a.value(without + a.units(next)) - a.current + avoidable - a.running(next) - a.capital / 2;
      choices.push({type, method:next.id, gain, upgradeId:b.id});
    }
  }
  if (retire && !(post.profitEma > 0 && choices.some(o => o.upgradeId === retire.id && o.gain > 0))) {
    if (!applyCommand(w,post.companyId,{type:'demolish',buildingId:retire.id,levels:1})) retire.negWeeks = 0;
    return [];
  }
  return post.profitEma > 0 ? choices.filter(o => o.gain > 0) : [];
}

// Grow in place using the private firm's cash. No construction slot, free
// working capital or additional building record for a level increase.
export function growTradingPosts(w: World) {
  if (!w.config.atlasTiers || w.tick % 7) return;
  for (const r of w.regions) {
    const firm = w.companies.find(c => c.kingdomId === r.kingdomId && !c.state);
    if (!firm) continue;
    let existing = w.buildings.find(b => b.regionId===r.id && b.typeId===TRADING_POST);
    const method = BUILDING_BY_ID[TRADING_POST].methods.filter(m=>knowsTech(firm,m.tech)).at(-1)!;
    const reserve = tradeReserveOf(method.id);
    if (existing && existing.companyId === firm.id && existing.methodId !== method.id) existing = moveTierLevels(w,existing,method.id,existing.level);
    if (existing && (existing.companyId !== firm.id || existing.shrinking || !existing.active || !r.trade || r.trade.cut < reserve*.25 || existing.profitEma <= 0)) continue;
    if (!existing && !r.tradeLinks?.port && !(r.trade && r.trade.cut>0)) continue;
    if (landFree(w,r.id,'plot') < 1 || firm.cash < reserve*2) continue;
    if (w.constructions.some(k=>k.typeId===TRADING_POST && k.regionId===r.id)) continue;
    const b = existing ?? newBuilding(w.nextId++, TRADING_POST,r.id,firm.id,method.id,0,false);
    if (!existing) w.buildings.push(b);
    firm.cash -= reserve;
    b.cash = (b.cash??0)+reserve;
    b.level++;
    b.builtTick=w.tick;
  }
}
