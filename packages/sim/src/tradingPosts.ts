import { BUILDING_BY_ID, TRADING_POST, tradeReserveOf } from './data';
import { landFree, newBuilding, knowsTech } from './economy';
import type { World } from './types';

// Grow in place using the private firm's cash. No construction slot, free
// working capital or additional building record for a level increase.
export function growTradingPosts(w: World) {
  if (!w.config.atlasTiers || w.tick % 7) return;
  for (const r of w.regions) {
    const firm = w.companies.find(c => c.kingdomId === r.kingdomId && !c.state);
    if (!firm) continue;
    const existing = w.buildings.find(b => b.regionId===r.id && b.typeId===TRADING_POST);
    const method = BUILDING_BY_ID[TRADING_POST].methods.filter(m=>knowsTech(firm,m.tech)).at(-1)!;
    const reserve = tradeReserveOf(method.id);
    if (existing && existing.companyId === firm.id && existing.methodId !== method.id) existing.methodId = method.id;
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
