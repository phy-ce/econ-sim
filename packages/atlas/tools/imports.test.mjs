import test from 'node:test'
import assert from 'node:assert/strict'
import {applyCommand,createWorld,migrateWorld,borderCost,DEFAULT_TARIFF,TUNE} from '../../sim/src/index.ts'
import {investInFreight} from '../../sim/src/tradingPosts.ts'
import {advanceConstruction,progressDemolition} from '../../sim/src/production.ts'
import {collectOrders,newBook,resetMarkets,clearMarkets} from '../../sim/src/market.ts'
import {readFileSync} from 'node:fs'
import {startAtlas} from './start.mjs'
import {industry} from './management.mjs'
import {newBuilding} from '../../sim/src/economy.ts'
import {orderFreightFacility} from '../../sim/src/commands.ts'
import {inTransit} from './transit.mjs'

function setup(){
  const w=createWorld(52,{expanded:true})
  const [home,foreign,third]=w.kingdoms
  const [to,from,other]=w.kingdoms.map(k=>w.regions.find(r=>r.id===k.capitalId))
  const rule=(origin,percent,blocked=false,actor=home.governmentId,good='grain')=>
    applyCommand(w,actor,{type:'setImportRule',origin,good,rule:percent===null?null:{percent,blocked}})
  return {w,home,foreign,third,to,from,other,rule}
}

test('tariffs and origin exemptions are enforced by importing country and survive restore',()=>{
  const {w,home,foreign,from,other,to,rule}=setup()
  const cost=(r=from)=>borderCost(w,r.id,to.id,'grain')
  assert.equal(cost(),DEFAULT_TARIFF)
  assert.ok(rule(home.id,20))
  assert.ok(rule(0,101))
  assert.ok(rule(0,15,false,home.privateIds[0]))
  assert.ok(rule(0,15,false,home.governmentId,'transport'))
  assert.equal(rule(0,25),null)
  assert.equal(cost(),.25)
  assert.equal(rule(foreign.id,0,true),null)
  assert.equal(cost(),Infinity)
  assert.equal(cost(other),.25)
  assert.equal(cost(to),0)
  assert.equal(borderCost(w,to.id,from.id,'grain'),DEFAULT_TARIFF)
  assert.equal(borderCost(migrateWorld(JSON.parse(JSON.stringify(w))),from.id,to.id,'grain'),Infinity)
  assert.equal(rule(foreign.id,null),null)
  assert.equal(cost(),.25)
  assert.equal(rule(0,null),null)
  assert.equal(cost(),DEFAULT_TARIFF)
})

test('a private trading company funds a single unlocked facility and keeps the pledge on reload',()=>{
  const {w,to}=setup()
  w.config.atlasTiers=true
  to.tradeLinks={port:true,destinations:[],island:1}
  const post=w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===to.id)
  const firm=w.companies.find(c=>c.id===post.companyId)
  const order=()=>orderFreightFacility(w,post.id,'harbor')
  post.cash=1e6
  assert.equal(order(),false)
  firm.research.known.push('navigation')
  to.tradeLinks.port=false
  assert.equal(order(),false)
  to.tradeLinks.port=true
  post.cash=0
  assert.equal(order(),false)
  post.cash=1e6
  assert.equal(order(),true)
  assert.equal(order(),false)
  const copy=migrateWorld(JSON.parse(JSON.stringify(w)))
  const job=copy.constructions.find(k=>k.typeId==='harbor'&&k.regionId===to.id)
  assert.deepEqual(Object.keys(job.funders),[String(post.id)])
  assert.ok(job.funders[post.id]>0)
  assert.equal(job.companyId,firm.id)
})

test('a trading company builds to demand, upgrades one owned level and retires sustained losses',()=>{
  const {w,to}=setup()
  w.config.atlasTiers=true
  to.tradeLinks={port:false,destinations:[],island:1}
  const post=w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===to.id)
  const firm=w.companies.find(c=>c.id===post.companyId)
  post.cash=1e6
  post.profitEma=100
  firm.research.known.push('wagonway')
  const jobs=()=>w.constructions.filter(k=>k.funders?.[post.id])
  const sites=()=>w.buildings.filter(b=>b.owners?.[post.id])
  const finish=()=>{
    const [job]=jobs()
    job.points=job.required
    advanceConstruction(w)
  }
  to.market.transport.demandEma=900
  for(let n=1;n<=2;n++){
    investInFreight(w)
    investInFreight(w)
    assert.equal(jobs().length,1)
    assert.equal(jobs()[0].methodId,'rail_wagon')
    finish()
    assert.equal(sites().length,1)
    assert.equal(sites()[0].owners[post.id],n)
  }
  investInFreight(w)
  assert.equal(jobs().length,0)
  firm.research.known.push('steam_rail')
  to.market.transport.demandEma=1050
  investInFreight(w)
  assert.equal(jobs()[0]?.upgrade,true)
  finish()
  assert.deepEqual(sites().map(b=>[b.methodId,b.level,b.owners[post.id]]),[['rail_wagon',1,1],['rail_steam',1,1]])
  to.market.transport.demandEma=0
  post.profitEma=-10
  for(const b of sites())b.profitEma=-100
  for(let i=1;i<TUNE.shrinkWeeks;i++)investInFreight(w)
  assert.ok(sites().every(b=>!b.shrinking))
  investInFreight(w)
  progressDemolition(w)
  assert.equal(sites().length,1)
})

