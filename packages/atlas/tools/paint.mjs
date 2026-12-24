import {createWorld,ATLAS_REGIONS,BUILDING_BY_ID} from '../../sim/src/index.ts'
import {landBorders,cityBorders} from './borders.mjs'
import {planRegions} from './regions.mjs'
import {tradeRoutes} from './trade_routes.mjs'
import {districts} from './districts.mjs'

const X=400,Y=220,W=2400,H=1440
export function paint(map, fields){
  const count=map.regionCount??ATLAS_REGIONS.length
  const twin=count===14 && map.islands!==1
  const value=sampler(fields)
  if(twin)splitIslands(map,fields,value)
  const expanded=count>7
  const maskStep=count===14?16:expanded?20:30
  const noise=valueNoise(map.seed)
  const {land,coast}=landMask(value,noise)
  const towns=districts(map,fields,land,coast,count)
  const edges=landBorders(land,W)
  const world=createWorld(map.seed,{expanded,atlasBorders:count===14?towns.map((_,i)=>cityBorders(i+1,edges)):undefined})
  const cities=cityList(towns,world,edges,twin?map.west:null)
  const atlas=planRegions({seed:map.seed,cities,routes:[],rivers:map.rivers,maskStep,origin:[X,Y],size:[W,H]},land,ATLAS_REGIONS)
  if(twin)atlas.islands=2
  atlas.routes=tradeRoutes(atlas,land,coast)
  smoothRoutes(atlas.routes,land,value,noise)
  const regions=land.map(id=>id*maskStep)
  return {regions,atlas}
}

// Bilinear read of one field channel at map coordinates.
const sampler=fields=>(x,y,channel)=>{
  const u=Math.min((x+400)/4,598.999),v=Math.min((y+220)/4,358.999)
  const col=Math.floor(u),row=Math.floor(v),i=(row*600+col)*3+channel
  const a=u-col,b=v-row
  return (fields[i]*(1-a)+fields[i+3]*a)*(1-b)+(fields[i+1800]*(1-a)+fields[i+1803]*a)*b
}

// Two independent continental shelves with a continuous, navigable strait.
function splitIslands(map,fields,value){
  map.islands=2
  for(let i=0;i<fields.length;i+=3){
    const x=(i/3%600)*4-400,y=Math.floor(i/1800)*4-220
    const rock=fields[i+1],rain=fields[i+2]
    const rough=fields[i]-1+((x-800)/788)**2+((y-500)/482)**2
    const mid=800+48*Math.sin(y/143+map.seed%7)+rain*33
    const west=x<mid
    const shelf=1-((x-(west?334:1266))/409)**2-((y-(west?557:459))/480)**2
    fields[i]=Math.min(shelf+rough*.68+rain*.23,(Math.abs(x-mid)-59)/96)
    fields[i+1]=Math.max(0,Math.min(1,fields[i]*4))*rock
  }
  map.rivers=map.rivers.flatMap(line=>{
    const end=line.findIndex(([x,y])=>value(x,y,0)<0)
    const part=end<0?line:line.slice(0,end+1)
    return part.length>3?[part]:[]
  })
}

function valueNoise(seed){
  const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
  const table=Float32Array.from({length:65536},rand)
  return (x,y)=>{
    const i=Math.floor(x),j=Math.floor(y),k=i+256*j
    let u=x-i,v=y-j;u*=u*(3-2*u);v*=v*(3-2*v)
    return (table[k&65535]*(1-u)+table[k+1&65535]*u)*(1-v)+(table[k+256&65535]*(1-u)+table[k+257&65535]*u)*v
  }
}

// Land cells and their distance to the shoreline.
function landMask(value,noise){
  const land=new Uint8Array(W*H),coast=new Float32Array(W*H)
  for(let i=0;i<land.length;i++){
    const x=i%W-X,y=Math.floor(i/W)-Y
    land[i]=Number(value(x,y,0)+.046*(noise(x/8,y/8)-.5)>0)
    coast[i]=500
  }
  // Two-pass shoreline distance transform.
  for(const dir of [1,-1])for(let i=dir===1?0:land.length-1;i>=0&&i<land.length;i+=dir){
    for(const j of [i-dir,i-dir*W,i-dir*W+dir,i-dir*W-dir]){
    if(j>=0&&j<land.length)coast[i]=Math.min(coast[i],!!land[i]!==!!land[j]?0:coast[j]+(Math.abs(i-j)===1||Math.abs(i-j)===W?1:1.414))
    }}
  return {land,coast}
}

function cityList(towns,world,edges,west){
  return towns.map(([x,y],i)=>{
    const id=i+1
    const r=world.regions.find(v=>v.id===id),k=world.kingdoms.find(v=>v.id===r.kingdomId)
    const bonuses=Object.entries(ATLAS_REGIONS.find(def=>def.id===id).perks).map(([type,rate])=>{
      const {name,nameEn}=BUILDING_BY_ID[type]
      return {name,nameEn,percent:Math.round(rate*100)}
    })
    return {id,x,y,...(west?{island:west.includes(id)?1:2}:{}),kingdom:k.name,realm:k.id,bonuses,pop:Math.round(world.pops.reduce((n,p)=>p.regionId===id?n+p.size:n,0)),neighbors:r.neighbors,borders:cityBorders(id,edges)}
  })
}

// Round grid corners without moving the endpoints or crossing a shoreline.
function smooth(points,amplitude,value,noise){
  return points.map(([x,y],i)=>{
    const radius=Math.min(7,i,points.length-1-i)
    if(!radius)return [x,y]
    let u=0,v=0
    for(let j=i-radius;j<=i+radius;j++){u+=points[j][0];v+=points[j][1]}
    u=u/(2*radius+1)+amplitude*(noise(x/35,y/35)-.5)
    v=v/(2*radius+1)+amplitude*(noise(y/35,x/35)-.5)
    return value(u,v,0)>.05?[+u.toFixed(2),+v.toFixed(2)]:[x,y]
  })
}

function smoothRoutes(routes,land,value,noise){
  for(const r of routes){
    if(r.kind==='sea')continue
    const original=r.points
    r.points=smooth(original,6,value,noise).map(([x,y],i)=>{
      const id=land[Math.round(x)+X+W*(Math.round(y)+Y)]
      return id===r.a||id===r.b?[x,y]:original[i]
    })
  }
}
