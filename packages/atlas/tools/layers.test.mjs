import test from 'node:test'
import assert from 'node:assert/strict'
import {createWorld,playerCompany,applyCommand,migrateWorld,landFree} from '../../sim/src/index.ts'
import {advanceConstruction} from '../../sim/src/production.ts'
import {clearAuction} from '../../sim/src/allocation.ts'
import {nationalTrade} from './transit.mjs'
import {catalogue} from './management.mjs'

test('national trade aggregates external flows at capitals and keeps ocean separate',()=>{
  const regions=[1,1,2].map((realm,i)=>({realm,id:i+1,market:{grain:{price:i+1,demand:5,supply:3}}}))
  const flows=[[1,2,20],[2,3,7],[1,3,4],[3,1,1],[0,2,3]].map(([from,to,quantity])=>({from,to,quantity,goods:{grain:quantity}}))
  const n=nationalTrade(regions,[2,3],flows,[])
  assert.equal(n.routes.length,2)
  assert.equal(n.transit['2:3'].goods.grain,11)
  assert.equal(n.transit['3:2'].quantity,1)
  assert.equal(n.transit['0:2'].quantity,3)
  assert.equal(n.regions[1].market.grain.price,1.5)
  assert.equal(n.regions[1].market.grain.demand,10)
})

test('allocation law reserves household consumption before competing bids',()=>{
  for(const [mode,share,qty,price] of [['auction',0,0,110],['quota',50,20,100],['priority',100,40,100]]){
    const home={qty:60,limit:100,household:true,filled:0},post={qty:40,limit:130,household:false,filled:0}
    const result=clearAuction([home,post],40,100,{mode,share,spread:10},10,300)
    assert.equal(home.filled,qty)
    assert.equal(post.filled,40-qty)
    assert.ok(Math.abs(result.price-price)<1e-6)
  }
})

test('forest cap, partial upgrades, queue order and demolition survive save/load',()=>{
  let w=createWorld(52,{expanded:true})
  w.config.atlasTiers=true
  const me=playerCompany(w)
  const r=w.regions.find(r=>r.kingdomId===me.kingdomId)
  const cmd=c=>applyCommand(w,me.id,c)
  const finish=job=>{job.points=job.required;advanceConstruction(w)}
  me.research.known.push('iron_tools')
  assert.ok(!catalogue(w,me).some(x=>x.id==='trading_post'))
  const free=landFree(w,r.id,'forest')
  assert.equal(cmd({type:'build',typeId:'lumber',regionId:r.id}),null)
  assert.equal(landFree(w,r.id,'forest'),free-1)
  const field=()=>landFree(w,r.id,'arable')
  assert.equal(cmd({type:'build',typeId:'farm',levels:3,regionId:r.id}),null)
  for(const job of w.constructions.filter(j=>j.typeId==='farm'))finish(job)
  const farm=w.buildings.find(b=>b.companyId===me.id&&b.typeId==='farm')
  const initial=farm.level, land=field()
  assert.equal(cmd({type:'upgradeBuilding',buildingId:farm.id,levels:1,priority:true}),null)
  assert.ok(w.constructions[0].upgrade)
  assert.equal(field(),land)
  w=migrateWorld(JSON.parse(JSON.stringify(w)))
  finish(w.constructions[0])
  assert.equal(w.buildings.find(b=>b.id===farm.id).level,initial-1)
  assert.equal(w.buildings.find(b=>b.companyId===me.id&&b.methodId==='farm_tools').level,1)
  assert.equal(field(),land)
  assert.equal(cmd({type:'demolish',buildingId:farm.id,levels:1,priority:true}),null)
  assert.ok(w.constructions[0].demolition)
  assert.equal(field(),land)
  finish(w.constructions[0])
  assert.equal(field(),land+1)
  assert.ok(w.salvage.length)
})
