import {BUILDING_BY_ID,CLASS_DEFS,GOODS,getMethod,goodTechs,TECH_BY_ID} from '../../sim/src/index.ts'
import {marketOf,marketPriceHistory,scopeRegions} from '../../client/src/marketScope.ts'
import {production} from './workplace.mjs'
import { levelOwnersOf } from '../../sim/src/ownership.ts'

function ownerLabel(world,b){
  if(b.typeId==='subsistence')return '저택'
  if(b.typeId==='manor'||b.typeId==='finance')return BUILDING_BY_ID[b.typeId].name
  const owners=new Set(levelOwnersOf(world,b).map(o=>o.owner))
  return Object.entries({state:'국가',manor:'저택',finance:'금융가'})
    .filter(([key])=>owners.has(key)).map(([,label])=>label).join(' · ')||'없음'
}

// The simulation posts weekly samples, including a full reset after loading.
export function recentMarkets(previous, {history, resetHistory}) {
  const base = resetHistory ? [] : previous
  if (!history.length) return base
  return base.concat(history.slice(-260)).slice(-260)
}

export function marketSeries(history, region, good, ids=[region]) {
  const points = []
  const samples = history.filter(h=>h.prices)
  const prices = marketPriceHistory(samples,ids,good)
  for (const [i,{tick, price}] of prices.entries()) {
    const stock = ids.reduce((sum,id)=>sum+samples[i].inventory?.[id]?.[good],0)
    if (Number.isFinite(price) && Number.isFinite(stock)) points.push([tick, price, stock])
  }
  return {region, good, points}
}

function demandGate(regions,good) {
  const locked=regions.filter(r=>r.lockedGoods?.includes(good))
  if(!locked.length)return {}
  return {gate:{places:locked.map(r=>r.name),total:regions.length,
    techs:goodTechs(good).map(id=>TECH_BY_ID[id].name)}}
}

function average(m,side){
  const days=m.recentFlows
  return days?.length ? days.reduce((n,d)=>n+d[side],0)/days.length : m[side]
}

export function marketView(world, history, region, good, scope) {
  const key = scope === 'local' ? region : scope
  const regions = scopeRegions(world,key)
  const ids = regions.map(r=>r.id)
  const markets = regions.map(r=>r.market[good])
  const sum = field => markets.reduce((n,m)=>n+(['supply','demand'].includes(field)?average(m,field):m[field]),0)
  const aggregate = marketOf(world,key)
  const item = aggregate[good]
  const locations=new Map(regions.map(r=>[r.id,r.name]))
  const producers=[], consumers=[]
  for(const b of world.buildings){
    if(!locations.has(b.regionId))continue
    const method=getMethod(b.typeId,b.methodId)
    if(!method.outputs[good]&&!method.inputs[good])continue
    const info={id:b.id,region:b.regionId,type:b.typeId,name:locations.get(b.regionId)+' · '+BUILDING_BY_ID[b.typeId].name,
      title:BUILDING_BY_ID[b.typeId].name,owner:ownerLabel(world,b),level:b.level,
      utilization:b.active&&!b.idle?b.utilization:0,profit:b.profitEma}
    if(method.outputs[good])producers.push({...info,amount:b.active&&!b.idle ? b.last.output[good]??0 : 0})
    if(method.inputs[good]){
      const input=production(world,b).inputs.find(item=>item.id===good)
      consumers.push({...info,amount:input.amount,capacity:input.capacity})
    }
  }
  for(const rows of [producers,consumers])rows.sort((a,b)=>b.amount-a.amount||a.id-b.id)
  function sources(side) {
    const totals = Object.create(null)
    const recent = side+'ByEma', daily = side+'By'
    for(const m of markets) {
      const days=m.recentFlows
      if(days?.length){
        for(const day of days)for(const [id,value] of Object.entries(day[daily]??{}))
          totals[id]=(totals[id]??0)+value/days.length
      }else for(const [id,value] of Object.entries(m[recent] ?? m[daily] ?? {}))
        totals[id]=(totals[id]??0)+value
    }
    const averaged=markets.filter(m=>m.recentFlows?.length || m[recent]!=null).length
    const result=breakdown({[averaged ? recent : daily]:totals},side)
    if(averaged && averaged<markets.length)result.mixed=true
    if(markets.every(m=>m.recentFlows?.length))result.days=Math.min(...markets.map(m=>m.recentFlows.length))
    return result
  }
  return {...marketSeries(history,region,good,ids),scope,producers,consumers,
    quotes:Object.entries(aggregate).map(([id,m])=>({
      id,name:GOODS[id].name,price:m.price,base:GOODS[id].basePrice,ratio:m.ratio,
      scale:m.price*(m.demandEma+m.supplyEma)/2,...demandGate(regions,id)
    })),
    supply:sources('supply'),demand:sources('demand'),
    trade:{...demandGate(regions,good),price:item.price,supply:sum('supply'),demand:sum('demand'),sold:sum('sold'),
      inventory:item.inventory,volume:item.volumeEma,inbound:sum('shippedIn'),outbound:sum('shippedOut')}}
}

function describe(key, demand) {
  if (key.startsWith('pop:')) return (CLASS_DEFS[key.slice(4)]?.name ?? '주민') + ' 소비'
  if (key.startsWith('bld:')) return (BUILDING_BY_ID[key.slice(4)]?.name ?? '건물') + (demand ? ' 원료' : ' 생산')
  return ({
    salvage:'철거 자재', subsistence:'소작농 판매', export:'해외 수출',
    import:demand ? '수입 하역' : '해외 수입',
    trader:demand ? '상인 반출' : '상인 화물'
  })[key] ?? '기타'
}

export function breakdown(market, side) {
  const average = market[side+'ByEma']
  const parts = Object.entries(average ?? market[side+'By'] ?? {})
    .filter(([,v]) => v > 0.001).sort((a,b) => b[1]-a[1])
  const total = parts.reduce((sum,[,v]) => sum+v, 0)
  const rows = parts.slice(0,parts.length>6 ? 5 : 6)
    .map(([key,value]) => ({label:describe(key,side==='demand'),value}))
  if (parts.length>6) rows.push({
    label:'기타 '+(parts.length-5)+'개',
    items:parts.slice(5).map(([key,value])=>({label:describe(key,side==='demand'),value})),
    value:parts.slice(5).reduce((sum,[,v]) => sum+v, 0)
  })
  return {total,rows,averaged:average != null}
}

export function marketSummary(market,region={}) {
  return Object.fromEntries(Object.entries(market).map(([id,m]) => [id,{
    price:m.price, demand:average(m,"demand"), supply:average(m,"supply"), inventory:m.inventory, sold:m.sold, auction:m.auction,...demandGate([region],id)
  }]))
}
