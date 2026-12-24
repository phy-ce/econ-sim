// 교역: 화물 주문, 해상 시장, 무역소 주문
import { GOOD_IDS, GOODS, TRADING_POST, tradeReserveOf } from './data';
import { CARTAGE_RATE, GOODS_PER_FREIGHT, shippingRate } from './economy';
import { borderDuties, payBorderDuties } from './kingdoms';
import { payProf } from './pops';
import { clamp } from './rng';
import { crewOf } from './types';
import type { Building, Company, GoodId, MarketGood, Region, Shipment, World } from './types';
import type { Payer, Order, Book, RegionDay } from './market';
import { mkey, dayOf, askPrice, noteMiss, planDay } from './market';
import { GOOD_INDEX, NG } from './needs';

// ---------------------------------------------------------------- 운송과 교역

export function charge(_w: World, payer: Payer, amount: number) {
  switch (payer.kind) {
    case 'company': payer.c.cash -= amount; break;
    case 'posts': {
      // 금고 비율대로 나누고, 마지막 무역소가 남은 몫을 내서 낸 돈의 합이 amount 와 같다
      const { posts, shares } = payer;
      let rest = amount;
      for (let i = 0; i < posts.length; i++) {
        const pay = i === posts.length - 1 ? rest : amount * shares[i];
        posts[i].cash = (posts[i].cash ?? 0) - pay;
        rest -= pay;
      }
      break;
    }
  }
}

/** 사용할 수 있는 물품 목록에 없는 상품은 그 지역에 팔지도 않는다 */
export const unknownGood = (w: World, r: Region, g: GoodId) => !!w.config.households && r.lockedGoods.includes(g);

/** Atlas charges for settled units. Legacy simulations pass their historical order value. */
export function transportOrder(w: World, regionId: number, units: number, payer: Payer, src: string, good: 'transport' | 'sea_transport' = 'transport'): Order {
  const per = 1 / GOODS_PER_FREIGHT;
  return {
    src, regionId, good, qty: units * per, payer,
    miss: (q) => {
      const fee = (q / per) * CARTAGE_RATE;
      if (fee <= 1e-9) return;
      charge(w, payer, fee);
      payProf(w, regionId, 'unskilled', fee);
    },
  };
}

/** 운송비와 관세를 넘는 가격 차 1%당 평균 유통량의 몇 %를 옮기는가 */
export const SHIP_RATE = 10;
/** 팔리지 않은 무역소 화물이 하루에 상하는 비율 */
export const CARGO_DECAY = 0.02;
/** 묵은 화물이 이만큼(단위) 아래로 줄면 없어진다 */
export const CARGO_MIN = 1;

/**
 * 무역소 화물의 시장(mkey)별 수량 합 (화물 순서대로). 화물 목록은 이 파일만 바꾸고, updatePrices 뒤로 다음 날 addTraderOrders 까지는
 * 그대로라 같은 목록(같은 배열·같은 길이)이면 센 것을 다시 쓴다. 세계마다 따로다 (불러오면 새로 센다)
 */
const shipSums = new WeakMap<World, { list: Shipment[]; n: number; sums: number[] }>();
export function shipmentSums(w: World): number[] {
  const list = w.traders.shipments;
  const c = shipSums.get(w);
  if (c && c.list === list && c.n === list.length) return c.sums;
  const sums: number[] = [];
  for (const sh of list) { const k = mkey(sh.to, sh.good); sums[k] = (sums[k] ?? 0) + sh.q; }
  shipSums.set(w, { list, n: list.length, sums });
  return sums;
}

/** 지역 교역 기록(Region.trade)의 하루 이동평균 비율 */
const TRADE_EMA = 0.05;

/** 무역소 금고 중 그날 매입에 쓸 수 있는 돈: 금고 × 가동률 × 작업 인원 (꺼졌으면 0). 일꾼이 장사를 굴린다 */
export function postUsable(b: Building): number {
  return b.active ? Math.max(0, b.cash ?? 0) * b.utilization * Math.min(1, Math.max(0, crewOf(b))) : 0;
}

/** 무역소 금고 상한: 레벨 × 지금 방식의 레벨당 유보액 */
export function postCap(b: Building): number {
  return b.level * tradeReserveOf(b.methodId);
}

