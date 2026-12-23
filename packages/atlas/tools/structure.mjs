import {BUILDING_BY_ID,GOOD_IDS,GOODS,INDUSTRIES,industryOf} from '../../sim/src/data.ts'
import {isGovernment,kingdomGdp,slots,TRADING_POST} from '../../sim/src/index.ts'

const CREW=['unskilled','farmer','skilled','expert']
const SECTORS=[['subsistence','소작'],...['primary','processing','heavy','luxury','transport'].map(id=>[id,INDUSTRIES[id].name]),['trade','교역'],['public','정부·건설']]

function sectorOf(b){
  if(b.typeId==='subsistence')return 'subsistence'
  if(b.typeId===TRADING_POST)return 'trade'
  return isGovernment(b.typeId)?'public':industryOf(b.typeId,b.methodId)
}

// Yesterday's output less materials. Tenants count their harvest and public offices their wages.
function valueAdded(b,market){
  if(b.typeId==='subsistence')return Object.entries(b.last.output).reduce((sum,[g,q])=>sum+q*market[g].price,0)
  return isGovernment(b.typeId)?b.last.wageCost:b.last.revenue-b.last.inputCost
}

function realmStructure(w,k){
  const regions=new Map(w.regions.filter(r=>r.kingdomId===k.id).map(r=>[r.id,r]))
  const sectors=new Map(SECTORS.map(([id,name])=>[id,{id,name,workers:0,filled:0,slots:0,value:0,profit:0,levels:0,types:new Map()}]))
  const typeRow=(sector,id)=>{
    if(!sector.types.has(id))sector.types.set(id,{id,name:BUILDING_BY_ID[id].name,levels:0,building:0,workers:0,filled:0,slots:0,use:0,profit:0})
    return sector.types.get(id)
  }
  for(const b of w.buildings){
    const region=regions.get(b.regionId), sector=region&&sectors.get(sectorOf(b))
    if(!sector)continue
    const tenant=b.typeId==='subsistence'
    const workers=tenant?b.tenants??0:CREW.reduce((sum,s)=>sum+b.employed[s],0)
    const jobs=tenant?workers:CREW.reduce((sum,s)=>sum+slots(b,s),0)
    const type=typeRow(sector,b.typeId)
    for(const row of [sector,type]){row.workers+=workers;row.filled+=Math.min(workers,jobs);row.slots+=jobs;row.levels+=b.level;row.profit+=tenant?0:b.profitEma}
    type.use+=b.level*b.utilization
    sector.value+=valueAdded(b,region.market)
  }
  for(const job of w.constructions){
    if(!regions.has(job.regionId))continue
    const sector=sectors.get(sectorOf(job))
    if(sector)typeRow(sector,job.typeId).building+=job.levels??1
  }
  const goods=GOOD_IDS.flatMap(id=>{
    let supply=0,demand=0,price=0,weight=0
    for(const r of regions.values()){
      if(r.lockedGoods.includes(id))continue
      const m=r.market[id], flow=m.supplyEma+m.demandEma
      supply+=m.supplyEma;demand+=m.demandEma;price+=m.price*flow;weight+=flow
    }
    return weight>1?[{id,name:GOODS[id].name,supply,demand,price:price/weight/GOODS[id].basePrice}]:[]
  })
  const rows=[...sectors.values()].map(s=>({...s,types:[...s.types.values()].map(t=>({...t,use:t.levels?t.use/t.levels:0}))
    .sort((a,b)=>b.workers-a.workers||b.building-a.building)})).filter(s=>s.types.length)
  const paid=rows.filter(s=>s.id!=='subsistence')
  const total=(list,key)=>list.reduce((sum,s)=>sum+s[key],0)
  return {id:k.id,name:k.name,gdp:kingdomGdp(w,k.id),workers:total(rows,'workers'),value:total(rows.filter(s=>s.value>0),'value'),
    wageShare:total(rows,'workers')?total(paid,'workers')/total(rows,'workers'):0,
    staffing:total(paid,'slots')?total(paid,'filled')/total(paid,'slots'):0,sectors:rows,goods}
}

export const structure=(w,home)=>({home,realms:w.kingdoms.map(k=>realmStructure(w,k))})
