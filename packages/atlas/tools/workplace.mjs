import {BUILDING_BY_ID, CLASS_DEFS, GOODS, GOOD_IDS, POP_CLASSES, crewOf, basicShare, getMethod, harvestFactor} from '../../sim/src/index.ts'
import {officeLoadFor} from '../../client/src/officeLoad.ts'

// Same display estimate as buildingRow.ts. Only the expense and outputs are logged.
export function production(world, b) {
  const method = getMethod(b.typeId,b.methodId)
  const run = b.level*b.utilization
  const fill = b.active && !b.idle ? b.last.inputFill : 0
  const scale = run*crewOf(b)*harvestFactor(world,b.regionId,BUILDING_BY_ID[b.typeId].land)
    *(method.construction ? officeLoadFor(world,b) : 1)
  const market = world.regions.find(r=>r.id===b.regionId).market
  function flow(g,amount,capacity) {
    return {id:g,name:GOODS[g].name,amount,capacity,price:market[g].price}
  }
  const inputs = GOOD_IDS.filter(g=>method.inputs[g]).map(g=>{
    const required = method.inputs[g]*scale
    return flow(g,required*fill,required)
  })
  const outputs = GOOD_IDS.filter(g=>method.outputs[g]).map(g=>
    flow(g,b.active && !b.idle ? b.last.output[g] ?? 0 : 0,method.outputs[g]*run))
  const points = method.construction ? {amount:b.last.points,capacity:method.construction*run} : null
  return {inputs,outputs,points,fill}
}

export function workplace(world, id) {
  const groups = new Map()
  for (const p of world.pops) {
    if (p.work!==id || !(p.size>0)) continue
    const group = groups.get(p.prof) ?? {id:p.prof,name:CLASS_DEFS[p.prof].name,size:0,sol:0,basic:0,food:0,income:0,spend:0,fulfillment:0}
    group.size += p.size
    group.sol += p.sol*p.size
    group.basic += basicShare(p)*p.size
    group.food += p.food*p.size
    if(p.fulfillment==null)group.fulfillment=null
    else if(group.fulfillment!==null)group.fulfillment+=p.fulfillment*p.size
    group.income += p.lastIncome
    group.spend += p.lastSpend
    groups.set(p.prof,group)
  }
  return POP_CLASSES.filter(key=>groups.has(key)).map(key=>{
    const group=groups.get(key)
    if(group.fulfillment!==null)group.fulfillment/=group.size
    for(const field of ['sol','basic','food','income','spend']) group[field] /= group.size
    return group
  })
}