// Trade decisions are scheduled by desk. Affordability, embargoes and loss checks
// still apply to each shipment. Missing keys on later days mean no planned trade.
function tradeTarget(w: World, r: Region, key: string, target: number) {
  if (!w.config.atlasTiers || w.tick < 0) return target;
  const plan = r.tradePlan!;
  const quantities = plan.quantities;
  if (plan.started === w.tick) {
    if (target > 0) quantities[key] = target;
    return target;
  }
  return quantities[key] ?? 0;
}

/** 무역회사의 주문가: 어제 같은 거래에서 못 산 비율로 정하고, cap(도착지 값에서 운임·관세를 뺀 값)을 넘기지 않는다 */
function deskBid(d: RegionDay, g: GoodId, route: string, cap: number): { price?: number; note?: (missed: number) => void } {
  if (d.band === undefined) return {};
  const key = `${route}:${g}`;
  return { price: askPrice(d, GOOD_INDEX[g], d.r.missed?.[key], cap), note: (m) => noteMiss(d.r.missed ??= {}, key, m) };
}

// Each port uses its island's exchange. Older campaigns share a single market.
function oceanOrders(w: World, book: Book, days: RegionDay[], ports: Region[], incoming: number[]) {
  const west=ports.filter(r=>r.tradeLinks?.island!==2);
  const east=ports.filter(r=>r.tradeLinks?.island===2);
  const a: NonNullable<World["traders"]["ocean"]> = w.traders.ocean??={market:{},lots:[]};
  const local=clearBasin(w,book,days,west,incoming,a);
  if (!east.length) return;
  const b: NonNullable<World["traders"]["ocean"]> = w.traders.eastOcean??={market:{},lots:[]};
  const remote=clearBasin(w,book,days,east,incoming,b);
  // Both local auctions clear first. A buyer can then cover unmet demand
  // from yesterday's foreign listings, paying for both legs of the voyage.
  for (const [origin,source,destination,orders] of [[0,a,b,remote],[-1,b,a,local]] as const) {
    for (const {d,good,missing} of orders) {
      const quote=source.market[good], target=destination.market[good];
      if (!quote || !target || quote.price+d.rate>=target.price) continue;
      let left=Math.min(missing,tradeTarget(w,d.r,'remote:'+good,missing));
      for (const lot of source.lots) {
        if (lot.good!==good || lot.tick>=w.tick || lot.q<=0 || left<=0) continue;
        const duties=borderDuties(w,lot.from,d.r.id,good);
        const tariff=duties.total;
        const unit=quote.price*(1+tariff)+2*d.rate;
        if (!Number.isFinite(unit) || unit>=d.r.market[good].price) continue;
        const q=Math.min(left,d.capacity/2,lot.q,d.funds/unit);
        if (q<=1e-6) continue;
        const value=q*quote.price;
        charge(w,d.payer,value*(1+tariff));
        const seller=w.buildings.find(b=>b.id===lot.post);
        if (seller) seller.cash=(seller.cash??0)+value;
        else w.fund+=value;
        if (tariff) payBorderDuties(w,lot.from,d.r.id,good,value,duties);
        book.orders.push(transportOrder(w,d.r.id,2*q,d.payer,'trader','sea_transport'));
        (book.oceanArrivals??=[]).push({good,to:d.r.id,q,post:d.post.id,viaOcean:true,fromMarket:origin});
        d.funds-=unit*q;
        d.capacity-=2*q;
        lot.q-=q;
        left-=q;
        quote.inventory=Math.max(0,quote.inventory-q);
        quote.demand+=q;
        quote.sold+=q;
        target.supply+=q;
        target.sold+=q;
      }
    }
    source.lots=source.lots.filter(l=>l.q>0);
  }
}

