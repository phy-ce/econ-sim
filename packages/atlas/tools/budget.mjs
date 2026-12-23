import {budgetDrill,budgetPreview,TICKS_PER_WEEK,BUILDING_BY_ID,CLASS_DEFS,GOODS} from '../../sim/src/index.ts'

import {welfareCapDaily} from '../../sim/src/welfare.ts'

// Forecast and drill-down use the same rows, including the statutory welfare cap.
function forecast(world,kingdom,key,steps){
  const detail=budgetDrill(world,kingdom.id,key,steps)
  if(key==='interest')detail.rows[0].weekly=-detail.debt*detail.dailyRate*TICKS_PER_WEEK
  let weekly=detail.rows.reduce((sum,row)=>sum+row.weekly,0)
  if(key==='welfare'){
    const cap=welfareCapDaily(kingdom,steps.welfare)*TICKS_PER_WEEK
    if(-weekly>cap){
      for(const row of detail.rows)row.weekly*=cap/-weekly
      detail.capped=true
      weekly=-cap
    }
  }
  return {...detail,weekly,smoothing:0}
}

function actual(k){
  const a=k.lastBudget
  if(!a)return null
  return {tax:a.revenue-(a.tariffs??0)-(a.mint??0),tariffs:a.tariffs??0,mint:a.mint??0,
    wages:-a.wages,stateFirms:a.firms??0,build:-(a.build??0),goods:-a.goods,interest:-a.interest,welfare:-(a.welfare??0)}
}

export function weeklyBudget(world,kid){
  const k=world.kingdoms.find(r=>r.id===kid)
  const result=budgetPreview(world,kid,{},(key,steps)=>forecast(world,k,key,steps).weekly)
  const last=actual(k)
  if(last)result.lastNet=Object.values(last).reduce((a,b)=>a+b,0)
  return result
}

const parts={base:'기본액',gdp:'주간 총생산 연동',wage:'사무소 임금',other:'원료와 이익',interest:'국채 이자'}
export function budgetDetail(world,kingdomId,key,secondary=false){
  const k=world.kingdoms.find(r=>r.id===kingdomId)
  const detail=forecast(world,k,key,k.budget)
  detail.lastWeek=actual(k)?.[key]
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
  return {...summary,preview:detail.weekly,items,alternate:!!alternate,secondary}
}
