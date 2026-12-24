import {buildingTier,NEEDS} from '../../sim/src/data.ts'
import {weeklyBudget} from './budget.mjs'
import {DEFAULT_TARIFF,TECHS,BUILDING_BY_ID,getMethod,unlocksOf,researchableTechs,playerCompany,policyStatus,companyNameEn} from '../../sim/src/index.ts'
import {kingdomSchooled} from '../../sim/src/finance.ts'
import {production,workplace} from './workplace.mjs'
import {materialsPerLevel} from '../../sim/src/production.ts'
import {privatizePrice,sellsShares,TUNE,GOODS,creditLimit,isOwnerBuilding,holdingsOf} from '../../sim/src/index.ts'
import {interestGroups,VOTING_NAMES,IG_APPROVAL_CAP,IG_NAMES,igChangeShock} from '../../sim/src/index.ts'
import {ownNewsFilter} from '../../client/src/news.ts'
import {eventDestination} from '../../client/src/eventDestination.ts'
import {trends} from './trends.mjs'
import {structure} from './structure.mjs'
import {ownershipPeople,ownerUnitStats,usesOwnerUnits} from '../../client/src/ownershipPortfolio.ts'
import {CLASS_DEFS} from '../../sim/src/index.ts'
import {ALLOCATION_SUPPORT} from '../../sim/src/allocation.ts'
import {CELLS} from '../../sim/src/household.ts'
import {DEFAULT_ALLOCATION,DEFAULT_PRICE_BAND} from '../../sim/src/types.ts'

function ownershipGroups(w,b){
  const groups=new Map()
  for(const {p,weight} of ownershipPeople(w,b)){
    const key=p.regionId+':'+p.prof
    const row=groups.get(key)??{region:p.regionId,prof:p.prof,name:CLASS_DEFS[p.prof].name,weight:0}
    row.weight+=weight
    groups.set(key,row)
  }
  const rows=Array.from(groups.values()).sort((x,y)=>y.weight-x.weight)
  const stats=usesOwnerUnits(b)?ownerUnitStats(w,b):null
  return {rows,stats}
}
import {buildingEcon,isGovernment,knowsTech,TECH_BY_ID} from '../../sim/src/index.ts'
import {freeLevels,landFree,depositFree,hasBuilder,MAX_LEVELS_PER_PROJECT,MAX_CONCURRENT_CONSTRUCTIONS,MAX_POINTS_PER_LEVEL_DAY,
  TRADING_POST,tradeEscrowPerLevel,BUILDING_TYPES,canBuildType,constructionEstimate} from '../../sim/src/index.ts'

import {availableMethods,estimateAfterEntry,wagesAt} from '../../sim/src/index.ts'

export function buildForecast(w,region,type,levels,methodId){
  const me=playerCompany(w)
  if(!w.regions.some(r=>r.id===region&&r.kingdomId===me.kingdomId)||!BUILDING_BY_ID[type]||
    !Number.isInteger(levels)||levels<1||levels>MAX_LEVELS_PER_PROJECT)return null
  const usable=availableMethods(me,type)
  const method=methodId?usable.find(m=>m.id===methodId):usable[0]
  if(!method||!Object.keys(method.outputs).length)return null
  const estimate=estimateAfterEntry(w,region,type,method.id,wagesAt(me,type,w,region),levels,'shared')
  const profit=estimate.profit*levels
  const cost=constructionEstimate(w,me,type).cost*levels
  return {region,type,levels,method:method.name,profit,payback:profit>0&&Number.isFinite(cost)?Math.ceil(cost/profit):null,
    revenue:estimate.revenue*levels,inputs:estimate.inputCost*levels,wages:estimate.wageCost*levels,
    priceChange:estimate.outputPriceChange,utilization:estimate.utilization,fill:estimate.inputFill,
    bottleneck:estimate.bottleneck?GOODS[estimate.bottleneck].name:null}
}