function clearBasin(w: World, book: Book, days: RegionDay[], ports: Region[], incoming: number[], ocean: NonNullable<World['traders']['ocean']>) {
  const agents = w.buildings.filter(b => b.typeId === TRADING_POST && postUsable(b) > 0);
  const desks = ports.flatMap(r => {
    const post = agents.find(b => b.regionId === r.id);
    if (!post) return [];
    const payer: Payer = { kind: 'posts', posts: [post], shares: [1] };
    const capacity = w.buildings.filter(b=>b.regionId===r.id && b.typeId==='harbor').reduce((n,b)=>n+(b.outStock.sea_transport??0),0)*GOODS_PER_FREIGHT;
    return [{ r, post, payer, wish: 0, cut: 0, funds: postUsable(post)*0.4, rate: r.market.sea_transport.price/GOODS_PER_FREIGHT, capacity }];
  });
  const unfilled: {d: typeof desks[number];good:GoodId;missing:number}[]=[];
  if (!ports.length) return unfilled;
  for (const good of GOOD_IDS) {
    if (GOODS[good].perishable) continue;
    const mean = ports.reduce((v,r) => v + r.market[good].price, 0) / ports.length;
    const last = ocean.market[good];
    const price = last ? clamp(last.price * (1 + 0.06 * (last.demand-last.supply) / Math.max(1,last.demand+last.supply)), mean*.8, mean*1.2) : mean;
    const quote = ocean.market[good] = {price, supply: 0, demand: 0, sold: 0, inventory: 0};
    if (last?.recentFlows) ocean.market[good]!.recentFlows = last.recentFlows;
    const lots = ocean.lots.filter(l => l.good === good);
    for (const lot of lots) quote.supply += lot.q;
    const orders = desks.map(d => {
      const m = d.r.market[good];
      const unmet = Math.max(0,m.demandEma-m.supplyEma-(incoming[mkey(d.r.id,good)]??0));
      const gap = (m.price-d.rate) / price - 1;
      const target = tradeTarget(w,d.r,'buy:'+good,Math.min(unmet + m.demandEma*.05,Math.max(0,gap)*m.demandEma*SHIP_RATE));
      const wish = gap > 0 ? Math.min(d.funds/(price+d.rate),target) : 0;
      const qty = unknownGood(w, d.r, good) ? 0 : Math.min(d.capacity,wish);
      d.wish += wish; d.cut += wish-qty;
      quote.demand += qty;
      return { d, qty, gap };
    }).sort((a,b) => b.gap-a.gap);
    // Only yesterday's listings and older stock can be bought today.
    for (const {d,qty,gap} of orders) {
      let left = qty;
      for (const lot of lots) {
        if (left <= 0 || lot.from === d.r.id || lot.q <= 0) continue;
        const duties = borderDuties(w,lot.from,d.r.id,good);
        const tariff = duties.total;
        if (!Number.isFinite(tariff) || gap <= tariff) continue;
        const q = Math.min(left,lot.q,d.funds/(price*(1+tariff)+d.rate));
        if (q <= 1e-6) continue;
        const value = q * price;
        charge(w,d.payer,value*(1+tariff));
        const seller = w.buildings.find(b => b.id===lot.post);
        if (seller) seller.cash = (seller.cash??0)+value;
        else w.fund += value;
        if (tariff) payBorderDuties(w,lot.from,d.r.id,good,value,duties);
        d.funds -= value*(1+tariff)+q*d.rate;
        d.capacity -= q;
        book.orders.push(transportOrder(w,d.r.id,q,d.payer,'trader','sea_transport'));
        (book.oceanArrivals ??= []).push({good,to:d.r.id,q,post:d.post.id,viaOcean:true});
        lot.q -= q;
        left -= q;
        quote.sold += q;
      }
      if (left>0) unfilled.push({d,good,missing:left});
    }
    for (const lot of lots) {
      lot.q *= 1-CARGO_DECAY;
      if (lot.q < CARGO_MIN) lot.q=0;
      quote.inventory += lot.q;
    }
    for (const d of desks) {
      const m = d.r.market[good];
      const gap = (price-d.rate) / m.price - 1;
      if (gap <= 0 || d.funds <= 0) continue;
      const need = Math.max(0, quote.demand-quote.inventory);
      const target = tradeTarget(w,d.r,'sell:'+good,Math.min(m.supplyEma*.5, need + Math.max(0,m.supplyEma*.03-quote.inventory),
        SHIP_RATE*gap*m.supplyEma));
      const wish = Math.min(target,d.funds/price);
      const qty = Math.min(wish,d.capacity);
      d.wish += wish; d.cut += wish-qty;
      if (qty < CARGO_MIN) continue;
      d.funds -= qty*price;
      d.capacity -= qty;
      book.orders.push({src:'trader',regionId:d.r.id,good,qty,payer:d.payer,freight:'sea_transport',
        ...deskBid(dayOf(days,w,d.r.id),good,'sea',price-d.rate),
        fill(q) {
          ocean.lots.push({from:d.r.id,post:d.post.id,good,q,tick:w.tick});
          m.shippedOut += q;
          quote.inventory += q;
        }});
    }
  }
  // 배가 모자라 못 실은 비율이 다음 날 해상 운송의 주문가를 올린다
  for (const d of desks) if (d.wish > 0 || d.r.missed) noteMiss(d.r.missed ??= {}, 'freight:sea_transport', d.wish > 0 ? d.cut/d.wish : 0);
  ocean.lots = ocean.lots.filter(l => l.q > 0);
  return unfilled;
}

