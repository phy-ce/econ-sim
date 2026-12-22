export type WindowId = 'region' | 'state' | 'map' | 'market' | 'research' | 'trends' | 'construction' | 'news';

export const windowSide = (id: WindowId) =>
  id === 'state' || id === 'construction' || id === 'research' ? 'right' : 'left';

export type Placements = Partial<Record<WindowId, number>>;

// Keep the opening position independent of the focus (z) order.
export function assignPlacements(previous: Placements, opened: WindowId[]): Placements {
  const next: Placements = {};
  const used = { left: new Set<number>(), right: new Set<number>() };
  for (const id of opened) {
    const slot = previous[id];
    if (id === 'map' || slot === undefined) continue;
    next[id] = slot;
    used[windowSide(id)].add(slot);
  }
  for (const id of opened) {
    if (id === 'map' || next[id] !== undefined) continue;
    const side = used[windowSide(id)];
    let slot = 0;
    while (side.has(slot)) slot++;
    next[id] = slot;
    side.add(slot);
  }
  return next;
}

export function initialWindow(
  id: WindowId,
  slot: number,
  bounds: { width: number; height: number },
  metrics: { windowWidth: number; windowHeight: number },
) {
  const width = Math.max(1, Math.min(metrics.windowWidth, bounds.width - 16));
  const inset = Math.max(0, Math.min(24, (bounds.width - width) / 2));
  const x = windowSide(id) === 'right' ? bounds.width - width - inset : inset;
  const half = Math.floor((bounds.height - 8) / 2);
  // On short workspaces stack the titles instead of squeezing a panel below 260px.
  const stacked = half < 260;
  const offset = (stacked ? slot : Math.max(0, slot - 1)) * 30;
  const y = !stacked && slot === 1 ? half + 8 : offset;
  const height = Math.max(1, Math.min(metrics.windowHeight, (stacked ? bounds.height : half) - offset));
  return { x, y, width, height };
}
