import {createWorld,EXPANDED_REGIONS,BUILDING_BY_ID} from '../../sim/src/index.ts'
import {landBorders,cityBorders} from './borders.mjs'
export function paint(map, fields, createCanvas, Path2D, S=1.6){
function value(x,y,channel){
 const u=Math.min((x+400)/4,598.999),v=Math.min((y+220)/4,358.999)
 const col=Math.floor(u),row=Math.floor(v),i=(row*600+col)*3+channel
 const a=u-col,b=v-row
 return (fields[i]*(1-a)+fields[i+3]*a)*(1-b)+(fields[i+1800]*(1-a)+fields[i+1803]*a)*b
}
// Round grid corners without moving the endpoints or crossing a shoreline.
function smooth(points,amplitude){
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
function trace(points){
 const path=new Path2D()
 path.moveTo(...points[0])
 for(const p of points.slice(1))path.lineTo(...p)
 return path
}
const expanded=map.cities.length===EXPANDED_REGIONS.length
const maskStep=expanded?20:30
const world=createWorld(map.seed,{expanded})
const cities=map.cities.map(([x,y],i)=>{
 const id=i+1
 const r=world.regions.find(v=>v.id===id),k=world.kingdoms.find(v=>v.id===r.kingdomId)
 const bonuses=Object.entries(EXPANDED_REGIONS.find(def=>def.id===id).perks).map(([type,rate])=>{
  const {name,nameEn}=BUILDING_BY_ID[type]
  return {name,nameEn,percent:Math.round(rate*100)}
 })
 return {id,x,y,name:r.name,kingdom:k.name,realm:k.id,bonuses,pop:Math.round(world.pops.reduce((n,p)=>p.regionId===id?n+p.size:n,0)),neighbors:r.neighbors}
})
const X=400,Y=220,W=2400,H=1440
let seed=map.seed
const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296)
const pick=a=>a[Math.floor(rand()*a.length)]
function surface(s=1){
 const canvas=createCanvas(W*s,H*s),ctx=canvas.getContext('2d')
 ctx.scale(s,s);ctx.translate(X,Y)
 return [canvas,ctx]
}
const [mask,m]=surface()
const table=Float32Array.from({length:65536},rand)
function noise(x,y){
 const i=Math.floor(x),j=Math.floor(y),k=i+256*j
 let u=x-i,v=y-j;u*=u*(3-2*u);v*=v*(3-2*v)
 return (table[k&65535]*(1-u)+table[k+1&65535]*u)*(1-v)+(table[k+256&65535]*(1-u)+table[k+257&65535]*u)*v
}
const pixels=m.getImageData(0,0,W,H),data=pixels.data
const land=new Uint8Array(W*H),coast=new Float32Array(W*H)
for(let i=0;i<land.length;i++){
 const x=i%W-X,y=Math.floor(i/W)-Y
 if(value(x,y,0)+.046*(noise(x/8,y/8)-.5)>0){
  const u=x+88*(noise(x/137,y/137)-.5)+18*(noise(x/19,y/19)-.5)
  const v=y+88*(noise(y/117,x/117)-.5)+18*(noise(y/24,x/24)-.5)
  let best=Infinity
  for(const c of cities){
   const dist=(u-c.x)**2+(v-c.y)**2
   if(dist<best){best=dist;land[i]=c.id}
  }
 }
 data[i*4]=land[i]*maskStep;data[i*4+3]=255
 coast[i]=100
}
m.putImageData(pixels,0,0)
const edges=landBorders(land,W)
for(const city of cities)city.borders=cityBorders(city.id,edges)
// Two-pass shoreline distance transform.
for(const dir of [1,-1])for(let i=dir===1?0:land.length-1;i>=0&&i<land.length;i+=dir){
 for(const j of [i-dir,i-dir*W,i-dir*W+dir,i-dir*W-dir]){
 if(j>=0&&j<land.length)coast[i]=Math.min(coast[i],!!land[i]!==!!land[j]?0:coast[j]+(Math.abs(i-j)===1||Math.abs(i-j)===W?1:1.414))
 }}
const clamp=x=>Math.min(1,Math.max(0,x)),mix=(a,b,f)=>a+(b-a)*clamp(f)
const [canvas,c]=surface(S),w=canvas.width,h=canvas.height
const image=c.createImageData(w,h),rgb=image.data,heights=new Float32Array(w*h)
function index(x,y){return Math.floor(x+X)+W*Math.floor(y+Y)}
function height(x,y){
 const a=noise(x/163,y/163),b=noise(x/73,y/73)
 const strength=value(x,y,1)
 const u=x+70*a+17*b,v=y+64*noise(x/139,y/139)+20*noise(x/39,y/39)
 let mountain=0,weight=1
 for(let k=94;k>0.9;k*=0.48){
 const r=1-Math.abs(2*noise(u/k,v/k)-1)
 mountain+=weight*r*r*k;weight*=0.48+0.52*r
 }
 return mountain*(0.065+clamp(strength*.92+(a-.5)*.45)*0.78)+a*8+b*4
}
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
 const x=i/S-X,y=j/S-Y,k=index(x,y)
 if(land[k])heights[i+j*w]=height(x,y)*clamp(coast[k]/26)
}
for(let j=0;j<h;j++)for(let i=0;i<w;i++){
 const n=i+j*w,x=i/S-X,y=j/S-Y,k=index(x,y),d=coast[k],z=heights[n]
 const grain=(rand()-.5)*10,cloud=noise(x/93,y/93)*.5+noise(x/42,y/42)*.3+noise(x/14,y/14)*.2
 let r,g,b
 if(!land[k]){
 const s=Math.exp(-d/37),shine=grain*.42+cloud*17+noise(x/18,y/3)*4+(d<2?75:0)
 r=15+shine+s*34;g=61+shine+s*80;b=80+shine+s*67
 }else{
 const slope=(heights[n-1]-heights[n+1])*.24+(heights[n-w]-heights[n+w])*.36
 const l=1+Math.tanh(slope)*.43+Math.tanh((heights[n-7]-heights[n+7]+heights[n-w*6]-heights[n+w*6])/18)*.21
 const dry=clamp(cloud*1.55-.29-value(x,y,2)*.53+(land[k]===2?.22:land[k]===5?-.3:land[k]===9?.36:0))
 const rock=clamp((z-16)/26),snow=clamp((z-(land[k]===8?42:57)+cloud*12)/22),beach=clamp((5-d)/4)
 r=mix(mix(mix(80,183,dry),133,rock),228,snow)
 g=mix(mix(mix(116,166,dry),123,rock),231,snow)
 b=mix(mix(mix(73,92,dry),107,rock),213,snow)
 if(land[k]===10){r+=38*rock*(1-snow);g-=27*rock*(1-snow);b-=34*rock*(1-snow)}
 r=mix(r,221,beach)*l+grain;g=mix(g,200,beach)*l+grain;b=mix(b,144,beach)*l+grain
 }
 rgb[n*4]=r;rgb[n*4+1]=g;rgb[n*4+2]=b;rgb[n*4+3]=255
}
c.putImageData(image,0,0)
const poly=(pts,col)=>{c.beginPath();for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i],pts[i+1]);c.closePath();c.fillStyle=col;c.fill()}
const ellipse=(x,y,a,b,col)=>{c.fillStyle=col;c.beginPath();c.ellipse(x,y,a,b,0,0,Math.PI*2);c.fill()}
function line(path,col,size,dashes=[]){c.strokeStyle=col;c.lineWidth=size;c.setLineDash(dashes);c.stroke(path)}
function tree(x,y,s){
 ellipse(x+s*.24,y,s*.53,s*.16,'#182d2880')
 const t=rand()
 for(let n=0;n<3;n++){
 const a=s*(.36-.065*n),v=y-n*.24*s
 poly([x-a,v,x,v-s*.57,x+a,v,x,v+s*.09],t<.5?'#213f34':'#294839')
 poly([x-a,v,x,v-s*.57,x-.04*s,v+.04*s],pick(['#55773d','#66854a','#4c713e','#74904e']))
 }}
