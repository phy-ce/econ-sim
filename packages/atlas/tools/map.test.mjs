import {readFile} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {REGIONS,EXPANDED_REGIONS,BUILDING_BY_ID,regionPerk,createWorld,migrateWorld,step,ENCYCLOPEDIA_BY_ID,defaultCtx} from '../../sim/src/index.ts'
import {landBorders,cityBorders} from './borders.mjs'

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
  const world=createWorld(atlas.seed,{expanded:true})
  assert.deepEqual(atlas.cities.map(c=>c.id),EXPANDED_REGIONS.map(r=>r.id))
  const coords=new Map()
  for(const c of atlas.cities){
    assert.equal(at(c.x,c.y),c.id)
    const facilities=Object.values(BUILDING_BY_ID).filter(b=>regionPerk(c.id,b.id)>0)
    assert.equal(c.bonuses.length,facilities.length)
    for(const b of facilities)assert.ok(c.bonuses.some(item=>item.name===b.name && item.nameEn===b.nameEn &&
      item.percent===Math.round(regionPerk(c.id,b.id)*100)))
    assert.equal(c.realm,world.regions.find(r=>r.id===c.id).kingdomId)
    assert.deepEqual(c.neighbors,EXPANDED_REGIONS.find(r=>r.id===c.id).neighbors)
    coords.set(c.id,[c.x,c.y])
  }
  const expected=EXPANDED_REGIONS.flatMap(r=>r.neighbors.filter(id=>r.id<id).map(id=>r.id+'-'+id)).sort()
  const roads=atlas.routes.map(r=>[r.a,r.b].join('-')).sort()
  assert.deepEqual(roads,expected)
  for(const route of atlas.routes){
    const {a,b,points}=route
    assert.deepEqual(points[0],coords.get(a))
    assert.deepEqual(points.at(-1),coords.get(b))
    for(const [x,y] of points)assert.ok(at(x,y),'route crosses sea '+a+'-'+b)
  }
  const borders=landBorders(land,w)
  for(const c of atlas.cities)assert.deepEqual(c.borders,cityBorders(c.id,borders))
  const pairs=borders.map(p=>p.join('-'))
  t.diagnostic(JSON.stringify({seed:atlas.seed,borders,roadsOnly:roads.filter(p=>!pairs.includes(p)),bordersOnly:pairs.filter(p=>!roads.includes(p))}))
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