export function catalogue(w,me){
  const slots=MAX_CONCURRENT_CONSTRUCTIONS-w.constructions.filter(j=>j.companyId===me.id).length
  const office=hasBuilder(w,me)
  const buildable=BUILDING_TYPES.filter(t=>!w.config.atlasTiers||t.id!==TRADING_POST)
  const choices=t=>({
    products:[...new Set(t.methods.flatMap(m=>Object.keys(m.outputs)))],
    methods:t.methods.map(m=>({id:m.id,tier:buildingTier(t.id,m.id),name:m.name,
      requires:knowsTech(me,m.tech)?null:TECH_BY_ID[m.tech].name,
      workers:Object.values(m.workers).reduce((n,v)=>n+v,0),
      products:Object.keys(m.outputs).map(id=>GOODS[id].name)}))
  })
  const available=buildable.filter(t=>canBuildType(me,t)).map(t=>{
    const escrow=t.id===TRADING_POST?tradeEscrowPerLevel():0
    const capacity={}
    for(const r of w.regions){
      if(r.kingdomId!==me.kingdomId)continue
      let max=Math.min(MAX_LEVELS_PER_PROJECT,slots)
      let binding=slots<=MAX_LEVELS_PER_PROJECT?'동시 공사 한도':'한 번에 발주할 수 있는 수량'
      let reason=slots<=0?'동시 공사 한도 도달':''
      if(!office&&t.id!=='builder'){max=0;reason='건축사무소 필요'}
      if(t.land&&max>0){
        const free=landFree(w,r.id,t.land)
        if(free<max)binding='남은 건설 부지'
        max=Math.min(max,free)
        if(max<1)reason=t.land==='forest'?'산림 부족':'건설 부지 부족'
      }
      if(t.deposit&&max>0){
        const free=depositFree(w,r.id,t.deposit)
        if(free<max)binding='남은 매장량'
        max=Math.min(max,free)
        if(max<1)reason='매장량 부족'
      }
      if(escrow&&max>0){
        const funded=Math.floor(me.cash/escrow)
        if(funded<max)binding='예치 가능한 국고 잔액'
        max=Math.min(max,funded)
        if(max<1)reason='무역회사 예치금 부족'
      }
      if(t.id==='harbor'&&!r.tradeLinks?.port){max=0;reason='항구 적합지 필요'}
      capacity[r.id]={max:Math.max(0,Math.floor(max)),reason,binding:reason||binding}
    }
    return {id:t.id,...choices(t),name:t.name,cost:constructionEstimate(w,me,t.id).cost,escrow,capacity}
  })
  const locked=buildable.filter(t=>!t.auto&&(!t.stateOnly||me.state)&&!canBuildType(me,t))
  return available.concat(locked.map(t=>({
    id:t.id,...choices(t),name:t.name+' · 연구 필요',
    options:[...new Set(t.methods.map(m=>m.tech))].map(id=>({id,name:TECH_BY_ID[id].name}))
  })))
}

function facilityActions(w,me,b,buildings){
  const entry=buildings.find(item=>item.id===b.typeId)
  const limit=entry?.capacity?.[b.regionId]??{max:0,reason:'건설 불가'}
  let queued=0,upgrading=0,demolishing=0
  for(const job of w.constructions){
    if(job.targetBuildingId!==b.id)continue
    if(job.upgrade)upgrading+=job.levels??1
    else if(job.demolition)demolishing+=job.levels??1
    else queued+=job.levels??1
  }
  const mats=b.materials??materialsPerLevel(w,undefined,b.typeId)
  // 승급과 철거가 아직 걸리지 않은 레벨, 그중 지금 한 번에 승급을 걸 수 있는 레벨
  const free=freeLevels(w,b)
  const next=BUILDING_BY_ID[b.typeId].methods[buildingTier(b.typeId,b.methodId)]
  const full=w.constructions.filter(j=>j.companyId===me.id).length>=MAX_CONCURRENT_CONSTRUCTIONS
  const open=w.config.atlasTiers&&b.typeId!==TRADING_POST&&!b.shrinking&&next&&knowsTech(me,next.tech)&&
    (b.typeId==='builder'||hasBuilder(w,me))&&!full
  const salvage=Object.entries(mats).filter(([,v])=>v>0).map(([id,v])=>({
    id,name:GOODS[id].name,quantity:v*TUNE.salvageShare
  }))
  return {regionId:b.regionId,typeId:b.typeId,methodId:b.methodId,level:b.level,queued,freeLevels:free,upgradeMax:open?Math.min(free,MAX_LEVELS_PER_PROJECT):0,shrinking:b.shrinking??0,salvage,days:TUNE.salvageDays,
    upgrading,demolishing,full,projectMax:MAX_LEVELS_PER_PROJECT,
    limit:b.shrinking ? {max:0,reason:'철거 대기 중'} : limit,cost:entry?.cost,escrow:entry?.escrow??0,
    sale:b.stateOwned && sellsShares(b.typeId) ? {...privatizePrice(w,me,b),on:!!b.privatize} : null}
}

