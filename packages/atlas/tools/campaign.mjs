import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {TICKS_PER_YEAR,applyCommand,migrateWorld,playerCompany,researchableTechs,step} from '../../sim/src/index.ts'
import {startAtlas} from './start.mjs'

const {seed,cities}=JSON.parse(readFileSync(new URL('../game/atlas.json',import.meta.url)))
assert.equal(seed,52)
const auto=process.argv.includes('--auto')
const startingPorts=auto&&!process.argv.includes('--no-ports')
const world=startAtlas(seed,cities,{startingPorts})
const w=migrateWorld(world)
const player=playerCompany(w)
const port=w.regions.find(r=>r.kingdomId===player.kingdomId&&r.tradeLinks.port)
const send=cmd=>assert.equal(applyCommand(w,player.id,cmd),null)
assert.ok(!auto||!process.argv.includes('--partners'),'--auto requires independent foreign governments')
send({type:'setResearch',techId:'navigation'})
const partners=process.argv.includes('--partners')?w.kingdoms.filter(k=>k.id!==player.kingdomId).map(k=>{
  const gov=w.companies.find(c=>c.id===k.governmentId)
  const region=w.regions.find(r=>r.kingdomId===k.id&&r.tradeLinks.port)
  assert.equal(applyCommand(w,gov.id,{type:'setResearch',techId:'navigation'}),null)
  return {gov,region}
}):[]
const totals={west:0,east:0,toWest:0,toEast:0,imports:0,listed:0,post:0,harbor:0,foreignHarborDays:0}
let ordered,opened=startingPorts?0:undefined,firstTrade,firstCrossing
if(startingPorts)console.log({ports:w.buildings.filter(b=>b.typeId==='harbor'&&b.stateOwned).map(b=>b.regionId)})
for(let year=1;year<=(auto?3:5);year++){
  const stats=Object.fromEntries(Object.keys(totals).map(key=>[key,0]))
  for(let day=0;day<TICKS_PER_YEAR;day++){
    if(!auto&&!ordered&&player.research.known.includes('navigation')){
      send({type:'build',typeId:'harbor',regionId:port.id,methodId:'harbor_quay',levels:1})
      ordered=w.tick
      console.log({ordered})
    }
    if(!player.research.current){
      const techId=researchableTechs(player)[0]
      if(techId)send({type:'setResearch',techId})
    }
    for(const p of partners){
      if(p.ordered||!p.gov.research.known.includes('navigation'))continue
      const error=applyCommand(w,p.gov.id,{type:'build',typeId:'harbor',regionId:p.region.id,methodId:'harbor_quay',levels:1})
      assert.equal(error,null)
      p.ordered=true
    }
    step(w)
    if(auto&&!ordered){
      const job=w.constructions.find(k=>k.typeId==='harbor'&&k.regionId===port.id)
      if(job){
        assert.ok(w.buildings.some(b=>b.typeId==='trading_post'&&job.funders?.[b.id]))
        ordered=w.tick
        console.log({ordered})
      }
    }
    const harbors=w.buildings.filter(b=>b.typeId==='harbor')
    if(auto)for(const b of harbors){
      if(b.level!==1||b.stateOwned)continue
      const owner=w.buildings.find(p=>p.typeId==='trading_post'&&p.regionId===b.regionId&&b.owners?.[p.id])
      if(owner&&b.builtTick===w.tick-1)console.log({completed:w.tick,region:b.regionId,owner:owner.id})
    }
    if(harbors.some(b=>w.regions[b.regionId-1].kingdomId!==player.kingdomId))stats.foreignHarborDays++
    if(opened==null&&harbors.some(b=>b.regionId===port.id)){
      if(auto){
        const post=w.buildings.find(b=>b.typeId==='trading_post'&&b.regionId===port.id)
        assert.ok(harbors.some(b=>b.owners?.[post.id]))
      }
      opened=w.tick
      console.log({opened})
    }
    // The post settles land and sea together. Count its full operating result from opening.
    if(opened!=null)for(const b of w.buildings){
      if(b.regionId!==port.id||!['harbor','trading_post'].includes(b.typeId))continue
      stats[b.typeId==='harbor'?'harbor':'post']+=b.last.revenue-b.last.inputCost-b.last.wageCost
    }
    // Count each purchase once at its destination. A listing can remain unsold.
    for(const s of w.traders.shipments){
      if(!s.viaOcean||s.stale)continue
      firstTrade??=w.tick
      if(s.fromMarket!=null)firstCrossing??=w.tick
      const east=w.regions[s.to-1].tradeLinks.island===2
      stats[east?'east':'west']+=s.q
      if(s.fromMarket!=null)stats[east?'toEast':'toWest']+=s.q
      if(s.to===port.id)stats.imports+=s.q
    }
    for(const market of [w.traders.ocean,w.traders.eastOcean]){
      for(const lot of market?.lots??[])if(lot.from===port.id&&lot.tick===w.tick-1)stats.listed+=lot.q
    }
  }
  for(const key of Object.keys(stats)){
    assert.ok(Number.isFinite(stats[key]),key)
    totals[key]+=stats[key]
  }
  console.log(year,stats)
}
console.log({firstTrade,firstCrossing,totals})
if(!startingPorts)assert.ok(ordered>0&&opened>ordered,'Expected a completed home quay')
assert.ok(totals.listed>0,'Expected cargo from the home port')
if(auto||partners.length){
  assert.ok(totals.toEast>0&&totals.toWest>0,'Expected trade in both directions')
  if(partners.length)assert.ok(totals.imports>0,'Expected purchases by the home port')
}
