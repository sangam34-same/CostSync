import { describe, expect, it } from "vitest";
import { computeTotals, mergeLines, parseCoupons, volumeDiscountPct } from "@/lib/checkout";
import { convertCost, normaliseCurrency, numbersIn, verifyQuote } from "@/lib/verify";
import { SEED_PRODUCTS } from "@/lib/seed-data";
import { priceFromCost, marginPct } from "@/lib/pricing";

const opts = { freeDeliveryOver: 75, deliveryFee: 10 };

describe("checkout totals", () => {
  it("applies the volume tiers per line", () => {
    expect(volumeDiscountPct(9)).toBe(0);
    expect(volumeDiscountPct(10)).toBe(5);
    expect(volumeDiscountPct(50)).toBe(10);
  });
  it("charges delivery under 75 and not above", () => {
    expect(computeTotals([{ sku: "A", name: "A", qty: 1, unitPrice: 27.99 }], opts)).toMatchObject({ sub: 27.99, ship: 10, total: 37.99 });
    expect(computeTotals([{ sku: "A", name: "A", qty: 3, unitPrice: 27.99 }], opts)).toMatchObject({ sub: 83.97, ship: 0, total: 83.97 });
  });
  it("adds up: sub - discount - coupon + ship = total", () => {
    const t = computeTotals(
      [
        { sku: "A", name: "A", qty: 12, unitPrice: 20.99 },
        { sku: "B", name: "B", qty: 1, unitPrice: 609.99 },
      ],
      { ...opts, couponPct: 10 },
    );
    expect(t.discount).toBeCloseTo(12.59, 2); // 5% of 251.88
    expect(Math.abs(t.sub - t.discount - t.coupon + t.ship - t.total)).toBeLessThan(0.011);
  });
  it("parses coupons and merges repeated lines", () => {
    expect(parseCoupons("eid10:10, BAD:0, x").get("EID10")).toBe(10);
    expect(parseCoupons("eid10:10, BAD:0, x").size).toBe(1);
    expect(mergeLines([{ sku: "A", qty: 2 }, { sku: "A", qty: 3 }, { sku: "B", qty: 1 }])).toEqual([{ sku: "A", qty: 5 }, { sku: "B", qty: 1 }]);
  });
});

describe("quoted line check", () => {
  const src = "Please note:\n- ELX-1001 Nova X Smartphone: EUR 2,050.00 per unit (was EUR 1,900)\n- Wireless Earbuds: +8%";
  it("finds numbers with thousands separators", () => {
    expect(numbersIn("AED 2,050.00 (was 1 900)")).toEqual([2050, 1900]);
  });
  it("accepts a real quote with the number in it", () => {
    expect(verifyQuote({ quote: "ELX-1001 Nova X Smartphone: EUR 2,050.00 per unit (was EUR 1,900)", new_cost: 2050 }, src).ok).toBe(true);
    expect(verifyQuote({ quote: "Wireless Earbuds: +8%", pct_change: 8 }, src).ok).toBe(true);
  });
  it("drops a number that is not in the quote", () => {
    expect(verifyQuote({ quote: "Wireless Earbuds: +8%", pct_change: 18 }, src)).toMatchObject({ ok: false });
  });
  it("drops a quote that is not in the message", () => {
    expect(verifyQuote({ quote: "Nova X Smartphone: EUR 1,500", new_cost: 1500 }, src)).toMatchObject({ ok: false });
  });
  it("drops a line with no quote", () => {
    expect(verifyQuote({ new_cost: 2050 }, src)).toMatchObject({ ok: false });
  });
  it("checks only the number when there is no source text (photos, scans)", () => {
    expect(verifyQuote({ quote: "Nova X  2050", new_cost: 2050 }, null).ok).toBe(true);
  });
});

describe("currency", () => {
  const rates = new Map([["AED", 0.25]]);
  it("normalises names and symbols", () => {
    expect(normaliseCurrency("dhs")).toBe("AED");
    expect(normaliseCurrency("€")).toBe("EUR");
    expect(normaliseCurrency("usd")).toBe("USD");
    expect(normaliseCurrency(null)).toBeNull();
  });
  it("converts with a rate, passes the same currency, refuses without a rate", () => {
    expect(convertCost(2050, "AED", "EUR", rates)).toBe(512.5);
    expect(convertCost(470, "EUR", "EUR", rates)).toBe(470);
    expect(convertCost(470, null, "EUR", rates)).toBe(470);
    expect(convertCost(100, "USD", "EUR", rates)).toBeNull();
  });
});

describe("seed catalogue", () => {
  it("has the 36 shop products, each above its minimum margin", () => {
    expect(SEED_PRODUCTS).toHaveLength(36);
    for (const p of SEED_PRODUCTS) {
      expect(marginPct(p.price, p.cost, 5)).toBeGreaterThanOrEqual(p.minMarginPct ?? 20);
      expect(priceFromCost({ cost: p.cost, minMarginPct: p.minMarginPct ?? 20, vatPct: 5 })).toBeLessThanOrEqual(p.price);
    }
  });
});
