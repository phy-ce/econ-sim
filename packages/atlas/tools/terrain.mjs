// Bake the Godot generator's terrain fields into the web map textures.
import {createCanvas, Path2D} from '@napi-rs/canvas'
import fs from 'node:fs'
import {paint} from './paint.mjs'
const map=JSON.parse(fs.readFileSync(new URL('../.cache/geography.json',import.meta.url)))
const raw=fs.readFileSync(new URL('../.cache/fields.bin',import.meta.url))
const fields=new Float32Array(raw.buffer,raw.byteOffset,raw.length/4)
const game=new URL('../game/',import.meta.url)
const {canvas,mask,atlas}=paint(map,fields,createCanvas,Path2D)
fs.writeFileSync(new URL('regions.png',game),mask.toBuffer('image/png'))
fs.writeFileSync(new URL('landscape.webp',game),canvas.toBuffer('image/webp',91))
fs.writeFileSync(new URL('atlas.json',game),JSON.stringify(atlas))
