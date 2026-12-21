/**
 * Cost-to-price math. Pure functions, no I/O, so they are easy to test.
 *
 * The shop's pricing rule:
 *   net price   = cost / (1 - minMarginPct/100)      (margin measured on the net selling price)
 *   shelf price = net price * (1 + vatPct/100)       (shelf prices include VAT)
 * Then lib/psychology.ts rounds up to the price ending. To change how prices are set, change
 * `priceFromCost` and the expected numbers in tests/pricing.test.ts together.
 */

export type PriceInput = {
  /** New supplier cost per unit, excluding VAT. */
  cost: number;
  /** Minimum gross margin on the net selling price, in percent (0–95). */
  minMarginPct: number;
  /** VAT rate in percent, e.g. 5 for a 5% VAT, 0 when no tax is assumed. */
  vatPct: number;
  /** True when the shelf price includes VAT. */
  pricesIncludeVat?: boolean;
};

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function priceFromCost({ cost, minMarginPct, vatPct, pricesIncludeVat = true }: PriceInput): number {
  if (!Number.isFinite(cost) || cost <= 0) throw new Error("cost must be a positive number");
  const margin = Math.min(Math.max(minMarginPct, 0), 95) / 100;
  const net = cost / (1 - margin);
  const shelf = pricesIncludeVat ? net * (1 + vatPct / 100) : net;
  return round2(shelf);
}

/**
 * "Pass on" price for a cost change. Profit per unit never falls:
 *  - cost up: the price moves in proportion, keeping today's margin percent;
 *  - cost down: the price drops by exactly the saving (VAT included), keeping today's profit
 *    per unit and giving the customer the whole saving.
 * Never below the minimum-margin price.
 */
export function passOnPrice(input: { oldPrice: number; oldCost: number; newCost: number; minMarginPct: number; vatPct: number }): number {
  const floor = priceFromCost({ cost: input.newCost, minMarginPct: input.minMarginPct, vatPct: input.vatPct });
  if (!(input.oldCost > 0) || !(input.oldPrice > 0)) return floor;
  const target =
    input.newCost >= input.oldCost
      ? input.oldPrice * (input.newCost / input.oldCost)
      : input.oldPrice - (input.oldCost - input.newCost) * (1 + input.vatPct / 100);
  return round2(Math.max(floor, target));
}

/** Margin actually earned at a given shelf price, in percent of the net price. */
export function marginPct(price: number, cost: number, vatPct: number, pricesIncludeVat = true): number {
  const net = pricesIncludeVat ? price / (1 + vatPct / 100) : price;
  if (net <= 0) return 0;
  return round2(((net - cost) / net) * 100);
}

/**
 * Turns a supplier line into a new unit cost.
 * Suppliers send either an absolute new cost or a percent change.
 * When the supplier quotes a VAT-inclusive cost, VAT is removed first.
 */
export function newCostFrom(
  oldCost: number,
  line: { newCost?: number | null; pctChange?: number | null },
  opts: { vatIncluded?: boolean | null; vatPct: number },
): number | null {
  let cost: number | null = null;
  if (line.newCost != null && Number.isFinite(line.newCost) && line.newCost > 0) {
    cost = line.newCost;
    if (opts.vatIncluded) cost = cost / (1 + opts.vatPct / 100);
  } else if (line.pctChange != null && Number.isFinite(line.pctChange)) {
    if (line.pctChange <= -100) return null;
    cost = oldCost * (1 + line.pctChange / 100);
  }
  return cost === null ? null : round2(cost);
}

/** Percent change from a to b, rounded to one decimal. */
export function pctChange(from: number, to: number): number {
  if (from === 0) return 0;
  return Math.round(((to - from) / from) * 1000) / 10;
}
