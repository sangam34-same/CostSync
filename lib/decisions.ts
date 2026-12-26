/**
 * The owner's choices on a cost change. Pure functions.
 *  - pass:   charge the best price (lib/best-price.ts): profitable and not above the market price
 *  - split:  meet halfway between the old and the new price
 *  - absorb: keep the old price; the shop takes the cost change in its margin
 *  - market: charge the market price (middle price of similar products); when that would break the
 *            minimum margin, the lowest price that still keeps it (the closest safe price to the market)
 *  - reject: (handled elsewhere) nothing changes, not even the stored cost
 * Each option carries the margin it leaves, so the card can warn below the minimum.
 */
import { marginPct, priceFromCost } from "./pricing";
import { applyEnding, endingBelow, offerLabel } from "./psychology";

export const DECISIONS = ["pass", "market", "split", "absorb"] as const;
export type Decision = (typeof DECISIONS)[number];

export const DECISION_LABEL: Record<Decision, string> = {
  pass: "Pass on",
  market: "Market price",
  split: "Split",
  absorb: "Absorb",
};

export type PriceOption = {
  price: number;
  marginPct: number;
  belowMin: boolean;
  label: string | null;
  /** True when the price is below the lowest competitor; null when no competitor price is known. */
  belowMarket?: boolean | null;
  /** Why the guard moved this option from its plain value, e.g. "raised to keep 20% margin". */
  adjusted?: string | null;
  /** Why this is the best price, in one sentence (only on "pass"). */
  reason?: string | null;
  /** True when the AI picked this price from the safe prices; otherwise code did. */
  byAi?: boolean;
};
/** "market" is missing when there is no market price. `adjusted` is set when it was raised to keep the margin. */
export type PriceOptions = Record<"pass" | "split" | "absorb", PriceOption> & { market?: PriceOption };

export function isDecision(v: unknown): v is Decision {
  return typeof v === "string" && (DECISIONS as readonly string[]).includes(v);
}

export type PriceGuard = {
  /** Lowest price (with the shop's ending) that still earns the minimum margin. */
  floor: number;
  /** Highest price (with the shop's ending) strictly below the lowest competitor, or null. */
  cap: number | null;
  lowestMarket: number | null;
  /** False when even the floor is not below the lowest competitor. */
  canBeatMarket: boolean | null;
};

/**
 * The shop's two price rules, used for every proposed and every manual price:
 *  1. Profit first: never below the minimum margin on the current cost (hard rule).
 *  2. Cheaper than other retailers: below the lowest competitor whenever rule 1 allows it.
 * Competitor and shop prices are both shelf prices including VAT.
 */
export function priceGuard(input: {
  cost: number;
  vatPct: number;
  minMarginPct: number;
  ending: string;
  lowestMarket?: number | null;
}): PriceGuard {
  const floor = applyEnding(priceFromCost({ cost: input.cost, minMarginPct: input.minMarginPct, vatPct: input.vatPct }), input.ending);
  const lowest = input.lowestMarket != null && input.lowestMarket > 0 ? input.lowestMarket : null;
  const cap = lowest != null ? endingBelow(lowest, input.ending) : null;
  return { floor, cap, lowestMarket: lowest, canBeatMarket: lowest == null ? null : cap != null && cap >= floor };
}

/** Moves a price into the allowed range and says why, if it moved. */
export function guardPrice(price: number, g: PriceGuard, minMarginPct: number): { price: number; adjusted: string | null } {
  if (price < g.floor) {
    return { price: g.floor, adjusted: `raised to keep the ${minMarginPct}% minimum margin` };
  }
  if (g.canBeatMarket && g.cap != null && price > g.cap) {
    return { price: g.cap, adjusted: `lowered to stay under the lowest competitor (${g.lowestMarket!.toFixed(2)})` };
  }
  return { price, adjusted: null };
}

export function priceOptions(input: {
  oldPrice: number;
  proposedPrice: number;
  newCost: number;
  vatPct: number;
  minMarginPct: number;
  ending: string;
  lowestMarket?: number | null;
  typicalMarket?: number | null;
}): PriceOptions {
  const { oldPrice, proposedPrice, newCost, vatPct, minMarginPct, ending, lowestMarket } = input;
  const lo = Math.min(oldPrice, proposedPrice);
  const hi = Math.max(oldPrice, proposedPrice);
  // Halfway, with the shop's price ending, kept between the old and the new price.
  const split = Math.min(Math.max(applyEnding((oldPrice + proposedPrice) / 2, ending), lo), hi);
  const guard = priceGuard({ cost: newCost, vatPct, minMarginPct, ending, lowestMarket });

  const make = (plain: number): PriceOption => {
    const { price, adjusted } = guardPrice(plain, guard, minMarginPct);
    const m = marginPct(price, newCost, vatPct);
    return {
      price,
      marginPct: m,
      belowMin: m < minMarginPct - 0.005,
      label: offerLabel({ oldPrice, newPrice: price, lowestMarket }),
      belowMarket: guard.lowestMarket == null ? null : price < guard.lowestMarket,
      adjusted,
    };
  };
  const options: PriceOptions = { pass: make(proposedPrice), split: make(split), absorb: make(oldPrice) };
  // Highest price with the shop's ending that is not above the market price.
  const market = input.typicalMarket ? endingBelow(input.typicalMarket + 0.01, ending) : null;
  if (market != null) {
    const price = Math.max(market, guard.floor);
    options.market = {
      price,
      marginPct: marginPct(price, newCost, vatPct),
      belowMin: false,
      label: offerLabel({ oldPrice, newPrice: price, lowestMarket }),
      belowMarket: guard.lowestMarket == null ? null : price < guard.lowestMarket,
      adjusted: price > market ? `raised to keep the ${minMarginPct}% minimum margin` : null,
    };
  }
  return options;
}

/** A third price is offered only when it is at least this far (percent) from the other two. */
export const MIN_GAP_PCT = 5;

/**
 * The prices worth asking about, in button order: the updated price, one clear alternative, and
 * today's price. The alternative is the market price, or the halfway price when no market price is
 * known, and only when it is clearly different from both others: nearly equal prices are not a real choice.
 */
export function offeredChoices(options: PriceOptions): Decision[] {
  const { pass, absorb } = options;
  const far = (a: number, b: number) => (Math.abs(a - b) / Math.min(a, b)) * 100 >= MIN_GAP_PCT;
  const other = options.market ? "market" : "split";
  const price = options[other]!.price;
  const middle = far(price, pass.price) && far(price, absorb.price) ? other : null;
  const choices: Decision[] = ["pass"];
  if (middle) choices.push(middle);
  if (Math.abs(pass.price - absorb.price) >= 0.005) choices.push("absorb");
  return choices;
}
