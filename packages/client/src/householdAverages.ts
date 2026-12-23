import type { World } from '@econ/sim';

interface Daily {
  days: number;
  cash: number;
  spend: number;
  sources: Record<string, number> | null;
}
export type HouseholdAverages = Record<string, Daily>;

// Sample simulation days, including days skipped between UI messages.
export function householdWindow() {
  const days: HouseholdAverages[] = [];
  let previous: World | undefined;
  let tick = -1;
  let result: HouseholdAverages = {};
  return (world: World) => {
    if (world !== previous || world.tick < tick) days.length = 0;
    else if (world.tick === tick) return result;
    previous = world;
    tick = world.tick;
    const today: HouseholdAverages = {};
    for (const region of world.regions) {
      for (const h of Object.values(region.households)) {
        if (h.population < 0.5) continue;
        today[region.id + ':' + h.skill] = {
          days: 1,
          cash: h.lastIncome / h.population,
          spend: h.lastSpend / h.population,
          sources: {},
        };
      }
    }
    for (const p of world.pops) {
      const row = today[p.regionId + ':' + p.prof];
      if (!row?.sources) continue;
      if (!p.incomeBreakdown) {
        row.sources = null;
        continue;
      }
      const size = world.regions.find((r) => r.id === p.regionId)!.households[p.prof].population;
      for (const [key, amount] of Object.entries(p.incomeBreakdown)) {
        row.sources[key] = (row.sources[key] ?? 0) + amount / size;
      }
    }
    if (tick === 0) return (result = today);
    days.push(today);
    if (days.length > 7) days.shift();
    result = {};
    for (const key of Object.keys(today)) {
      const avg: Daily = { days: 0, cash: 0, spend: 0, sources: {} };
      for (const day of days) {
        const row = day[key];
        if (!row) continue;
        avg.days++;
        avg.cash += row.cash;
        avg.spend += row.spend;
        if (!row.sources) avg.sources = null;
        if (avg.sources && row.sources) {
          for (const [id, value] of Object.entries(row.sources)) avg.sources[id] = (avg.sources[id] ?? 0) + value;
        }
      }
      avg.cash /= avg.days;
      avg.spend /= avg.days;
      if (avg.sources) for (const id of Object.keys(avg.sources)) avg.sources[id] /= avg.days;
      result[key] = avg;
    }
    return result;
  };
}
