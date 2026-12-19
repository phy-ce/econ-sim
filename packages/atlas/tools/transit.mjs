// One shipment is one trading post's share. Stale cargo already reached its destination.
export function inTransit({buildings,traders}){
  const origins=new Map()
  for(const b of buildings)if(b.typeId==='trading_post')origins.set(b.id,b.regionId)
  const routes={}
  for(const {post,to,good,q,stale} of traders.shipments){
    const from=origins.get(post)
    if(stale||from===undefined||from===to||!(q>0))continue
    const key=from+':'+to
    const route=routes[key]??={from,to,quantity:0,goods:{}}
    route.quantity+=q
    route.goods[good]=(route.goods[good]??0)+q
  }
  return routes
}
