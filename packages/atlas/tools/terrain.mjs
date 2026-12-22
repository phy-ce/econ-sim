// Bake the Godot generator's terrain fields into the web map textures.
import {createCanvas} from '@napi-rs/canvas'
import fs from 'node:fs'
import {paint} from './paint.mjs'
const map=JSON.parse(fs.readFileSync(new URL('../.cache/geography.json',import.meta.url)))
const raw=fs.readFileSync(new URL('../.cache/fields.bin',import.meta.url))
const fields=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4)
const game=new URL('../game/',import.meta.url)
const {regions,atlas}=paint(map,fields)
const mask=createCanvas(...atlas.size)
const ctx=mask.getContext('2d')
const image=ctx.createImageData(...atlas.size)
for(let i=0;i<regions.length;i++){
  image.data[4*i]=regions[i]
  image.data[4*i+3]=255
}
ctx.putImageData(image,0,0)
fs.writeFileSync(new URL('regions.png',game),mask.toBuffer('image/png'))
fs.writeFileSync(new URL('atlas.json',game),JSON.stringify(atlas))