export function facilityLabel({typeId,methodId}){
  const def=BUILDING_BY_ID[typeId]
  const rail=typeId==='railway'&&def.methods.find(method=>method.id===methodId)
  return rail?{name:rail.name,tier:buildingTier(typeId,methodId)}:{name:def.name,tier:buildingTier(typeId,methodId)}
}

export function industry(w,regionId,buildingId,buildings,previous){
  const me=playerCompany(w)
  const local=w.buildings.filter(b=>b.regionId===regionId)
  const auto=b=>BUILDING_BY_ID[b.typeId].auto||(w.config.atlasTiers&&b.typeId===TRADING_POST)
  const mine=b=>!auto(b)&&b.companyId===me.id&&!BUILDING_BY_ID[b.typeId].auto
  local.sort((a,b)=>Number(mine(b))-Number(mine(a)))
  const freight=b=>b.typeId==='harbor'||b.typeId==='railway'
  const operator=b=>freight(b)&&b.stateOwned?'국영':
    freight(b)&&local.some(p=>p.typeId===TRADING_POST&&b.owners?.[p.id]===b.level)?'무역회사':
    mine(b)?'왕실':auto(b)?'자동':b.stateOwned?'국영':'민간'
  const list=local.map(b=>({tier:buildingTier(b.typeId,b.methodId),id:b.id,type:b.typeId,name:BUILDING_BY_ID[b.typeId].name,level:b.level,
    owner:operator(b)}))
  let b=local.find(b=>b.id===buildingId)
  if(!b&&buildingId&&previous){
    // A completed full upgrade removes its source, even when the target already existed.
    const job=previous.constructions.find(j=>j.upgrade&&j.targetBuildingId===buildingId&&j.regionId===regionId)
    if(job)b=local.find(x=>x.companyId===job.companyId&&x.typeId===job.typeId&&x.methodId===job.methodId)
  }
  b??=local[0]
  if(!b)return {regionId,list}
  const holdings=isOwnerBuilding(b.typeId)||b.typeId===TRADING_POST?holdingsOf(w,b).map(({building:h,kind,share})=>({
    id:h.id,regionId:h.regionId,type:h.typeId,...facilityLabel(h),kind,share
  })):null
  const methods=BUILDING_BY_ID[b.typeId].methods.map(m=>({
    id:m.id,tier:buildingTier(b.typeId,m.id),workers:m.workers,products:Object.entries(m.outputs).map(([id,quantity])=>({name:GOODS[id].name,quantity})),name:m.name,tech:m.tech,requires:knowsTech(me,m.tech)?null:TECH_BY_ID[m.tech].name
  }))
  return {regionId,list,id:b.id,holdings,holders:isOwnerBuilding(b.typeId)?ownershipGroups(w,b):null,
    freightOwner:freight(b)?operator(b):null,active:b.active,canToggle:mine(b)&&!isGovernment(b.typeId),
    tier:buildingTier(b.typeId,b.methodId),editable:mine(b),methods,method:b.methodId,econ:buildingEcon(w,b),utilization:b.utilization,
    actions:mine(b)?facilityActions(w,me,b,buildings??catalogue(w,me)):null,
    production:production(w,b),workers:workplace(w,b.id)}
}

