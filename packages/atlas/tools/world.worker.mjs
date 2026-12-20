import {paint} from './paint.mjs'
import {splitKingdoms} from '../../sim/src/world.ts'

self.onmessage=({data})=>{
  if(data.owners){
    let seed
    do {
      seed=1+crypto.getRandomValues(new Uint32Array(1))[0]%999999999
    } while(seed===data.previous || Object.values(splitKingdoms(seed,undefined,true)).join()===data.owners)
    postMessage({seed})
    return
  }
  const bytes=Uint8Array.from(atob(data.fields),c=>c.charCodeAt(0))
  const {canvas,mask,atlas}=paint(data.map,new Float32Array(bytes.buffer),(w,h)=>new OffscreenCanvas(w,h),Path2D,1.25)
  const read=c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.buffer
  const pixels=read(canvas), regions=read(mask)
  postMessage({atlas,pixels,regions,width:canvas.width,height:canvas.height},[pixels,regions])
}
