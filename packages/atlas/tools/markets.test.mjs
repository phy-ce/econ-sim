import test from 'node:test'
import assert from 'node:assert/strict'
import {recentMarkets, marketSeries, breakdown, marketSummary, marketView} from './markets.mjs'
import {createWorld,playerCompany,step,getMethod} from '../../sim/src/index.ts'
import {production} from './workplace.mjs'

test('facilities consuming a good match active recipes, market scope and the industry estimate',()=>{
  const w=createWorld(42)
  step(w)
  const own=playerCompany(w).kingdomId
  const users=w.buildings.filter(b=>getMethod(b.typeId,b.methodId).inputs.tools)
  // First-step farms and lumber camps use no tools, so not every region has a user.
  const paused=users.find(b=>w.regions.find(r=>r.id===b.regionId).kingdomId===own)
  const region=paused.regionId
  paused.active=false
  for(const scope of ['local','kingdom','world']){
    const {consumers}=marketView(w,[],region,'tools',scope)
    const expected=users.filter(b=>scope==='world'||(scope==='local'?b.regionId===region:
      w.regions.find(r=>r.id===b.regionId).kingdomId===own))
    assert.deepEqual(new Set(consumers.map(c=>c.id)),new Set(expected.map(b=>b.id)))
    for(const [i,c] of consumers.entries()){
      const building=users.find(b=>b.id===c.id)
      assert.equal(c.level,building.level)
      assert.equal(c.profit,building.profitEma)
      assert.ok(c.owner.length>0)
      if(c.id===paused.id)assert.equal(c.utilization,0)
      const flow=production(w,building).inputs.find(g=>g.id==='tools')
      assert.deepEqual([c.amount,c.capacity],[flow.amount,flow.capacity])
      if(i)assert.ok(consumers[i-1].amount>=c.amount)
    }
    if(scope==='local')assert.equal(consumers.find(c=>c.id===paused.id).amount,0)
  }
})

test('regional source averages, daily fallback and distinct sales and cargo', () => {
  const grain = {
    demandByEma:{'pop:farmer':10,'bld:farm':5,import:4,trader:3,export:2,unknown:1,other:1,tiny:0.0001},
    demandBy:{import:1},supplyBy:{import:8},sold:2,shippedIn:7,shippedOut:1,inventory:3,volumeEma:5
  }
  const {total,rows,averaged}=breakdown(grain,'demand')
  assert.equal(averaged,true)
  assert.equal(total,26)
  assert.equal(rows.length,6)
  assert.equal(rows.at(-1).value,2)
  assert.deepEqual(rows.at(-1).items.map(item=>item.value),[1,1])
  assert.equal(rows[0].label,'농부 소비')
  assert.deepEqual(breakdown(grain,'supply'),{total:8,averaged:false,rows:[{label:'해외 수입',value:8}]})
  assert.equal(breakdown({},'supply').rows.length,0)
  const summary=marketSummary({grain}).grain
  assert.equal(summary.demandByEma,undefined)
})

test('household demand gates follow the selected scope and clear after research',()=>{
  const world=createWorld(42)
  const home=playerCompany(world).kingdomId
  const foreign=world.regions.find(r=>r.kingdomId!==home)
  for(const r of world.regions)if(r.kingdomId===home)r.lockedGoods=[]
  const local=marketSummary(foreign.market,foreign)
  assert.deepEqual(local.paper.gate.places,[foreign.name])
  assert.ok(local.paper.gate.techs.length)
  assert.equal(local.grain.gate,undefined)
  const view=scope=>marketView(world,[],foreign.id,'paper',scope)
  assert.deepEqual(view('local').trade.gate,local.paper.gate)
  assert.equal(view('kingdom').trade.gate,undefined)
  const global=view('world')
  assert.deepEqual(global.trade.gate.places,world.regions.filter(r=>r.kingdomId!==home).map(r=>r.name))
  assert.deepEqual(global.quotes.find(q=>q.id==='paper').gate,global.trade.gate)
})

test('world and home kingdom use weighted quotes, simple history and total inventory',()=>{
  const world=createWorld(42)
  step(world)
  const own=playerCompany(world).kingdomId
  const foreign=world.regions.find(r=>r.kingdomId!==own).id
  const prices={},inventory={}
  for(const r of world.regions){
    prices[r.id]={grain:r.id}
    inventory[r.id]={grain:10}
    Object.assign(r.market.grain,{price:r.id,volumeEma:r.id,shippedIn:7,shippedOut:1,sold:2})
  }
  for(const scope of ['world','kingdom','local']){
    const regions=world.regions.filter(r=>scope==='world'||(scope==='kingdom'?r.kingdomId===own:r.id===foreign))
    const data=marketView(world,[{tick:7,prices,inventory}],foreign,'grain',scope)
    const farms=world.buildings.filter(b=>b.typeId==='farm'&&regions.some(r=>r.id===b.regionId))
    assert.ok(farms.every(b=>data.producers.some(p=>p.id===b.id)))
    assert.ok(data.producers.every((p,i)=>regions.some(r=>r.id===p.region)&&(!i||data.producers[i-1].amount>=p.amount)))
    const sum=regions.reduce((v,r)=>v+r.id,0)
    const n=regions.length
    assert.deepEqual(data.points,[[7,sum/n,n*10]])
    assert.equal(data.trade.price,regions.reduce((v,r)=>v+r.id*r.id,0)/sum)
    assert.equal(data.quotes.find(q=>q.id==='grain').price,data.trade.price)
    if(scope==='local')assert.equal(data.trade.price,foreign)
    assert.deepEqual([data.trade.inbound,data.trade.outbound,data.trade.sold,data.trade.volume],[7*n,n,2*n,sum])
  }
})

test('append up to 260 weekly samples and replace on restore', () => {
  const history = Array.from({length:270}, (_, tick) => ({tick}))
  const window = recentMarkets([], {history, resetHistory:true})
  assert.deepEqual(window, history.slice(10))
  const next = recentMarkets(window, {history:[{tick:270}]})
  assert.equal(next[0].tick, 11)
  assert.equal(next.at(-1).tick, 270)
  assert.equal(recentMarkets(next, {history:[]}), next)
  assert.deepEqual(recentMarkets(next, {history:[], resetHistory:true}), [])
  assert.deepEqual(recentMarkets(next, {history:[{tick:2}], resetHistory:true}), [{tick:2}])
})

test('read only the requested regional good and retain zero stock', () => {
  const history = [{tick:1}, {tick:2, prices:{1:{grain:9},2:{grain:2,iron:4}}, inventory:{2:{grain:0}}}]
  assert.deepEqual(marketSeries(history,2,'grain'), {region:2,good:'grain',points:[[2,2,0]]})
  assert.deepEqual(marketSeries(history,2,'iron').points, [])
})