const laws={poll:'인두세',income:'소득세',upper:'투자법 · 전문가까지',middle:'투자법 · 기술자까지',lower:'투자법 · 노동자·농부까지'}
export const technologies=TECHS.map(({id,name,cost,requires})=>{
  const u=unlocksOf(id)
  const rewards=u.methods.map(({typeId,methodId})=>{
    const b=BUILDING_BY_ID[typeId], m=getMethod(typeId,methodId), tier=buildingTier(typeId,methodId)
    const build=u.buildings.includes(typeId)&&tier===1
    return {kind:build?'build':'tier',icon:'b-'+typeId,tier,title:b.name,titleEn:b.nameEn,
      detail:m.name,detailEn:m.nameEn}
  })
  for(const p of u.policies)rewards.push({kind:'policy',icon:'ev-seize',title:laws[p]??p,
    titleEn:({poll:'Poll tax',income:'Income tax',upper:'Investment · Professionals',middle:'Investment · Technicians',lower:'Investment · All workers'})[p]??p})
  const describe=(a,en)=>a.kind==='policy'?(en?a.titleEn:a.title):
    (en?a.titleEn:a.title)+(a.kind==='build'?(en?' construction':' 건설'):'')+' T'+a.tier+' · '+(en?a.detailEn:a.detail)
  return {id,name,cost,requires,rewards,unlocks:rewards.map(a=>describe(a,false)),
    unlocksEn:rewards.map(a=>describe(a,true)),icons:rewards.map(a=>a.icon)}
})

