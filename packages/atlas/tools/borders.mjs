// An edge shared by two land pixels counts. Diagonal contact and sea do not.
export function landBorders(land,width) {
  const edges = new Set()
  for(let i=0;i<land.length;i++){
    const id=land[i]
    if(!id)continue
    const left=i%width ? land[i-1] : 0
    const above=i>=width ? land[i-width] : 0
    if(left && left!==id)edges.add(Math.min(id,left)*256+Math.max(id,left))
    if(above && above!==id)edges.add(Math.min(id,above)*256+Math.max(id,above))
  }
  return [...edges].sort((a,b)=>a-b).map(pair=>[pair>>8,pair&255])
}

export function cityBorders(id,edges) {
  return edges.filter(([a,b])=>a===id || b===id).map(([a,b])=>a===id ? b : a)
}
