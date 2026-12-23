import {readFile} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {REGIONS,EXPANDED_REGIONS,BUILDING_BY_ID,regionPerk,createWorld,migrateWorld,step,ENCYCLOPEDIA_BY_ID,defaultCtx} from '../../sim/src/index.ts'
import {landBorders,cityBorders} from './borders.mjs'
import {freightRate,shippingRate,ATLAS_REGIONS,DEFAULT_ALLOCATION} from '../../sim/src/index.ts'
import {borderCost} from '../../sim/src/kingdoms.ts'

test('prospecting help reports the correct mineral limits on both maps',()=>{
  for(const expanded of [false,true]){
    const world=createWorld(52,{expanded})
    for(const def of expanded?EXPANDED_REGIONS:REGIONS){
      const {bars}=ENCYCLOPEDIA_BY_ID['forests-veins'].live.run(world,{...defaultCtx(world),regionId:def.id})
      assert.deepEqual(bars.slice(0,2).map(b=>b.max),[Math.max(1,def.veins.iron),Math.max(1,def.veins.coal)])
    }
  }
})

test('land adjacency excludes corners, water and row wraps',()=>{
  assert.deepEqual(landBorders([1,0,2,3,4,0],3),[[1,3],[3,4]])
})

test('default atlas, mask and routes match the economic world',async t=>{
  const atlas=JSON.parse(await readFile(new URL('../game/atlas.json',import.meta.url)))
  const image=await loadImage(await readFile(new URL('../game/regions.png',import.meta.url)))
  const [w,h]=atlas.size
  assert.deepEqual([image.width,image.height],[w,h])
  const ctx=createCanvas(w,h).getContext('2d')
  ctx.drawImage(image,0,0)
  const pixels=ctx.getImageData(0,0,w,h).data
  const land=new Uint8Array(w*h)
  for(let i=0;i<land.length;i++)land[i]=Math.round(pixels[4*i]/atlas.maskStep)
  const at=(x,y)=>land[(Math.round(y)+atlas.origin[1])*w+Math.round(x)+atlas.origin[0]]
  const world=createWorld(atlas.seed,{atlasBorders:atlas.cities.map(c=>c.borders)})
  for(const k of world.kingdoms)k.allocationLaw={...DEFAULT_ALLOCATION}
  assert.deepEqual(atlas.cities.map(c=>c.id),ATLAS_REGIONS.map(r=>r.id))
  assert.equal(atlas.markets.length,2)
  for(const island of [1,2]){
    const group=atlas.cities.filter(c=>c.island===island)
    assert.equal(group.length,7)
    assert.ok(group.some(c=>c.port))
    for(const c of group)assert.ok(c.borders.every(i=>atlas.cities[i-1].island===island))
  }
  assert.ok(atlas.cities.filter(c=>c.terrain.inland).length>atlas.cities.length/2)
  const coords=new Map()
  for(const c of atlas.cities){
    assert.equal(at(c.x,c.y),c.id)
    const facilities=Object.values(BUILDING_BY_ID).filter(b=>regionPerk(c.id,b.id)>0)
    assert.equal(c.bonuses.length,facilities.length)
    for(const b of facilities)assert.ok(c.bonuses.some(item=>item.name===b.name && item.nameEn===b.nameEn &&
      item.percent===Math.round(regionPerk(c.id,b.id)*100)))
    assert.equal(c.realm,world.regions.find(r=>r.id===c.id).kingdomId)
    assert.deepEqual(c.neighbors,cityBorders(c.id,atlas.routes.filter(r=>r.kind==='land').map(({a,b})=>[a,b])).sort((a,b)=>a-b))
    world.regions[c.id-1].tradeLinks={destinations:c.neighbors,port:!!c.port,island:c.island}
    coords.set(c.id,[c.x,c.y])
  }
  const roads=atlas.routes.map(r=>[r.a,r.b].join('-')).sort()
  assert.equal(roads.length,new Set(roads).size)
  assert.ok(atlas.routes.some(r=>r.kind==='sea'))
  for(const route of atlas.routes){
    const {a,b,points}=route
    const sea=route.kind==='sea'
    if(route.kind==='ocean'){
      assert.deepEqual([a,b],[0,-1])
      for(const [x,y] of points)assert.equal(at(x,y),0)
      continue
    }
    if(sea){
      assert.equal(b,1-atlas.cities[a-1].island)
      assert.deepEqual(points.at(-1),[atlas.markets[-b].x,atlas.markets[-b].y])
      assert.ok(atlas.cities[a-1].terrain.portSuitable)
      assert.deepEqual(points[0],atlas.cities[a-1].port)
      for(const [x,y] of points)assert.equal(at(x,y),0)
      continue
    }
    assert.equal(freightRate(world,a,b,'grain'),shippingRate(world,a)/world.regions[a-1].market.grain.price+borderCost(world,a,b,'grain'))
    assert.ok(atlas.cities[a-1].borders.includes(b))
    assert.deepEqual(points[0],coords.get(a))
    assert.deepEqual(points.at(-1),coords.get(b))
    for(const [x,y] of points)assert.ok([a,b].includes(at(x,y)),'land route left pair '+a+'-'+b)
  }
  const borders=landBorders(land,w)
  for(const c of atlas.cities)assert.deepEqual(c.borders,cityBorders(c.id,borders))
  const copy=migrateWorld(JSON.parse(JSON.stringify(world)))
  assert.deepEqual(copy.regions.map(r=>r.tradeLinks),world.regions.map(r=>r.tradeLinks))
  for(let day=0;day<14;day++){
    step(copy)
    for(const s of copy.traders.shipments){
      const post=copy.buildings.find(b=>b.id===s.post)
      if(s.viaOcean)assert.ok(copy.regions[s.to-1].tradeLinks.port)
      else if(post && !s.stale)assert.ok(copy.regions[post.regionId-1].tradeLinks.destinations.includes(s.to))
    }
  }
  t.diagnostic(JSON.stringify({seed:atlas.seed,roads:roads.length,ports:atlas.cities.filter(c=>c.port).length}))
})

test('classic and expanded saves for the same seed keep their own populations and roads',()=>{
  for(const expanded of [true,false]){
    const defs=expanded?EXPANDED_REGIONS:REGIONS
    const world=createWorld(42,{expanded})
    assert.equal(world.regions.length,expanded?10:7)
    assert.equal(world.regions.reduce((n,r)=>n+r.neighbors.length,0),expanded?34:18)
    const copy=migrateWorld(JSON.parse(JSON.stringify(world)))
    for(let day=0;day<60;day++)step(copy)
    for(const r of copy.regions){
      assert.deepEqual(r.neighbors,defs[r.id-1].neighbors)
      assert.ok(r.neighbors.every(id=>copy.regions[id-1].neighbors.includes(r.id)))
      assert.ok(copy.pops.some(p=>p.regionId===r.id&&p.size>0))
      assert.ok(copy.buildings.some(b=>b.regionId===r.id))
      assert.ok(Object.values(r.market).every(m=>Number.isFinite(m.price)))
    }
    assert.equal(copy.metrics.length,2)
    for(const kingdom of copy.kingdoms){
      const regions=copy.regions.filter(r=>r.kingdomId===kingdom.id)
      assert.ok(regions.length>=2&&regions.some(r=>r.tier<=2))
    }
  }
})
