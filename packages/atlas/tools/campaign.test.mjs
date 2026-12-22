import test from 'node:test'
import assert from 'node:assert/strict'
import {applyCommand,createWorld,migrateWorld,playerCompany,step,TUNE} from '../../sim/src/index.ts'
import {management} from './management.mjs'
import {marketView} from './markets.mjs'
import {trends} from './trends.mjs'

function advance(world,day){
  while(world.tick<day)step(world)
}

function snapshot(world){
  const home=playerCompany(world)
  const region=world.regions.find(r=>r.kingdomId===home.kingdomId)
  return {
    welfare:management(world,'laws').welfare,
    budget:management(world,'budget'),
    research:management(world,'research'),
    monthly:trends(world,'royal'),
    goods:trends(world,'good:paper'),
    paper:marketView(world,world.history,region.id,'paper','kingdom')
  }
}

for(const [seed,expanded] of [[42,false],[52,true]])
test('a year of play matches after saving during law reform and research, seed '+seed,()=>{
  const original=createWorld(seed,{expanded})
  const me=playerCompany(original)
  for(const command of [{type:'setWelfareLaw',law:'poor'},{type:'setResearch',techId:'printing'}]){
    assert.equal(applyCommand(original,me.id,command),null)
  }
  advance(original,90)
  const restored=migrateWorld(JSON.parse(JSON.stringify(original)))
  const before=snapshot(original)
  assert.equal(before.welfare.pending.to,'poor')
  assert.equal(before.welfare.pending.endTick,TUNE.lawDays)
  assert.ok(before.research.progress.printing>0)
  assert.ok(before.paper.trade.gate)
  assert.deepEqual(snapshot(restored),before)
  advance(restored,TUNE.lawDays+1)
  const law=management(restored,'laws').welfare
  assert.equal(law.current,'poor')
  assert.equal(law.pending,undefined)
  advance(restored,365)
  advance(original,365)
  const after=snapshot(restored)
  assert.equal(after.paper.trade.gate,undefined)
  assert.ok(playerCompany(restored).research.known.includes('printing'))
  assert.equal(after.paper.points.length,52)
  assert.deepEqual(after.monthly.ticks,Array.from({length:12},(_,i)=>(i+1)*30))
  assert.deepEqual(after.goods.ticks,after.monthly.ticks)
  assert.deepEqual(after,snapshot(original))
  assert.equal(restored.regions.length,expanded?10:7)
  for(const region of restored.regions){
    const baseline=original.regions.find(r=>r.id===region.id)
    assert.deepEqual(region.market,baseline.market)
    assert.deepEqual(region.neighbors,baseline.neighbors)
    assert.ok(restored.pops.some(p=>p.regionId===region.id && p.size>0))
  }
})

test('research, finance thresholds and law review work from a new kingdom without editing its assets',()=>{
  let world=createWorld(42)
  const order=cmd=>assert.equal(applyCommand(world,playerCompany(world).id,cmd),null)
  const laws=()=>management(world,'laws')
  const proposed=[]
  let restored=false
  for(let month=0;month<144;month++){
    const research=management(world,'research')
    if(!research.current){
      const techId=['printing','bloomery','ironworking','accounting','census','poll_register','milling','wagonway','coking','iron_tools','steam_engine','steam_pump','power_loom'].find(id=>!research.known.includes(id))
      if(techId)order({type:'setResearch',techId})
    }
    const state=laws()
    if(state.invest.current==='upper' && state.tax.current==='poll')break
    for(const [key,type,law] of [['invest','setInvestLaw','upper'],['tax','setTaxLaw','poll']]){
      const policy=state[key]
      if(policy.current===law||policy.pending)continue
      const option=policy.options.find(o=>o.id===law)
      if(!option.eligible)continue
      assert.ok(state.financeRatio>=option.threshold)
      assert.ok(research.known.includes(option.tech))
      order({type,law})
      proposed.push(law)
      assert.equal(laws()[key].pending.endTick,world.tick+TUNE.lawDays)
    }
    if(!restored && state.invest.pending){
      world=migrateWorld(JSON.parse(JSON.stringify(world)))
      assert.deepEqual(laws().invest.pending,state.invest.pending)
      restored=true
    }
    advance(world,world.tick+30)
  }
  assert.ok(restored)
  assert.ok(proposed.includes('upper')&&proposed.includes('poll'))
  assert.equal(laws().invest.current,'upper')
  assert.equal(laws().tax.current,'poll')
  assert.ok(trends(world,'royal:assets').ticks.length>=12)
})