test('a second quay needs actual freight demand as well as a profitable spread',()=>{
  const {w,to,from}=setup()
  w.config.atlasTiers=true
  to.tradeLinks={port:true,destinations:[],island:1}
  from.tradeLinks={port:true,destinations:[],island:2}
  const post=w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===to.id)
  const firm=w.companies.find(c=>c.id===post.companyId)
  firm.research.known.push('navigation')
  post.cash=1e6
  post.profitEma=100
  Object.assign(from.market.grain,{price:1,supplyEma:100000})
  Object.assign(to.market.grain,{price:5,demandEma:100000})
  const quay=newBuilding(w.nextId++,'harbor',to.id,firm.id,'harbor_quay',1,false)
  quay.owners={[post.id]:1}
  w.buildings.push(quay)
  to.market.sea_transport.demandEma=0
  investInFreight(w)
  assert.ok(!w.constructions.some(k=>k.funders?.[post.id]))
  to.market.sea_transport.demandEma=400
  investInFreight(w)
  const order=w.constructions.find(k=>k.funders?.[post.id])
  assert.equal(order?.targetBuildingId,quay.id)
  assert.equal(order.methodId,'harbor_quay')
})

test('new Atlas games start with one Crown quay per coastal realm, without unlocking construction',()=>{
  const {seed,cities}=JSON.parse(readFileSync(new URL('../game/atlas.json',import.meta.url)))
  const w=startAtlas(seed,cities)
  for(const k of w.kingdoms){
    const ports=w.buildings.filter(b=>b.typeId==='harbor'&&b.companyId===k.governmentId)
    assert.equal(ports.length,1)
    const [b]=ports
    assert.ok(b.stateOwned&&b.level===1&&b.methodId==='harbor_quay')
    assert.ok(w.regions[b.regionId-1].tradeLinks.port)
    assert.ok(applyCommand(w,k.governmentId,{type:'build',typeId:'harbor',regionId:b.regionId}))
  }
  const restored=migrateWorld(JSON.parse(JSON.stringify(w)))
  assert.equal(restored.buildings.filter(b=>b.typeId==='harbor').length,w.kingdoms.length)
  const old=startAtlas(seed,cities,{startingPorts:false})
  assert.equal(migrateWorld(old).buildings.filter(b=>b.typeId==='harbor').length,0)
})

for(const [type,method,freight] of [['harbor','harbor_quay','sea_transport'],['railway','rail_wagon','transport']]){
  test(type+' shares freight fees between the treasury and a trading company by supplied capacity',()=>{
    const {w,to,home}=setup()
    w.config.atlasTiers=true
    to.tradeLinks={port:true,destinations:[],island:1}
    const post=w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===to.id)
    const gov=w.companies.find(c=>c.id===home.governmentId)
    const firm=w.companies.find(c=>c.id===post.companyId)
    const state=newBuilding(w.nextId++,type,to.id,gov.id,method,1,true)
    const privateSite=newBuilding(w.nextId++,type,to.id,firm.id,method,1,false)
    privateSite.owners={[post.id]:1}
    w.buildings.push(state,privateSite)
    resetMarkets(w)
    for(const b of w.buildings)b.outStock={}
    w.traders.shipments=[]
    w.salvage=[]
    post.cash=2000
    state.outStock[freight]=3
    privateSite.outStock[freight]=1
    privateSite.outStock.timber=100
    to.market.timber.price=1
    to.market[freight].price=4
    const before=gov.cash,privateBefore=firm.cash
    const book=newBook()
    book.orders.push({src:'trader',regionId:to.id,good:'timber',qty:100,freight,payer:{kind:'posts',posts:[post],shares:[1]}})
    clearMarkets(w,book)
    const market=to.market[freight]
    const fee=2*(market.auction?.price??market.price)
    assert.equal(market.sold,2)
    assert.ok(Math.abs(gov.cash-before-fee*.75)<1e-6)
    assert.ok(Math.abs(firm.cash-privateBefore-100-fee*.25)<1e-6)
    assert.ok(Math.abs(post.cash-1900+fee)<1e-6)
    const view=industry(w,to.id,privateSite.id)
    assert.equal(view.freightOwner,'무역회사')
    assert.equal(view.econ.owners[0].owner,'trading_post')
    assert.equal(view.list.find(x=>x.id===state.id).owner,'국영')
  })
}

