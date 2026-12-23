import {ATLAS_REGIONS,DEFAULT_ALLOCATION,REGIONS,createWorld,landFree,newBuilding,recordHistory} from '../../sim/src/index.ts'
import {rollStart} from './regions.mjs'

// New games only. A restored map updates links without recreating facilities.
export function startAtlas(seed,cities,{startingPorts=true}={}){
  const world=createWorld(seed,{
    expanded:cities.length>REGIONS.length,
    atlasBorders:cities.length===ATLAS_REGIONS.length?cities.map(c=>c.borders):undefined
  })
  world.config.atlasTiers=true
  rollStart(world,cities,ATLAS_REGIONS)
  for(const r of world.regions){
    const c=cities[r.id-1]
    r.tradeLinks={destinations:c.neighbors,port:!!c.port,...(c.island?{island:c.island}:{})}
  }
  for(const k of world.kingdoms){
    k.allocationLaw={...DEFAULT_ALLOCATION}
    if(!startingPorts)continue
    const sites=world.regions.filter(r=>r.kingdomId===k.id&&r.tradeLinks.port&&landFree(world,r.id,'plot')>0)
    const site=sites.find(r=>r.id===k.capitalId)??sites[0]
    if(!site)continue
    const quay=newBuilding(world.nextId++,'harbor',site.id,k.governmentId,'harbor_quay',1,true)
    quay.regionalBonus=site.perks.harbor??0
    quay.builtTick=world.tick
    world.buildings.push(quay)
  }
  recordHistory(world)
  return world
}
