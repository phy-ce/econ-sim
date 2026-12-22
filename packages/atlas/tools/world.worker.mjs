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
  const {regions,atlas}=paint(data.map,new Float32Array(bytes.buffer))
  postMessage({atlas,regions:regions.buffer},[regions.buffer])
}