function shipping(blocked=false,sale=null){
  const {w,home,foreign,to,from,rule}=setup()
  for(const r of w.regions)r.tradeLinks={port:false,destinations:[],island:1}
  from.tradeLinks.port=true
  to.tradeLinks={island:2,port:true,destinations:[]}
  const desk=r=>w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===r.id)
  const buyer=desk(to),seller=desk(from)
  buyer.cash=1000000
  buyer.utilization=1
  const quay=newBuilding(w.nextId++,'harbor',to.id,home.governmentId,'harbor_quay',1,true)
  quay.outStock.sea_transport=400
  w.buildings.push(quay)
  resetMarkets(w)
  Object.assign(from.market.grain,{price:1})
  Object.assign(to.market.grain,{price:5,demandEma:1000,supplyEma:0})
  w.traders.ocean={market:{},lots:[{from:from.id,post:seller.id,good:'grain',q:100,tick:w.tick-1}]}
  w.traders.eastOcean={market:{grain:{price:4,demand:0,supply:0,sold:0,inventory:0}},lots:[]}
  assert.equal(rule(foreign.id,10,blocked),null)
  if(sale)assert.equal(applyCommand(w,foreign.governmentId,{type:'setExportRule',destination:home.id,good:'grain',rule:sale}),null)
  const before=home.tariffWeek??0,sellerBefore=foreign.tariffWeek??0
  const treasury=k=>w.companies.find(c=>c.id===k.governmentId).cash
  const [homeCash,foreignCash]=[treasury(home),treasury(foreign)]
  const book=newBook()
  collectOrders(w,book)
  return {w,to,book,duty:(home.tariffWeek??0)-before,saleDuty:(foreign.tariffWeek??0)-sellerBefore,
    income:[treasury(home)-homeCash,treasury(foreign)-foreignCash]}
}

test('a cross-market purchase consumes two legs of freight and pays the origin duty once',()=>{
  const {w,to,book,duty}=shipping()
  const q=book.oceanArrivals?.[0]?.q
  assert.ok(q>0)
  assert.equal(w.traders.ocean.market.grain.sold,q)
  assert.equal(w.traders.eastOcean.market.grain.sold,q)
  assert.equal(book.orders.find(o=>o.good==='sea_transport'&&o.src==='trader').qty,2*q/50)
  assert.ok(Math.abs(duty-q*.1)<1e-6)
  w.traders.shipments=book.oceanArrivals
  const routes=inTransit(w)
  assert.equal(routes['0:-1'].quantity,q)
  assert.equal(routes['-1:'+to.id].quantity,q)
  const denied=shipping(true)
  assert.equal(denied.duty,0)
  assert.equal(denied.book.oceanArrivals?.length??0,0)
})

test('import and export duties on one cargo reach their own treasuries, and either ban stops it',()=>{
  const {w,book,duty,saleDuty,income}=shipping(false,{percent:20,blocked:false})
  const q=book.oceanArrivals?.[0]?.q
  assert.ok(q>0)
  assert.ok(Math.abs(duty-q*.1)<1e-6)
  assert.ok(Math.abs(saleDuty-q*.2)<1e-6)
  assert.ok(Math.abs(income[0]-duty)<1e-6&&Math.abs(income[1]-saleDuty)<1e-6)
  const copy=migrateWorld(JSON.parse(JSON.stringify(w)))
  assert.deepEqual(copy.kingdoms.map(k=>k.exportRules),w.kingdoms.map(k=>k.exportRules))
  assert.equal(shipping(false,{percent:20,blocked:true}).book.oceanArrivals?.length??0,0)
})

test('overland bids pay both duties on the price actually paid',()=>{
  const {w,home,foreign,to,from,rule}=setup()
  for(const r of w.regions)r.tradeLinks={port:false,destinations:[],island:1}
  from.tradeLinks.destinations=[to.id]
  for(const k of w.kingdoms)k.allocationLaw={share:50}
  const post=w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===from.id)
  post.cash=1e6
  post.utilization=1
  resetMarkets(w)
  Object.assign(from.market.grain,{price:1,supplyEma:1000})
  Object.assign(to.market.grain,{price:5,demandEma:1000,supplyEma:0})
  assert.equal(rule(0,25),null)
  assert.equal(applyCommand(w,foreign.governmentId,{type:'setExportRule',destination:0,good:'grain',rule:{percent:10,blocked:false}}),null)
  const book=newBook()
  collectOrders(w,book)
  const order=book.orders.find(o=>o.src==='trader'&&o.good==='grain'&&o.regionId===from.id)
  assert.ok(order)
  const treasury=k=>w.companies.find(c=>c.id===k.governmentId).cash
  const [a,b,cash]=[treasury(home),treasury(foreign),post.cash]
  order.fill(100,130)
  assert.ok(Math.abs(treasury(home)-a-32.5)<1e-6)
  assert.ok(Math.abs(treasury(foreign)-b-13)<1e-6)
  assert.ok(Math.abs(cash-post.cash-45.5)<1e-6)
})
