import {budgetDrill,roundBudget,BUILDING_BY_ID,CLASS_DEFS,GOODS} from '../../sim/src/index.ts'

const parts={base:'기본액',gdp:'주간 총생산 연동',wage:'사무소 임금',other:'원료와 이익',interest:'국채 이자'}
export function budgetDetail(world,kingdomId,key,secondary=false){
  const detail=budgetDrill(world,kingdomId,key)
  const alternate=detail.byGood??detail.byPartner
  const rows=secondary && alternate ? alternate : detail.rows
  const items=rows.map(r=>{
    const place=r.regionId ? world.regions.find(region=>region.id===r.regionId).name+' · ' : ''
    const name=r.typeId ? BUILDING_BY_ID[r.typeId].name+' #'+r.buildingId :
      r.prof ? CLASS_DEFS[r.prof].name :
      r.group ? (r.group==='poor'?'소작농·실업자':'임금 노동자') :
      r.good ? GOODS[r.good].name :
      r.kingdomId ? world.kingdoms.find(k=>k.id===r.kingdomId).name+' 왕국' : parts[r.part]
    const jobs=r.jobsBy?.map(j=>({name:CLASS_DEFS[j.skill].name,employed:j.employed,perHead:j.perHead}))
    return {...r,name:place+name,jobsBy:jobs}
  }).sort((a,b)=>Math.abs(b.weekly)-Math.abs(a.weekly))
  const {rows:primary,byGood,byPartner,...summary}=detail
  return {...summary,preview:roundBudget(detail.weekly),items,alternate:!!alternate,secondary}
}
