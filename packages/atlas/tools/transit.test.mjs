import test from 'node:test'
import assert from 'node:assert/strict'
import {inTransit} from './transit.mjs'

test('combine trading posts by origin, destination and good without counting resale',()=>{
  const buildings=[1,1,2].map((regionId,id)=>({id,regionId,typeId:'trading_post'}))
  const shipments=[
    {post:0,to:2,good:'tools',q:4.25},
    {post:1,to:2,good:'tools',q:5.5},
    {post:0,to:2,good:'wood',q:3},
    {post:2,to:1,good:'tools',q:1},
    {post:0,to:2,good:'tools',q:10,stale:true},
    {post:99,to:2,good:'tools',q:9},
    {to:2,good:'tools',q:11},
    {post:0,to:1,good:'tools',q:12}
  ]
  assert.deepEqual(inTransit({buildings,traders:{shipments}}),{
    '1:2':{from:1,to:2,quantity:12.75,goods:{tools:9.75,wood:3}},
    '2:1':{from:2,to:1,quantity:1,goods:{tools:1}}
  })
})
