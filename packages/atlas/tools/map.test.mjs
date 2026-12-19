import {readFile} from 'node:fs/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {REGIONS,createWorld} from '../../sim/src/index.ts'
import {landBorders,cityBorders} from './borders.mjs'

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
  for(let i=0;i<land.length;i++)land[i]=Math.round(pixels[4*i]/30)
  const at=(x,y)=>land[(Math.round(y)+atlas.origin[1])*w+Math.round(x)+atlas.origin[0]]
  const world=createWorld(atlas.seed)
  assert.deepEqual(atlas.cities.map(c=>c.id),REGIONS.map(r=>r.id))
  const coords=new Map()
  for(const c of atlas.cities){
    assert.equal(at(c.x,c.y),c.id)
    assert.equal(c.realm,world.regions.find(r=>r.id===c.id).kingdomId)
    assert.deepEqual(c.neighbors,REGIONS.find(r=>r.id===c.id).neighbors)
    coords.set(c.id,[c.x,c.y])
  }
  const expected=REGIONS.flatMap(r=>r.neighbors.filter(id=>r.id<id).map(id=>r.id+'-'+id)).sort()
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
