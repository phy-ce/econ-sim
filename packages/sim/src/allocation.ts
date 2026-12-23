import { DEFAULT_ALLOCATION, DEFAULT_PRICE_BAND, POP_CLASSES } from './types';
import type { AllocationLaw, Kingdom, PopClass } from './types';

export const PRICE_BAND_MAX = 50;
export const validAllocation = (law: AllocationLaw): boolean => !!law && Number.isInteger(law.share) && law.share >= 0 && law.share <= 100;
export const validBand = (band: number): boolean => Number.isInteger(band) && band >= 0 && band <= PRICE_BAND_MAX;

/** Older saves kept the price band inside the distribution law. */
export function splitOldLaw(k: Kingdom) {
  const split = (law: AllocationLaw & { mode?: string; spread?: number }) => {
    const { spread } = law;
    delete law.mode; delete law.spread;
    return spread;
  };
  if (k.allocationLaw) k.priceBand ??= split(k.allocationLaw) ?? DEFAULT_PRICE_BAND;
  if (k.lawChange?.allocation) split(k.lawChange.allocation.to);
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
  /** Unit price this buyer offers, and pays for whatever it wins. */
  price: number;
  household: boolean;
  /** Extra purchases beyond need: served only after every ordinary order. */
  extra?: boolean;
  filled: number;
}

/**
 * Next bid relative to yesterday's market price: raise by the share you missed,
 * or, having bought everything, lower by the share sellers were left with.
 */
export function bidFactor(missed: number, unsold: number, band: number): number {
  return 1 + (band / 100) * (missed > 0 ? missed : -unsold);
}

/** Highest price first. Equal prices share in proportion to what they still want. */
function award(bids: Bid[], amount: number): number {
  let left = amount;
  for (let i = 0; i < bids.length && left > 1e-10;) {
    let j = i, want = 0;
    while (j < bids.length && bids[j].price === bids[i].price) { want += bids[j].qty - bids[j].filled; j++; }
    if (want > 0) {
      const fraction = Math.min(1, left / want);
      for (let k = i; k < j; k++) bids[k].filled = fraction === 1 ? bids[k].qty : bids[k].filled + (bids[k].qty - bids[k].filled) * fraction;
      left = Math.max(0, left - want);
    }
    i = j;
  }
  return amount - left;
}

/**
 * One region, one good. Round 1: households only, up to the legal share of the offers.
 * Round 2: everyone, including households still short, for all that remains.
 * Winners pay their own bid. The market price is the average paid.
 */
export function clearAuction(bids: Bid[], offered: number, share: number) {
  bids.sort((a, b) => b.price - a.price);
  const homes: Bid[] = [], needs: Bid[] = [], extras: Bid[] = [];
  for (const b of bids) { if (b.extra) extras.push(b); else { needs.push(b); if (b.household) homes.push(b); } }
  const reserved = award(homes, (offered * share) / 100);
  const second = award(needs, offered - reserved);
  if (offered - reserved - second > 1e-10) award(extras, offered - reserved - second);
  let sold = 0, paid = 0, household = 0, want = 0, asked = 0;
  for (const b of bids) {
    sold += b.filled; paid += b.filled * b.price;
    want += b.qty; asked += b.qty * b.price;
    if (b.household) household += b.filled;
  }
  // Without a sale the average bid still tells sellers what the good is worth.
  return { price: sold > 0 ? paid / sold : want > 0 ? asked / want : 0, sold, paid, reserved, household };
}
