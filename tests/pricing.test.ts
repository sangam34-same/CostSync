import { describe, expect, it } from "vitest";
import { marginPct, newCostFrom, pctChange, priceFromCost } from "@/lib/pricing";
import { applyEnding, offerLabel } from "@/lib/psychology";

describe("priceFromCost", () => {
  it("adds margin on net price, then VAT", () => {
    // 80 / (1 - 0.2) = 100 net, * 1.05 = 105
    expect(priceFromCost({ cost: 80, minMarginPct: 20, vatPct: 5 })).toBe(105);
  });
  it("can price without VAT", () => {
    expect(priceFromCost({ cost: 80, minMarginPct: 20, vatPct: 5, pricesIncludeVat: false })).toBe(100);
  });
  it("rejects a zero cost", () => {
    expect(() => priceFromCost({ cost: 0, minMarginPct: 20, vatPct: 5 })).toThrow();
  });
  it("keeps the margin rule after psychology rounding", () => {
    const base = priceFromCost({ cost: 62, minMarginPct: 25, vatPct: 5 });
    const shelf = applyEnding(base, ".99");
    expect(marginPct(shelf, 62, 5)).toBeGreaterThanOrEqual(25);
  });
});

describe("newCostFrom", () => {
  it("uses an absolute new cost", () => {
    expect(newCostFrom(60, { newCost: 68 }, { vatPct: 5 })).toBe(68);
  });
  it("removes VAT from a VAT-inclusive cost", () => {
    expect(newCostFrom(60, { newCost: 105 }, { vatIncluded: true, vatPct: 5 })).toBe(100);
  });
  it("applies a percent change", () => {
    expect(newCostFrom(38, { pctChange: 8 }, { vatPct: 5 })).toBe(41.04);
  });
  it("returns null when nothing usable is given", () => {
    expect(newCostFrom(38, {}, { vatPct: 5 })).toBeNull();
    expect(newCostFrom(38, { pctChange: -100 }, { vatPct: 5 })).toBeNull();
  });
});

describe("pctChange", () => {
  it("rounds to one decimal", () => {
    expect(pctChange(60, 68)).toBe(13.3);
    expect(pctChange(0, 5)).toBe(0);
  });
});

describe("applyEnding", () => {
  it("rounds up to .99", () => {
    expect(applyEnding(105, ".99")).toBe(105.99);
    expect(applyEnding(105.995, ".99")).toBe(106.99);
    expect(applyEnding(99.99, ".99")).toBe(99.99);
  });
  it("rounds up to .95 and whole", () => {
    expect(applyEnding(12.96, ".95")).toBe(13.95);
    expect(applyEnding(12.01, "whole")).toBe(13);
  });
  it("rounds up to a number ending in 9", () => {
    expect(applyEnding(143.2, "9")).toBe(149);
    expect(applyEnding(149, "9")).toBe(149);
  });
  it("never goes below the input", () => {
    for (const p of [1.01, 9.5, 64.99, 100, 899.991]) {
      for (const e of [".99", ".95", ".90", "9", "whole"]) expect(applyEnding(p, e)).toBeGreaterThanOrEqual(p);
    }
  });
});

describe("offerLabel", () => {
  it("labels a drop of 5% or more", () => {
    expect(offerLabel({ oldPrice: 100, newPrice: 94.99 })).toBe("Price drop");
  });
  it("labels best price against the market", () => {
    expect(offerLabel({ oldPrice: 100, newPrice: 104.99, lowestMarket: 109 })).toBe("Best price");
  });
  it("returns null otherwise", () => {
    expect(offerLabel({ oldPrice: 100, newPrice: 104.99, lowestMarket: 99 })).toBeNull();
  });
});

import { passOnPrice } from "@/lib/pricing";

describe("passOnPrice (a cost change never lowers today's margin)", () => {
  const base = { minMarginPct: 20, vatPct: 5 };
  it("cost up: price rises in proportion, keeping the current margin", () => {
    // monitor: 263.56 -> 279 cost; old price 368.99 earns ~32%
    const p = passOnPrice({ ...base, oldPrice: 368.99, oldCost: 263.56, newCost: 279 });
    expect(p).toBeCloseTo(390.61, 1);
    expect(marginPct(p, 279, 5)).toBeCloseTo(marginPct(368.99, 263.56, 5), 1);
  });
  it("never goes below the minimum-margin price", () => {
    // old price already thin (19% margin): floor wins
    const p = passOnPrice({ ...base, oldPrice: 609.99, oldCost: 470, newCost: 480 });
    expect(p).toBeGreaterThanOrEqual(priceFromCost({ cost: 480, minMarginPct: 20, vatPct: 5 }));
  });
  it("cost down: price drops by the saving, profit per unit unchanged", () => {
    const p = passOnPrice({ ...base, oldPrice: 83.99, oldCost: 59.99, newCost: 54.5 });
    expect(p).toBeLessThan(83.99);
    const profit = (price: number, cost: number) => price / 1.05 - cost;
    expect(profit(p, 54.5)).toBeCloseTo(profit(83.99, 59.99), 2);
  });
});
