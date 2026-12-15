/**
 * Price endings and offer labels. Pure functions.
 * Rounding always goes UP to the next allowed ending, so the margin rule
 * from pricing.ts is never broken by the psychology step.
 */
import { round2 } from "./pricing";

export type PriceEnding = ".99" | ".95" | ".90" | "9" | "whole";

export function applyEnding(price: number, ending: string): number {
  if (!Number.isFinite(price) || price <= 0) return price;
  // round UP to the cent (tolerating float noise) so we never land below the computed price
  const p = Math.ceil(round2(price * 100 * 1e6) / 1e6) / 100;
  switch (ending as PriceEnding) {
    case ".99":
    case ".95":
    case ".90": {
      const cents = Number(ending.slice(1)) / 100;
      let candidate = Math.floor(p) + cents;
      if (round2(candidate) < p) candidate += 1;
      return round2(candidate);
    }
    case "9": {
      // next whole number ending in 9 (e.g. 143.2 -> 149)
      let whole = Math.ceil(p);
      while (whole % 10 !== 9) whole++;
      return whole;
    }
    case "whole":
      return Math.ceil(p);
    default:
      return p;
  }
}

export type OfferInput = {
  oldPrice: number;
  newPrice: number;
  /** Lowest competitor price, when known. */
  lowestMarket?: number | null;
};

/**
 * Offer label rules:
 *  - "Price drop"  when the new price is at least 5% below the old price
 *  - "Best price"  when the new price is at or below the lowest competitor
 *  - otherwise no label
 */
export function offerLabel({ oldPrice, newPrice, lowestMarket }: OfferInput): string | null {
  if (oldPrice > 0 && newPrice <= oldPrice * 0.95) return "Price drop";
  if (lowestMarket != null && lowestMarket > 0 && newPrice <= lowestMarket) return "Best price";
  return null;
}