const fieldColors=['#c4ae5a','#a49c45','#cbb55f','#a67a3f','#806f39','#a9ac5f','#d2bb6c']
for(let i=0;i<4500;i++){
 const x=rand()*W-X,y=rand()*H-Y,k=index(x,y)
 if(!land[k]||coast[k]<22||height(x,y)>(land[k]===9?19:12)||noise(x/61,y/61)>(land[k]===9?.74:.43))continue
 c.save();c.translate(x,y);c.scale(1,.58);c.rotate(noise(x/123,y/123)*3);c.globalAlpha=.72
 for(let n=-1;n<=1;n++){
 c.fillStyle=pick(fieldColors);c.fillRect(n*10,-10,9,20)
 c.fillStyle='#52492248';for(let j=0;j<5;j++)c.fillRect(n*10+2*j,-10,.6,20)
 }c.restore()
}
const forest=[]
for(let i=0;i<145000;i++){
 const x=rand()*W-X,y=rand()*H-Y,k=index(x,y)
 if(!land[k]||coast[k]<7||height(x,y)>29)continue
 if(noise(x/71,y/71)*.62+noise(x/25,y/25)*.38+value(x,y,2)*.36>(land[k]===5?.36:land[k]===8?.44:land[k]===9?.76:land[k]===2?.65:.53))forest.push([x,y,6+rand()*8])
}
forest.sort((a,b)=>a[1]-b[1]).forEach(t=>tree(...t))
c.lineJoin=c.lineCap='round'
for(const r of map.rivers){
 const path=trace(smooth(r,15))
 line(path,'#4f563daa',7);line(path,'#b2c697',5);line(path,'#438393',3.6);line(path,'#96c6b5',.9)
}
for(const r of map.routes){
 r.points=smooth(r.points,9)
 const path=trace(r.points)
 line(path,'#48352566',5);line(path,'#b79968',3.2);line(path,'#e2c18a',1.3)
}

