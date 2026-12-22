import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {createWorld,ATLAS_REGIONS,step,migrateWorld} from '../../sim/src/index.ts'
import {planRegions,rollStart} from './regions.mjs'

const atlas = JSON.parse(await readFile(new URL('../game/atlas.json',import.meta.url)))
test('baked regions reproduce from the mask, rivers and seed',async()=>{
  const [w,h]=atlas.size
  const ctx=createCanvas(w,h).getContext('2d')
  ctx.drawImage(await loadImage(await readFile(new URL('../game/regions.png',import.meta.url))),0,0)
  const pixels=ctx.getImageData(0,0,w,h).data
  const ids=Uint8Array.from({length:w*h},(_,i)=>Math.round(pixels[4*i]/atlas.maskStep))
  const fresh=structuredClone(atlas)
  for(const c of fresh.cities){delete c.name;delete c.nameEn;delete c.terrain}
  assert.deepEqual(planRegions(fresh,ids,ATLAS_REGIONS),atlas)
  for(const c of atlas.cities){
    assert.equal(c.name.split(' ').length,2)
    assert.equal(c.name.split(' ')[1],c.terrain.type)
    assert.equal(c.terrain.adjacent,c.borders.length)
    if(c.terrain.type==='강변')assert.ok(c.terrain.river)
    if(c.terrain.type==='해안')assert.ok(!c.terrain.inland)
    if(c.terrain.type==='산맥')assert.ok(c.terrain.mountain)
  }
})

test('new game dice are reproducible, respect caps and survive save migration',()=>{
  const world=createWorld(atlas.seed,{atlasBorders:atlas.cities.map(c=>c.borders)})
  const replay=structuredClone(world)
  const baseline=structuredClone(world.regions)
  rollStart(world,atlas.cities,ATLAS_REGIONS)
  rollStart(replay,atlas.cities,ATLAS_REGIONS)
  assert.deepEqual(world.regions,replay.regions)
  assert.ok(world.regions.some((r,i)=>r.land.arable>baseline[i].land.arable))
  for(const r of world.regions){
    const base=baseline[r.id-1]
    const capital=world.kingdoms.some(k=>k.capitalId===r.id)
    assert.equal(r.traits.length,capital?2:1)
    for(const b of world.buildings.filter(b=>b.regionId===r.id))assert.equal(b.regionalBonus,r.perks[b.typeId]??0)
    if(capital)assert.ok(['교역 중심지','공업 중심지'].includes(r.traits[1].name))
    assert.equal(r.name,atlas.cities[r.id-1].name)
    for(const key of ['forest','arable','plot'])assert.ok(r.land[key]>=base.land[key])
    for(const key of ['iron','coal']){
      assert.ok(r.deposits[key]>=base.deposits[key])
      assert.ok(r.deposits[key]<=ATLAS_REGIONS[r.id-1].veins[key])
    }
    assert.equal(r.land.ore,r.deposits.iron+r.deposits.coal)
  }
  const restored=JSON.parse(JSON.stringify(world))
  migrateWorld(restored)
  assert.deepEqual(restored.regions.map(r=>r.land),world.regions.map(r=>r.land))
  for(let i=0;i<30;i++)step(restored,[])
  assert.equal(restored.tick,world.tick+30)
})
