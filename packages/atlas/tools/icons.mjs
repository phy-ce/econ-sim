// Pack the shared client art and the Godot-specific sheets at HUD resolution.
import {createCanvas,loadImage} from '@napi-rs/canvas'
import {readFile,writeFile} from 'node:fs/promises'
const root=new URL('../../client/public/assets/icons/',import.meta.url)
const {cell,columns,icons}=JSON.parse(await readFile(new URL('manifest.json',root)))
const size=96
const extra=[
  ['terrain-facilities',[
    'terrain-range','terrain-highlands','terrain-plains','terrain-forest',
    'terrain-river','terrain-coast','b-tailor','b-cabinet',
    'b-harbor','sea_transport','b-railway','transport'
  ],[0,361,721,1086,1448],[0,341,720,1086]],
  ['economy',[
    'war','debt','interest','welfare','supply-build','materials','population','productivity',
    'buildings','state-firms','wages','research-points','mint','treasury','cloth','luxury_cloth'
  ],[0,318,620,944,1254],[0,315,626,930,1254]]
]
const keys=extra.flatMap(([,ids])=>ids)
const base=icons.map(icon=>{
  let key=(icon.sheet.startsWith('buildings-')?'b-':'')+icon.id
  if(key==='b-railway')key='b-steam-rail'
  return {...icon,key}
}).filter(({key})=>!key.startsWith('region-')&&!keys.includes(key))
const canvas=createCanvas(8*size,Math.ceil((base.length+keys.length)/8)*size)
const ctx=canvas.getContext('2d')
ctx.imageSmoothingQuality='high'
const sheets=new Map(), slots={}
for(const [i,icon] of base.entries()){
  if(!sheets.has(icon.sheet))sheets.set(icon.sheet,await loadImage(await readFile(new URL(icon.sheet+'.webp',root))))
  slots[icon.key]=i
  ctx.drawImage(sheets.get(icon.sheet),icon.slot%columns*cell,Math.floor(icon.slot/columns)*cell,cell,cell,
    i%8*size,Math.floor(i/8)*size,size,size)
}
// The source sheets have uneven transparent gutters. Fit the opaque bounds
// inside each cell without changing aspect ratio or bleeding into neighbours.
for(const [sheet,ids,xs,ys] of extra){
  const image=await loadImage(await readFile(new URL('art/'+sheet+'.png',import.meta.url)))
  if(image.width!==xs.at(-1)||image.height!==ys.at(-1))throw Error(sheet+' dimensions changed')
  const src=createCanvas(image.width,image.height).getContext('2d')
  src.drawImage(image,0,0)
  const {data}=src.getImageData(0,0,image.width,image.height)
  for(const [j,key] of ids.entries()){
    const col=j%4,row=Math.floor(j/4)
    let x0=xs[col+1],y0=ys[row+1],x1=-1,y1=-1
    for(let y=ys[row];y<ys[row+1];y++)for(let x=xs[col];x<xs[col+1];x++){
      if(data[4*(y*image.width+x)+3]<96)continue
      x0=Math.min(x,x0); x1=Math.max(x,x1)
      y0=Math.min(y,y0); y1=Math.max(y,y1)
    }
    if(x1<x0||key in slots)throw Error('Empty or duplicate icon '+key)
    const w=x1-x0+1,h=y1-y0+1,s=88/Math.max(w,h),i=Object.keys(slots).length
    slots[key]=i
    ctx.drawImage(image,x0,y0,w,h,i%8*size+(size-w*s)/2,Math.floor(i/8)*size+(size-h*s)/2,w*s,h*s)
  }
}
await writeFile(new URL('../game/icons.webp',import.meta.url),canvas.toBuffer('image/webp',94))
await writeFile(new URL('../game/icons.json',import.meta.url),JSON.stringify(slots,null,2)+'\n')
