import test from 'node:test'
import assert from 'node:assert/strict'
import {createWorld,playerCompany,applyCommand,migrateWorld,landFree} from '../../sim/src/index.ts'
import {advanceConstruction} from '../../sim/src/production.ts'
import {clearAuction,bidFactor} from '../../sim/src/allocation.ts'
import {nationalTrade} from './transit.mjs'
import {catalogue,industry,buildForecast} from './management.mjs'

test('industry follows a full upgrade into the matching royal tier during expansion',()=>{
  const w=createWorld(52,{expanded:true})
  w.config.atlasTiers=true
  const me=playerCompany(w), regionId=w.regions.find(r=>r.kingdomId===me.kingdomId).id
  me.research.known.push('iron_tools')
  const build=()=>assert.equal(applyCommand(w,me.id,{type:'build',typeId:'farm',regionId}),null)
  const finish=j=>{j.points=j.required;advanceConstruction(w)}
  build()
  finish(w.constructions.at(-1))
  const b=w.buildings.find(x=>x.companyId===me.id&&x.regionId===regionId&&x.typeId==='farm')
  build()
  const view=()=>industry(w,regionId,b.id)
  assert.equal(view().actions.upgradeMax,b.level)
  assert.equal(applyCommand(w,me.id,{type:'upgradeBuilding',buildingId:b.id,levels:b.level}),null)
  assert.equal(view().actions.queued,1)
  assert.equal(view().actions.freeLevels,0)
  const previous=structuredClone(w)
  finish(w.constructions.find(j=>j.upgrade&&j.targetBuildingId===b.id))
  const next=industry(w,regionId,b.id,undefined,previous)
  assert.equal(next.method,'farm_tools')
  assert.equal(next.tier,2)
  assert.ok(next.editable)
  assert.notEqual(next.id,b.id)
})

test('direct tier orders gate research, forecast the chosen method and expand only its tier',()=>{
  const w=createWorld(52,{expanded:true})
  w.config.atlasTiers=true
  const me=playerCompany(w), regionId=w.regions.find(r=>r.kingdomId===me.kingdomId).id
  const choices=()=>catalogue(w,me).find(x=>x.id==='farm').methods
  const order=methodId=>applyCommand(w,me.id,{type:'build',regionId,typeId:'farm',methodId})
  const finish=()=>{w.constructions.at(-1).points=w.constructions.at(-1).required;advanceConstruction(w)}
  const [first,second]=choices()
  assert.ok(second.requires)
  assert.ok(order(second.id))
  assert.equal(buildForecast(w,regionId,'farm',1,second.id),null)
  me.research.known.push('iron_tools')
  assert.equal(choices()[1].requires,null)
  assert.equal(buildForecast(w,regionId,'farm',1,second.id).method,second.name)
  assert.equal(order(first.id),null)
  finish()
  assert.equal(order(second.id),null)
  assert.equal(w.constructions.at(-1).targetBuildingId,null)
  finish()
  const target=w.buildings.find(b=>b.companyId===me.id&&b.regionId===regionId&&b.methodId===second.id)
  assert.equal(order(second.id),null)
  assert.equal(w.constructions.at(-1).targetBuildingId,target.id)
  finish()
  assert.equal(target.level,2)
  assert.equal(industry(w,regionId,target.id).list.filter(x=>x.type==='farm'&&x.owner==='왕실').length,2)
})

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
  for(const [share,qty] of [[0,0],[50,20],[100,40]]){
    const home={qty:60,price:100,household:true,filled:0},post={qty:40,price:110,household:false,filled:0}
    const result=clearAuction([home,post],40,share)
    assert.equal(home.filled,qty)
    assert.equal(post.filled,40-qty)
    // Everyone pays their own bid. The market price is the average.
    assert.ok(Math.abs(result.price-(qty*100+(40-qty)*110)/40)<1e-9)
  }
})

test('households short after their own round compete for the rest, extra purchases come last',()=>{
  const home={qty:90,price:10,household:true,filled:0},post={qty:20,price:9,household:false,filled:0}
  const extra={qty:30,price:12,household:true,extra:true,filled:0}
  clearAuction([extra,home,post],100,40)
  assert.deepEqual([home.filled,post.filled,extra.filled],[90,10,0])
})

test('bids move toward scarcity: shortage lifts the market price and a glut lowers it',()=>{
  for(const [offered,direction] of [[80,1],[125,-1],[100,0]]){
    let price=10,unsold=0,missed=[0,0]
    for(let day=0;day<20;day++){
      const bids=[60,40].map((qty,i)=>({qty,price:price*bidFactor(missed[i],unsold,10),household:i===0,filled:0}))
      const result=clearAuction([...bids],offered,50)
      missed=bids.map(b=>1-b.filled/b.qty)
      unsold=1-result.sold/offered
      price=result.price
    }
    assert.equal(Math.sign(Math.round((price-10)*100)),direction)
  }
})

test('price band is its own law and older saves split the combined one',()=>{
  const w=createWorld(52),me=playerCompany(w),k=w.kingdoms.find(k=>k.id===me.kingdomId)
  k.allocationLaw={mode:'quota',share:40,spread:25}
  const restored=migrateWorld(JSON.parse(JSON.stringify(w))),law=restored.kingdoms.find(x=>x.id===k.id)
  assert.deepEqual([law.allocationLaw,law.priceBand],[{share:40},25])
  assert.ok(applyCommand(restored,me.id,{type:'setPriceBand',band:51}))
  assert.equal(applyCommand(restored,me.id,{type:'setPriceBand',band:5}),null)
  assert.equal(law.lawChange.priceBand.to,5)
  assert.equal(applyCommand(restored,me.id,{type:'setPriceBand',band:25}),null)
  assert.equal(law.lawChange,undefined)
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
  // 공사 중에도 남은 레벨만큼 더 걸 수 있다
  const left=()=>{const a=industry(w,r.id,farm.id).actions;return [a.freeLevels,a.upgradeMax]}
  assert.deepEqual(left(),[initial-1,initial-1])
  assert.equal(cmd({type:'upgradeBuilding',buildingId:farm.id,levels:initial-1}),null)
  assert.deepEqual(left(),[0,0])
  assert.ok(cmd({type:'demolish',buildingId:farm.id,levels:1}))
  assert.equal(cmd({type:'cancelConstruction',constructionId:w.constructions.at(-1).id}),null)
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
