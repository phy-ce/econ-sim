import { DEFAULT_ALLOCATION, POP_CLASSES } from './types';
import type { AllocationLaw, PopClass } from './types';

export function validAllocation(law: AllocationLaw): boolean {
  return !!law && Number.isInteger(law.spread) && law.spread >= 0 && law.spread <= 50 &&
    Number.isInteger(law.share) && (
      (law.mode === 'auction' && law.share === 0) ||
      (law.mode === 'quota' && law.share > 0 && law.share < 100) ||
      (law.mode === 'priority' && law.share === 100)
    );
}

// Approval points at full priority. A half reserve is politically neutral.
export const ALLOCATION_SUPPORT: Record<PopClass, number> = {
  peasant: 5, unskilled: 5, farmer: 3, skilled: 2, expert: 1, gentry: -2, aristocrat: -3, capitalist: -5,
};

export function allocationApproval(members: Partial<Record<PopClass, number>>, law = DEFAULT_ALLOCATION) {
  let total = 0, support = 0;
  for (const id of POP_CLASSES) {
    const count = members[id] ?? 0;
    total += count;
    support += count * ALLOCATION_SUPPORT[id];
  }
  return total ? support / total * (law.share - 50) / 50 : 0;
}

export interface Bid {
  qty: number;
  /** Maximum unit price covered by the buyer's uncommitted budget. */
  limit: number;
  household: boolean;
  filled: number;
}

/** One region, one good. All winners pay the lowest accepted bid. */
export function clearAuction(bids: Bid[], offered: number, reference: number, law: AllocationLaw, floor: number, ceiling: number) {
  let needed = 0, total = 0;
  const upper = Math.min(ceiling, reference * (1 + law.spread / 100));
  const lower = Math.max(floor, reference * (1 - law.spread / 100));
  for (const b of bids) {
    total += b.qty;
    if (b.household) needed += b.qty;
  }
  const reserved = Math.min(needed, offered * law.share / 100);
  // If all demand can clear, buyers discount their bids by the unsold fraction.
  const ask = offered >= total ? reference - (reference - lower) * (1 - total / offered) : upper;
  let price = upper, remaining = Math.min(offered, total) - reserved;
  for (const b of bids) {
    b.limit = Math.min(b.limit, ask);
    b.filled = b.household && needed ? b.qty * (reserved / needed) : 0;
    if (b.filled > 0) price = Math.min(price, b.limit);
  }
  bids.sort((a, b) => b.limit - a.limit);
  for (let i = 0; i < bids.length && remaining > 1e-10;) {
    let j = i, quantity = 0;
    while (j < bids.length && bids[j].limit === bids[i].limit) {
      quantity += bids[j].qty - bids[j].filled;
      j++;
    }
    if (quantity > 0) {
      const fraction = Math.min(1, remaining / quantity);
      for (let k = i; k < j; k++) bids[k].filled += (bids[k].qty - bids[k].filled) * fraction;
      remaining -= Math.min(remaining, quantity);
      price = Math.min(price, bids[i].limit);
    }
    i = j;
  }
  let household = 0;
  for (const b of bids) if (b.household) household += b.filled;
  return { reference, price, reserved, household };
}
