// Partition the same four-unit grid used by the terrain mesh. Settlement
// influence travels over land only. Rivers and steep ridges raise travel cost.
export function districts(map,fields,land,coast,count){
  const w=600,h=360,n=w*h, cardinal=[1,-1,w,-w]
  const pixel=i=>(i%w)*4+Math.floor(i/w)*9600
  const xy=i=>[i%w*4-400,Math.floor(i/w)*4-220]
  const cells=new Uint8Array(n), component=new Int32Array(n)
  const queue=new Int32Array(n),river=new Uint8Array(n)
  for(let i=0;i<n;i++)cells[i]=land[pixel(i)]
  for(const line of map.rivers)for(const [x,y] of line)river[(x+400)/4+(y+220)/4*w]=1
  const parts=[]
  for(let start=1;start<n;start++){
    if(!cells[start]||component[start])continue
    let tail=1
    queue[0]=start
    component[start]=start
    for(let head=0;head<tail;head++)for(const m of cardinal){
      const j=queue[head]+m
      if(!cells[j]||component[j])continue
      queue[tail++]=j
      component[j]=start
    }
    parts.push({start,tail})
  }
  const twin=map.islands===2
  const major=parts.sort((a,b)=>b.tail-a.tail).slice(0,twin?2:1)
  if(twin)major.sort((a,b)=>a.start%w-b.start%w)
  const main=new Set(major.map(p=>p.start))
  const west=[1,2,3,4,9,11,14]
  if(twin)map.west=west
  const towns=[], coastCount=Math.floor((count-1)/2)
  const owners=new Uint8Array(n), costs=new Float64Array(n).fill(Infinity)
  const buckets=[]
  function offer(i,id,cost){
    if(cost>=costs[i])return
    costs[i]=cost
    owners[i]=id
    ;(buckets[cost]??=[]).push(i)
  }
  // Preserve the original settlement order for older campaigns. The outer
  // settlements control access to the shoreline, the others occupy valleys.
  const outer=(count===14?[1,8,6,10,4,2]:count===10?[1,6,10,4]:[1,6,4])
  const ids=Array.from({length:count},(_,i)=>i+1)
  const sites=[]
  for(const id of [...outer,...ids.filter(id=>!outer.includes(id))]){
    const sector=outer.indexOf(id), maritime=sector>=0
    const angle=-2.55+sector*Math.PI*2/coastCount
    const side=west.includes(id)?0:1
    const rank=outer.filter(n=>west.includes(n)===!side).indexOf(id)
    const theta=-Math.PI/2+rank*2*Math.PI/3+(side ? .32 : -.32)
    const target=twin && maritime?[(side?1266:334)+294*Math.cos(theta),(side?459:557)+328*Math.sin(theta)]:maritime?[800+625*Math.cos(angle),500+366*Math.sin(angle)]:map.cities[id-1]
    let best=-Infinity,site=-1
    for(let y=maritime?71:97;y<(maritime?h-63:h-89);y+=2)for(let x=maritime?138:176;x<(maritime?w-138:w-176);x+=2){
      const i=y*w+x
      if(component[i]!==major[twin?side:0].start)continue
      const d=coast[pixel(i)]
      if(d<(maritime?45:88))continue
      let spacing=1e6
      for(const p of sites)spacing=Math.min(spacing,(x-p%w)**2+(y-Math.floor(p/w))**2)
      const separation=Math.sqrt(spacing)*4
      const distance=target?Math.hypot(x*4-400-target[0],y*4-220-target[1]):0
      const score=Math.min(separation,260)-Math.max(0,178-separation)*5-distance*.37
        -(maritime?Math.abs(d-84)*1.3:-Math.min(d,180)*.45)-fields[i*3+1]*55
      if(score>best){best=score;site=i}
    }
    if(site<0)throw Error('No viable settlement site')
    sites.push(site)
    towns[id-1]=xy(site)
    offer(site,id,0)
  }
  const interior=Uint8Array.from({length:count+1},(_,id)=>Number(!outer.includes(id)))
  const moves=[...cardinal,w+1,w-1,1-w,-w-1]
  function grow(){
    for(let cost=0;cost<buckets.length;cost++){
      const bucket=buckets[cost]
      if(!bucket)continue
      for(const i of bucket){
        if(cost!==costs[i])continue
        const id=owners[i]
        for(const m of moves){
          const j=i+m
          if(component[j]!==component[i]||costs[j]<=cost)continue
          const diagonal=Math.abs(m)!==w&&Math.abs(m)!==1
          if(diagonal && (!cells[i+Math.sign(m)*w]||!cells[j-Math.sign(m)*w]))continue
          const depth=coast[pixel(j)]
          if(interior[id] && depth<32)continue
          const ridge=fields[j*3+1]
          const resistance=1+ridge*ridge*5+river[j]*8+Math.abs(fields[j*3+2])*.65
            +(interior[id]?Math.max(0,95-depth)/42:0)
          offer(j,id,cost+Math.round((diagonal?14:10)*resistance))
        }
      }
    }
  }
  grow()
  // A peninsula may be cut off by an inland district. Fill only unclaimed
  // land from its adjoining shore, then group each offshore island as a unit.
  let tail=0
  for(let i=0;i<n;i++)if(owners[i]&&!interior[owners[i]])queue[tail++]=i
  const nearest=owners.slice()
  const islands=new Map()
  for(let head=0;head<tail;head++){
    const i=queue[head]
    for(const m of cardinal){
      const j=i+m
      if(j<0||j>=n||nearest[j]||Math.abs(i%w-j%w)>1)continue
      nearest[j]=nearest[i]
      queue[tail++]=j
      if(component[j] && !main.has(component[j])&&!islands.has(component[j]))islands.set(component[j],nearest[i])
    }
  }
  for(let i=0;i<n;i++){
    if(!main.has(component[i]))owners[i]=islands.get(component[i])??nearest[i]
    else if(!owners[i])owners[i]=nearest[i]
  }
  for(let y=0;y<h*4;y++)for(let x=0;x<w*4;x++){
    const i=y*w*4+x
    if(land[i])land[i]=owners[Math.min(h-1,(y+2)>>2)*w+Math.min(w-1,(x+2)>>2)]
  }
  return towns
}