// Only compute the open page, especially the five-level budget preview.
export function management(w,page,news={filter:'mine',read:-1,limit:40},activity=null){
  const me=playerCompany(w)
  switch(page){
    case 'research':
      return {...me.research,available:researchableTechs(me),higher:kingdomSchooled(w,me.kingdomId).higher}
    case 'projects': {
      const entries=activity?.tick===w.tick ? activity.entries : null
      const byId=new Map(entries?.map(e=>[e.id,e]))
      const privateIds=new Set(w.companies.filter(c=>c.kingdomId===me.kingdomId&&!c.state).map(c=>c.id))
      const own=id=>id===me.id
      const local=id=>privateIds.has(id)
      const total=match=>entries?.filter(e=>match(e.companyId)).reduce((n,e)=>n+e.points,0)??null
      const jobs=match=>w.constructions.filter(j=>match(j.companyId)).map(j=>({
        demolition:!!j.demolition,upgrade:!!j.upgrade,id:j.id,type:j.typeId,...facilityLabel(j),region:j.regionId,levels:j.levels??1,
        progress:j.points/j.required,spent:j.spent,escrow:j.escrow??0,paused:!!j.paused,
        days:j.ticksElapsed,points:j.points,required:j.required,target:j.targetBuildingId,
        dailyLimit:MAX_POINTS_PER_LEVEL_DAY*(j.levels??1),
        today:byId.get(j.id)?.points??null,capped:!!byId.get(j.id)?.capped
      }))
      return {jobs:jobs(own),privateJobs:jobs(local),royalPoints:total(own),privatePoints:total(local),
        limit:MAX_CONCURRENT_CONSTRUCTIONS}
    }
    case 'budget':
      return {...weeklyBudget(w,me.kingdomId),cash:me.cash,debt:me.debt,credit:creditLimit(w,me)}
    case 'politics':
      return {home:me.kingdomId,cap:IG_APPROVAL_CAP,realms:w.kingdoms.map(k=>{
        const {votingLaw,groups}=interestGroups(w,k.id)
        return {id:k.id,name:k.name,voting:VOTING_NAMES[votingLaw].ko,groups}
      })}
    case 'economy': return structure(w,me.kingdomId)
    case 'trends': return trends(w)
    case 'laws': {
      const laws=policyStatus(w,me.kingdomId)
      for(const kind of ['tax','invest','welfare']){
        const {current:from,options}=laws[kind]
        const currentIndex=options.findIndex(o=>o.id===from)
        for(const [index,option] of options.entries()){
          if(kind==='invest' && index<=currentIndex)option.threshold=null
          if(option.id===from)continue
          option.reactions=Object.entries(IG_NAMES).map(([id,name])=>({
            name:name.ko,points:igChangeShock(id,{kind,from,to:option.id})
          })).filter(row=>row.points!==0)
        }
      }
      const k=w.kingdoms.find(k=>k.id===me.kingdomId)
      const pending=(change,to)=>change&&{...change,to}
      const basket=w.config.households?CELLS.flatMap(c=>c.goods):NEEDS.flatMap(n=>n.options.map(o=>o.good))
      const allocation={current:(k.allocationLaw??DEFAULT_ALLOCATION).share,pending:pending(k.lawChange?.allocation,k.lawChange?.allocation?.to.share),
        goods:[...new Set(basket)].map(id=>GOODS[id].name),
        classes:Object.entries(ALLOCATION_SUPPORT).map(([id,points])=>({name:CLASS_DEFS[id].name,points}))}
      const priceBand={current:k.priceBand??DEFAULT_PRICE_BAND,pending:k.lawChange?.priceBand}
      return {...laws,allocation,priceBand,tick:w.tick,lawDays:TUNE.lawDays}
    }
    case 'trade_policy': {
      const k=w.kingdoms.find(k=>k.id===me.kingdomId)
      const imports={defaultRate:DEFAULT_TARIFF,partners:w.kingdoms.filter(o=>o.id!==k.id).map(o=>({id:o.id,name:o.name})),
        goods:Object.values(GOODS).filter(g=>!g.perishable).map(g=>({id:g.id,name:g.name,
          rate:k.tariff[g.id]??DEFAULT_TARIFF,blocked:!!k.importBans?.[g.id],custom:k.tariff[g.id]!=null,
          partners:Object.fromEntries(Object.entries(k.partnerImports??{}).filter(([,r])=>r[g.id]).map(([id,r])=>[id,r[g.id]]))}))}
      const exports={defaultRate:0,partners:imports.partners,goods:imports.goods.map(({id,name})=>{
        const base=k.exportRules?.[0]?.[id]
        return {id,name,rate:base?.rate??0,blocked:base?.blocked??false,custom:!!base,
          partners:Object.fromEntries(Object.entries(k.exportRules??{}).filter(([key,r])=>key!=='0'&&r[id]).map(([key,r])=>[key,r[id]]))}
      })}
      return {imports,exports}
    }
    case 'news': {
      if(news.companyId!=null){
        const c=w.companies.find(c=>c.id===news.companyId)
        if(!c)return {company:null}
        const facilities=w.buildings.filter(b=>b.companyId===c.id).map(b=>({
          id:b.id,region:b.regionId,level:b.level,active:b.active,
          name:w.regions.find(r=>r.id===b.regionId).name+' · '+BUILDING_BY_ID[b.typeId].name
        }))
        return {company:{id:c.id,name:c.name,nameEn:companyNameEn(c),kingdom:w.kingdoms.find(k=>k.id===c.kingdomId).name,
          state:c.state,cash:c.cash,debt:c.debt,profit:c.lastWeekProfit,facilities}}
      }
      const mine=ownNewsFilter(w)
      const unread=e=>mine(e)&&e.tick>news.read
      const filters={mine,unread,alerts:e=>e.kind!=='info',all:()=>true}
      const query=(news.query??'').trim()
      const normalize=text=>text.toLowerCase().replace(/\s+/g,'')
      const term=normalize(query)
      const category=news.category||'all'
      const matching=[]
      for(const e of w.events){
        if(!filters[news.filter](e)||(term&&!normalize(e.text).includes(term)&&!normalize(e.textEn??'').includes(term)))continue
        if(category!=='all'){
          const link=eventDestination(w,e)
          const key=link?.tab??link?.kind??'other'
          if(category!==key)continue
        }
        matching.push(e)
      }
      return {tick:w.tick,filter:news.filter,category,query,total:matching.length,unread:w.events.filter(unread).length,
        events:matching.slice(-news.limit).reverse().map(e=>({
          tick:e.tick,text:e.text,textEn:e.textEn||e.text,kind:e.kind,unread:unread(e),destination:eventDestination(w,e)
        }))}
    }
  }
}
