import {CLASS_DEFS, GOODS, SKILLS, marketWageTargets, regionUnemployment, schooling, slots, subsistenceWage} from '../../sim/src/index.ts'
import {wageDirection} from '../../client/src/wageDirection.ts'
import {usesOwnerUnits} from '../../client/src/ownershipPortfolio.ts'

// The denominator includes all investors, even those living in other regions.
function portfolios(world,regionId){
  const funds=new Map()
  for(const pop of world.pops){
    if(!pop.fund)continue
    for(const [i,id] of pop.fund.id.entries()){
      const units=pop.fund.u[i]
      if(!(units>0))continue
      const fund=funds.get(id)??{total:0,local:new Map()}
      funds.set(id,fund)
      fund.total+=units
      if(pop.regionId===regionId)fund.local.set(pop.prof,(fund.local.get(pop.prof)??0)+units)
    }
  }
  const result=new Map()
  for(const b of world.buildings){
    const fund=funds.get(b.id)
    if(!fund?.local.size || !usesOwnerUnits(b))continue
    const region=world.regions.find(r=>r.id===b.regionId)
    for(const [prof,units] of fund.local){
      const list=result.get(prof)??[]
      list.push({id:b.id,region:b.regionId,name:region.name,type:b.typeId,units,share:units/fund.total,nav:b.nav??null})
      result.set(prof,list)
    }
  }
  return result
}

// One reader per active world. Sample targets weekly like RegionWages.
export function populationReader() {
  let sample
  return (world, id, averages) => {
    const region = world.regions.find(r => r.id === id)
    if (!region) return null
    const week = Math.floor(world.tick / 7)
    if (sample?.id !== id || sample.week !== week) {
      sample = {id, week, tenant:subsistenceWage(world, region), targets:marketWageTargets(world, id)}
    }
    const wages = region.wages ? SKILLS.map(skill => {
      const wage = region.wages[skill]
      const target = sample.targets?.[skill]?.target
      return {id:skill,name:CLASS_DEFS[skill].name, wage, average:region.wageAvg?.[skill],
        state:region.stateWages?.[skill], idle:regionUnemployment(world, id, skill),
        target, direction:target == null ? null : wageDirection(wage, target)}
    }) : []
    // A partial ledger must not turn missing values from older saves into zeros.
    const sources = new Map()
    for (const p of world.pops) {
      if (p.regionId !== id || sources.get(p.prof) === null) continue
      if (!p.incomeBreakdown) {
        sources.set(p.prof, null)
        continue
      }
      const totals = sources.get(p.prof) ?? {}
      for (const [key, value] of Object.entries(p.incomeBreakdown)) totals[key] = (totals[key] ?? 0) + value
      sources.set(p.prof, totals)
    }
    const assets=portfolios(world,id)
    const households = Object.values(region.households).filter(h => h.population >= 0.5).map(h => ({
      portfolio:assets.get(h.skill)??[], daily:averages?.[id+':'+h.skill],
      id:h.skill, name:CLASS_DEFS[h.skill].name, size:h.population, sol:h.sol, food:h.food,
      fulfillment:h.fulfillment, income:h.incomeEma/h.population, cash:h.lastIncome,
      spend:h.lastSpend, savings:h.savings, sources:sources.get(h.skill) ?? null,
      consumed:h.consumed ? Object.entries(h.consumed).filter(([,qty])=>qty>0)
        .map(([id,qty])=>({id,name:GOODS[id]?.name??id,qty})).sort((a,b)=>b.qty-a.qty) : null
    }))
    const school = schooling(world).get(id)
    const jobs = skill => world.buildings.reduce((n,b)=>n+(b.regionId===id ? slots(b,skill) : 0),0)
    const course = (key,name,done,day,skill) => ({id:skill,name,done,share:school.workforce ? done/school.workforce : 0,year:day*360,jobs:jobs(skill)})
    const education = {seats:school.seats,courses:[
      course('basic','기초 과정',school.basic,school.basicDay,'skilled'),
      course('higher','고등 과정',school.higher,school.higherDay,'expert')]}
    return {id, households, tenant:sample.tenant, wages, education}
  }
}
