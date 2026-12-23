// One shipment is one trading post's share. Stale cargo already reached its destination.
export function inTransit({buildings,traders,tick,regions=[]}){
  const origins=new Map()
  for(const b of buildings)if(b.typeId==='trading_post')origins.set(b.id,b.regionId)
  const routes={}
  function add(from,to,good,q){
    if(from===undefined||from===to||!(q>0))return
    const key=from+':'+to
    const route=routes[key]??={from,to,quantity:0,goods:{}}
    route.quantity+=q
    route.goods[good]=(route.goods[good]??0)+q
  }
  for(const {post,to,good,q,stale,viaOcean,fromMarket} of traders.shipments){
    const hub=regions[to-1]?.tradeLinks?.island===2?-1:0
    if(!stale)add(viaOcean?hub:origins.get(post),to,good,q)
    if(!stale && fromMarket!=null)add(fromMarket,hub,good,q)
  }
  for(const lot of traders.ocean?.lots??[])if(lot.tick===tick-1)add(lot.from,0,lot.good,lot.q)
  for(const lot of traders.eastOcean?.lots??[])if(lot.tick===tick-1)add(lot.from,-1,lot.good,lot.q)
  return routes
}

export function nationalTrade(regions,capitals,transit,links){
  const hub=new Map([[0,0],[-1,-1]])
  const totals=regions.map(()=>({market:{}}))
  for(const id of capitals){
    const members=regions.filter(r=>r.realm===regions[id-1].realm)
    for(const r of members){
      hub.set(r.id,id)
      for(const [key,m] of Object.entries(r.market)){
        const sum=totals[id-1].market[key]??={price:0,demand:0,supply:0,sold:0,inventory:0}
        sum.price+=m.price/members.length
        for(const field of ['demand','supply','sold','inventory'])sum[field]+=m[field]??0
      }
    }
  }
  const flows={},routes=new Map()
  function connect(a,b){
    if(a===b||a==null||b==null)return
    if(a<=0&&b>0||a>0&&b>0&&a>b||a===-1&&b===0)[a,b]=[b,a]
    routes.set(a+':'+b,{a,b,kind:a<=0?'ocean':b>0?'national':'sea'})
  }
  for(const r of regions){
    for(const to of links[r.id-1]?.destinations??[])connect(hub.get(r.id),hub.get(to))
    if(links[r.id-1]?.port)connect(hub.get(r.id),links[r.id-1].island===2?-1:0)
  }
  if(links.some(l=>l?.island===2))connect(0,-1)
  for(const f of Object.values(transit)){
    const a=hub.get(f.from), b=hub.get(f.to)
    if(a===b||a==null||b==null)continue
    connect(a,b)
    const sum=flows[a+':'+b]??={from:a,to:b,quantity:0,goods:{}}
    sum.quantity+=f.quantity
    for(const [id,q] of Object.entries(f.goods))sum.goods[id]=(sum.goods[id]??0)+q
  }
  return {regions:totals,transit:flows,routes:[...routes.values()]}
}
