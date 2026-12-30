/**
 * The owner's choices on a cost change. Pure functions.
 *  - pass:   charge the best price (lib/best-price.ts): profitable and not above the market price
 *  - split:  meet halfway between the old and the best price
 *  - absorb: keep the previous price; the shop takes the cost change in its margin
 *            split and absorb may fall under the minimum margin (the card warns), but never under
 *            the supplier's price: then they move up to the lowest price that keeps the margin
 *  - market: charge the market price (middle price of similar products); when that would break the
 *            minimum margin, the lowest price that still keeps it (the closest safe price to the market)
 *  - reject: (handled elsewhere) nothing changes, not even the stored cost
 * Each option carries the margin it leaves, so the card can warn below the minimum.
 */
import { marginPct, priceFromCost, round2 } from "./pricing";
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
 * The shop's two price rules, used for every price CostSync suggests:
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
  const guard = priceGuard({ cost: newCost, vatPct, minMarginPct, ending, lowestMarket });

  // Shelf prices include VAT, so the supplier's price is compared with VAT added.
  const costOnShelf = newCost * (1 + vatPct / 100);
  const make = (plain: number, ownersChoice = false): PriceOption => {
    const { price, adjusted } = ownersChoice && plain >= costOnShelf ? { price: plain, adjusted: null } : guardPrice(plain, guard, minMarginPct);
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
  const pass = make(proposedPrice);
  const absorb = make(oldPrice, true);
  const options: PriceOptions = { pass, split: make(halfway(absorb.price, pass.price, ending), true), absorb };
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

/** Halfway with the shop's price ending; to the cent when that ending would land on one of the two prices. */
function halfway(a: number, b: number, ending: string): number {
  const nice = applyEnding((a + b) / 2, ending);
  return nice > Math.min(a, b) + 0.005 && nice < Math.max(a, b) - 0.005 ? nice : round2((a + b) / 2);
}

/** The market price gets a button only when it is at least this far (percent) from every other button. */
export const MIN_GAP_PCT = 5;

/**
 * The prices to ask about, in button order: the best price, halfway, the previous price, and the
 * market price when it is clearly different from the others. Two buttons never show the same price.
 */
export function offeredChoices(options: PriceOptions): Decision[] {
  const { pass, split, absorb } = options;
  const far = (a: number, b: number) => (Math.abs(a - b) / Math.min(a, b)) * 100 >= MIN_GAP_PCT;
  const same = (a: number, b: number) => Math.abs(a - b) < 0.005;
  const choices: Decision[] = ["pass"];
  if (!same(split.price, pass.price) && !same(split.price, absorb.price)) choices.push("split");
  if (!same(pass.price, absorb.price)) choices.push("absorb");
  const market = options.market?.price;
  if (market != null && choices.every((d) => far(market, options[d]!.price))) choices.push("market");
  return choices;
}