/**
 * 이웃 지역 값이 운송비 + 관세보다 더 비싸면 무역소가 싼 쪽에서 사서 다음 날 비싼 쪽에 판다.
 * 그날 지역 a 에서 사는 돈은 a 의 무역소들이 쓸 수 있는 금고(postUsable) 합까지다: 모자라면 그 지역 주문을 같은 비율로 줄이고, 무역소가 없으면 내보내지 않는다.
 * 대금·운임·관세는 그 지역 무역소들이 금고 비율대로 내고, 화물도 그 비율로 나눠 갖는다 (w.buildings 순서). 이웃 무역소의 화물은 무역소가 없는 지역에도 들어온다
 */
export function addTraderOrders(w: World, book: Book, days: RegionDay[]) {
  // 지역마다 무역소와 쓸 수 있는 금고 (w.buildings 순서)
  const postsOf = new Map<number, { posts: Building[]; usable: number[]; total: number }>();
  for (const b of w.buildings) {
    if (b.typeId !== TRADING_POST) continue;
    const u = postUsable(b);
    if (!(u > 0)) continue;
    let e = postsOf.get(b.regionId);
    if (!e) postsOf.set(b.regionId, (e = { posts: [], usable: [], total: 0 }));
    e.posts.push(b); e.usable.push(u); e.total += u;
  }
  // 시장(mkey)별 합계는 mkey 위치의 배열로 센다
  if (w.config.atlasTiers && w.tick >= 0) {
    for (const r of w.regions) {
      const day = planDay(w, r.id);
      if (r.tradePlan?.day !== day) r.tradePlan = {day, started: w.tick, quantities: {}};
    }
  }
  const inTransitOf = shipmentSums(w);
  const ports = w.regions.filter(r => r.tradeLinks?.port);
  if (ports.length) oceanOrders(w, book, days, ports, inTransitOf);
  for (const a of w.regions) {
    const pending: { o: Order; tariff: number; ship: number; multiplier: number; ma: MarketGood; gap: number }[] = [];
    const here = postsOf.get(a.id);
    const posts = here?.posts ?? [], shares = here ? here.usable.map((u) => u / here.total) : [];
    const payer: Payer = { kind: 'posts', posts, shares };
    const baseRate = shippingRate(w, a.id);
    for (const nb of a.tradeLinks?.destinations ?? a.neighbors) {
      const multiplier = 1;
      const b = dayOf(days, w, nb).r;
      for (let gi = 0; gi < NG; gi++) {
        const g = GOOD_IDS[gi];
        if (GOODS[g].perishable || unknownGood(w, b, g)) continue;
        const ma = a.market[g], mb = b.market[g];
        const ship = a.tradeLinks ? baseRate / ma.price : baseRate;
        const duties = borderDuties(w, a.id, b.id, g);
        const tariff = duties.total;
        if (!Number.isFinite(tariff)) continue;
        const rate = ship + tariff;
        const gap = a.tradeLinks ? (mb.price-baseRate)/(ma.price*(1+tariff))-1 : (mb.price * (1 - rate)) / ma.price - 1;
        if (gap <= 0) continue;
        const inTransit = inTransitOf[b.id * NG + gi] ?? 0;
        const unmet = Math.max(0, mb.demandEma - mb.supplyEma - inTransit);
        const flow = Math.max(ma.supplyEma, mb.demandEma);
        const q = tradeTarget(w,a,nb+':'+g,Math.min(SHIP_RATE * gap * flow, unmet * 1.2 + flow * 0.05, ma.supplyEma * 0.9));
        if (q <= 1e-4) continue;
        pending.push({
          tariff, ship, multiplier, ma, gap,
          o: {
            src: 'trader', regionId: a.id, good: g, qty: q, payer,
            ...deskBid(dayOf(days, w, a.id), g, String(b.id), ma.price * (1 + gap)),
            fill: (qq, cost) => {
              // 같은 시장으로 가는 오늘 화물은 산 무역소마다 하나로 합친다 (팔리는 비율·공급 신호·재고가 합과 같다)
              const k = b.id * NG + gi;
              for (let i = 0; i < posts.length; i++) {
                const key = k * 1e9 + posts[i].id;
                const sh = book.fresh.get(key);
                if (sh) sh.q += qq * shares[i];
                else {
                  const s: Shipment = { to: b.id, good: g, q: qq * shares[i], post: posts[i].id };
                  book.fresh.set(key, s);
                  w.traders.shipments.push(s);
                }
              }
              ma.shippedOut += qq;
              const duty = cost * tariff;
              if (duty > 0) { charge(w, payer, duty); payBorderDuties(w, a.id, b.id, g, cost, duties); }
            },
          },
        });
      }
    }
    // 이 지역 주문 전체의 값(매입 + 운임 + 관세)과 기대 이익. 금고가 모자라면 같은 비율로 줄인다
    let cost = 0, gain = 0;
    for (const { o, tariff, ship: sr, ma, gap } of pending) { const v = o.qty * ma.price; cost = cost + (o.price === undefined ? v * (1 + sr + tariff) : v * sr * (1 + (dayOf(days, w, a.id).band ?? 0) / 100) + o.qty * o.price * (1 + tariff)); gain = gain + v * gap; }
    const total = (here?.total ?? 0) * (a.tradeLinks?.port && w.buildings.some(b=>b.regionId===a.id && b.typeId==='harbor' && b.active) ? .6 : 1);
    const scale = cost > 0 ? Math.min(1, total / cost) : 1;
    // AI 판단용 기록: 산 주문액, 금고가 모자라 잘린 주문액, 기대 이익률 (하루 이동평균)
    const buy = cost * scale, cut = cost - buy;
    const t = a.trade;
    if (!t) a.trade = { buy, cut, margin: cost > 0 ? gain / cost : 0 };
    else {
      t.buy = t.buy * (1 - TRADE_EMA) + buy * TRADE_EMA;
      t.cut = t.cut * (1 - TRADE_EMA) + cut * TRADE_EMA;
      // 이익률은 주문이 있는 날만 따라간다
      if (cost > 0) t.margin = t.margin * (1 - TRADE_EMA) + (gain / cost) * TRADE_EMA;
    }
    if (!here) continue;
    for (const { o, ma, multiplier } of pending) {
      o.qty *= scale;
      if (o.qty <= 1e-6) continue;
      book.orders.push(o);
      if (a.tradeLinks) o.freight = 'transport';
      else book.orders.push(transportOrder(w, o.regionId, o.qty * ma.price * multiplier, payer, 'trader'));
    }
  }
}

/**
 * 무역소 금고 정산 (매일, 체결과 결제가 끝난 뒤): 금고가 상한(postCap)을 넘으면 넘는 돈을 회사로 보낸다 (그 건물 매출, 다른 건물처럼 임금·배당에 쓰인다).
 * 헐려서 레벨이 줄어도 같은 규칙으로 넘는 돈이 나간다
 */
export function settlePosts(w: World, companyOf: Map<number, Company>) {
  for (const b of w.buildings) {
    if (b.typeId !== TRADING_POST) continue;
    const over = (b.cash ?? 0) - postCap(b);
    if (!(over > 0)) continue;
    b.cash = (b.cash ?? 0) - over;
    const c = companyOf.get(b.companyId);
    if (c) c.cash += over; else w.fund += over;
    b.last.revenue += over;
  }
}