function house(x,y,s,tower=false){
 c.save();c.translate(x,y);c.scale(s,s)
 ellipse(3,0,8,3,'#32281788')
 const a=tower?15:6
 poly([-5,-2,1,1,1,1-a,-5,-2-a],'#f4d6a1')
 poly([1,1,6,-2,6,-2-a,1,1-a],'#96704c')
 c.fillStyle='#533c2d';c.fillRect(-3,-a+1,1.5,2);c.fillRect(2,-a+2,1.5,2)
 const tip=tower?-a-12:-a-6
 poly([-6,-a-2,0,tip,2,-a+1],tower?'#59666b':'#d96e39')
 poly([2,-a+1,0,tip,7,-a-2],tower?'#253b48':'#763b29')
 if(tower){c.fillRect(0,tip-5,.6,6);poly([0,tip-5,6,tip-4,0,tip-2],'#d94328')}
 c.restore()
}
function mill(x,y,s){
 c.save();c.translate(x,y);c.scale(s,s)
 ellipse(6,1,16,4,'#392a2277')
 poly([-9,0,-6,-25,6,-25,10,0,0,4],'#f6e8bf')
 poly([1,-24,6,-25,10,0,1,4],'#ad8262')
 poly([-9,-24,0,-34,9,-24,0,-21],'#913c26')
 c.fillStyle='#51342a';c.fillRect(-4,-5,4,7);c.fillRect(4,-13,2,4)
 c.translate(0,-21);c.rotate(.57)
 for(let i=0;i<4;i++){
  c.rotate(Math.PI/2)
  c.fillStyle='#563824';c.fillRect(-.85,-22,1.7,22)
  c.fillStyle='#ffe7b0';c.fillRect(1,-21,4.5,14)
  for(let n=0;n<4;n++){c.fillStyle='#935436';c.fillRect(0,-21+n*4,5.5,.7)}
 }
 ellipse(0,0,2.4,2.4,'#60372a')
 c.restore()
}
function foundry(x,y){
 c.save();c.translate(x,y)
 for(const [u,h] of [[-9,28],[1,42],[11,32]]){
  poly([u-4,0,u-2,-h,u+3,-h,u+5,0],'#6a3b2d')
  poly([u-4,0,u-2,-h,u,-h,u,0],'#cf8054')
  c.fillStyle='#412e2a';c.fillRect(u-3,-h-1,7,3)
  c.fillStyle='#e5bf90';c.fillRect(u-2,-h+4,5,2)
  for(let p=0;p<5;p++)ellipse(u+p*2,-h-4-p*3,2+p,2+p,'#dad1bd59')
 }
 poly([-21,-3,-21,-14,0,-9,0,5],'#c68156')
 poly([0,-9,18,-16,18,-2,0,5],'#613d37')
 poly([-21,-14,-4,-21,18,-16,0,-9],'#394555')
 for(let j=0;j<4;j++){c.fillStyle='#ffd175';c.fillRect(-18+j*5,-10+j,2,4)}
 c.restore()
}
for(const {x,y,id} of cities){
 for(let i=0;i<7;i++){
 const a=rand()*6.28,r=65+rand()*75,xx=x+Math.cos(a)*r,yy=y+Math.sin(a)*r*.7
 if(land[index(xx,yy)]===id)for(let j=0;j<5;j++)house(xx+rand()*15,yy+rand()*9,.5)
 }
 ellipse(x,y,50,22,'#50372555');ellipse(x,y-4,43,17,'#ac9065')
 const town=[]
 for(let i=0;i<54;i++){const a=rand()*6.28,r=Math.sqrt(rand());town.push([x+40*r*Math.cos(a),y-5+18*r*Math.sin(a),.75+rand()*.6])}
 town.sort((a,b)=>a[1]-b[1]).forEach(p=>house(...p))
 for(const [dx,dy,s] of [[-15,-4,1.15],[9,-6,1.4],[0,-1,1.8],[-9,5,1],[12,5,1]])house(x+dx,y+dy,s,true)
 if(id===9||id===2)mill(x+24,y+7,id===9?1.2:.9)
 if(id===6||id===10)foundry(x-19,y+6)
 if(id===8)for(let i=0;i<9;i++)tree(x-35+i*7,y+8+Math.sin(i)*4,12+(i%4)*3)
}
return {canvas,mask,atlas:{seed:map.seed,cities,routes:map.routes,maskStep,origin:[X,Y],size:[W,H]}}
}
