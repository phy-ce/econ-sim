// All coordinates here use the same land mask as region picking.
export function tradeRoutes(atlas,land,coast) {
  const grid=routeGrid(atlas,land,coast)
  const {sea,cells}=openSea(grid)
  const ports=choosePorts(atlas,land,grid,cells)
  const path=pathFinder(grid,sea)
  const routes=landRoutes(atlas.cities,grid,path)
  if(atlas.islands===2)return [...routes,...marketRoutes(atlas,grid,cells,ports,path)]
  // Zero denotes the shared ocean exchange. No port-to-port edge exists.
  for(const city of atlas.cities)if(city.port)routes.push({a:city.id,b:0,kind:'sea',points:[city.port]})
  return routes
}

// Eight-unit cells over the mask, with owner and shoreline depth.
function routeGrid({size:[width,height],origin:[ox,oy]},land,coast){
  const step=8, cols=Math.floor(width/step), rows=Math.floor(height/step)
  const count=cols*rows, dx=ox%step, dy=oy%step
  const point=i=>[i%cols*step+dx-ox,Math.floor(i/cols)*step+dy-oy]
  const cell=c=>Math.round((c.x+ox-dx)/step)+cols*Math.round((c.y+oy-dy)/step)
  const pixel=i=>i%cols*step+dx+(Math.floor(i/cols)*step+dy)*width
  const area=Uint8Array.from({length:count},(_,i)=>land[pixel(i)])
  const depth=Float32Array.from({length:count},(_,i)=>coast[pixel(i)])
  return {cols,count,point,cell,area,depth}
}

// Keep enclosed lakes and shallow bottlenecks out of the ocean network.
function openSea({cols,count,area,depth}){
  const sea=new Uint8Array(count)
  const cells=[]
  function visit(i){
    if(i<0||i>=count||sea[i]||area[i]||depth[i]<12)return
    sea[i]=1
    cells.push(i)
  }
  for(let i=0;i<count;i++)if(i<cols||i>=count-cols||i%cols===0||i%cols===cols-1)visit(i)
  for(let n=0;n<cells.length;n++){
    const i=cells[n]
    if(i%cols)visit(i-1)
    if(i%cols<cols-1)visit(i+1)
    visit(i-cols)
    visit(i+cols)
  }
  return {sea,cells}
}

// Select a sheltered access point close to town, on its own shoreline.
function choosePorts({cities,size:[width],origin:[ox,oy]},land,{point,depth},cells){
  const ports=new Map()
  for(const c of cities){
    c.neighbors=[]
    if(c.terrain.inland)continue
    let best=Infinity
    for(const i of cells){
      if(depth[i]<20||depth[i]>29)continue
      const [x,y]=point(i), distance=Math.hypot(c.x-x,c.y-y)
      if(distance>300||distance>=best)continue
      let shore=0,valid=true
      for(let j=0;j<=distance;j+=3){
        const owner=land[Math.round(y+oy+(c.y-y)*j/distance)*width+Math.round(x+ox+(c.x-x)*j/distance)]
        if(owner && !shore)shore=j
        if((owner && owner!==c.id)||(!owner && shore)){valid=false;break}
      }
      if(valid && shore && shore<=40){
        best=distance
        ports.set(c.id,i)
      }
    }
    c.port=ports.has(c.id)?point(ports.get(c.id)):null
    c.terrain.portSuitable=!!c.port
  }
  return ports
}

function pathFinder({cols,count,point,area,depth},sea){
  const moves=[1,-1,cols,-cols,cols+1,cols-1,1-cols,-1-cols]
  const distance=new Float64Array(count), parent=new Int32Array(count)
  return function path(start,end,a,b){
    distance.fill(Infinity)
    distance[start]=0
    const open=[[0,start]]
    // A* with a min-heap. Penalize paths that hug the shoreline.
    while(open.length){
      const [,i,cost=0]=open[0], tail=open.pop()
      if(open.length){
        let k=0
        while(k*2+1<open.length){
          let j=k*2+1
          if(j+1<open.length && open[j+1][0]<open[j][0])j++
          if(open[j][0]>=tail[0])break
          open[k]=open[j];k=j
        }
        open[k]=tail
      }
      if(cost>distance[i])continue
      if(i===end){
        const points=[]
        for(let k=i;;k=parent[k]){
          points.push(point(k))
          if(k===start)break
        }
        return points.reverse()
      }
      for(const move of moves){
        const j=i+move
        if(j<0||j>=count||Math.abs(i%cols-j%cols)>1)continue
        if(a===0 ? !sea[j] : area[j]!==a && area[j]!==b)continue
        const penalty=Math.max(0,18-depth[j])/5
        const next=cost+((Math.abs(move)===1||Math.abs(move)===cols)?1:Math.SQRT2)*(1+penalty)
        if(next>=distance[j])continue
        parent[j]=i
        distance[j]=next
        const score=next+Math.hypot(j%cols-end%cols,Math.floor(j/cols)-Math.floor(end/cols))
        let k=open.length
        while(k && open[(k-1)>>1][0]>score){open[k]=open[(k-1)>>1];k=(k-1)>>1}
        open[k]=[score,j,next]
      }
    }
    return null
  }
}

function landRoutes(cities,{cell},path){
  const routes=[]
  for(const left of cities)for(const right of cities){
    const a=left.id,b=right.id
    if(a>=b)continue
    if(!left.borders.includes(b))continue
    const points=path(cell(left),cell(right),a,b)
    if(!points || points.length<2)continue
    points[0]=[left.x,left.y]
    points[points.length-1]=[right.x,right.y]
    left.neighbors.push(b)
    right.neighbors.push(a)
    routes.push({a,b,kind:'land',points})
  }
  return routes
}

// Each island trades through its own ocean market.
function marketRoutes(atlas,{point,depth},cells,ports,path){
  const routes=[]
  const nodes=[[287,106],[1336,924]].map(([x,y],side)=>{
    let best=Infinity,index
    for(const i of cells){
      const [u,v]=point(i)
      if(depth[i]<58||v<72||v>980||u<60||u>1540)continue
      const d=Math.hypot(u-x,v-y)
      if(d<best){best=d;index=i}
    }
    const [u,v]=point(index)
    return {id:-side,x:u,y:v,name:side?'동해양 시장':'서해양 시장',index}
  })
  atlas.markets=nodes.map(({index,...m})=>m)
  for(const c of atlas.cities)if(c.port){
    const m=nodes[c.island-1]
    routes.push({a:c.id,b:m.id,kind:'sea',points:path(ports.get(c.id),m.index,0,0)})
  }
  routes.push({a:0,b:-1,kind:'ocean',points:path(nodes[0].index,nodes[1].index,0,0)})
  return routes
}
