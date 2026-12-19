// Pack the existing client art at HUD resolution. Rerun when its manifest changes.
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {readFile,writeFile} from 'node:fs/promises'
const root=new URL('../../client/public/assets/icons/',import.meta.url)
const {cell,columns,icons}=JSON.parse(await readFile(new URL('manifest.json',root)))
const size=96
const canvas=createCanvas(8*size,Math.ceil(icons.length/8)*size)
const ctx=canvas.getContext('2d')
ctx.imageSmoothingQuality='high'
const sheets=new Map(), slots={}
for(const [i,icon] of icons.entries()){
  if(!sheets.has(icon.sheet))sheets.set(icon.sheet,await loadImage(await readFile(new URL(icon.sheet+'.webp',root))))
  const key=(icon.sheet.startsWith('buildings-')?'b-':'')+icon.id
  slots[key]=i
  ctx.drawImage(sheets.get(icon.sheet),icon.slot%columns*cell,Math.floor(icon.slot/columns)*cell,cell,cell,
    i%8*size,Math.floor(i/8)*size,size,size)
}
await writeFile(new URL('../game/icons.webp',import.meta.url),canvas.toBuffer('image/webp',94))
await writeFile(new URL('../game/icons.json',import.meta.url),JSON.stringify(slots,null,2)+'\n')
