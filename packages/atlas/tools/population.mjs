import {CLASS_DEFS, GOODS, SKILLS, marketWageTargets, regionUnemployment, subsistenceWage} from '../../sim/src/index.ts'
import {wageDirection} from '../../client/src/wageDirection.ts'

// One reader per active world. Sample targets weekly like RegionWages.
export function populationReader() {
  let sample
  return (world, id) => {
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
    const households = Object.values(region.households).filter(h => h.population >= 0.5).map(h => ({
      id:h.skill, name:CLASS_DEFS[h.skill].name, size:h.population, sol:h.sol, food:h.food,
      fulfillment:h.fulfillment, income:h.incomeEma/h.population, cash:h.lastIncome,
      spend:h.lastSpend, savings:h.savings, sources:sources.get(h.skill) ?? null,
      consumed:h.consumed ? Object.entries(h.consumed).filter(([,qty])=>qty>0)
        .map(([id,qty])=>({id,name:GOODS[id]?.name??id,qty})).sort((a,b)=>b.qty-a.qty) : null
    }))
    return {id, households, tenant:sample.tenant, wages}
  }
}
