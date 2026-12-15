/**
 * The owner's choices on a cost change. Pure functions.
 *  - pass:   charge the full new price (cost change passed on to the customer)
 *  - split:  meet halfway between the old and the new price
 *  - absorb: keep the old price; the shop takes the cost change in its margin
 *  - reject: (handled elsewhere) nothing changes, not even the stored cost
 * Each option carries the margin it leaves, so the card can warn below the minimum.
 */
import { marginPct } from "./pricing";
import { applyEnding, offerLabel } from "./psychology";

export const DECISIONS = ["pass", "split", "absorb"] as const;
export type Decision = (typeof DECISIONS)[number];

export const DECISION_LABEL: Record<Decision, string> = {
  pass: "Pass on",
  split: "Split",
  absorb: "Absorb",
};

export type PriceOption = { price: number; marginPct: number; belowMin: boolean; label: string | null };
export type PriceOptions = Record<Decision, PriceOption>;

export function isDecision(v: unknown): v is Decision {
  return typeof v === "string" && (DECISIONS as readonly string[]).includes(v);
}

export function priceOptions(input: {
  oldPrice: number;
  proposedPrice: number;
  newCost: number;
  vatPct: number;
  minMarginPct: number;
  ending: string;
  lowestMarket?: number | null;
}): PriceOptions {
  const { oldPrice, proposedPrice, newCost, vatPct, minMarginPct, ending, lowestMarket } = input;
  const lo = Math.min(oldPrice, proposedPrice);
  const hi = Math.max(oldPrice, proposedPrice);
  // Halfway, with the shop's price ending, kept between the old and the new price.
  const split = Math.min(Math.max(applyEnding((oldPrice + proposedPrice) / 2, ending), lo), hi);

  const make = (price: number): PriceOption => {
    const m = marginPct(price, newCost, vatPct);
    return {
      price,
      marginPct: m,
      belowMin: m < minMarginPct - 0.005,
      label: offerLabel({ oldPrice, newPrice: price, lowestMarket }),
    };
  };
  return { pass: make(proposedPrice), split: make(split), absorb: make(oldPrice) };
}
