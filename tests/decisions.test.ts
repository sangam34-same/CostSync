import { describe, expect, it } from "vitest";
import { MIN_GAP_PCT, isDecision, offeredChoices, priceGuard, priceOptions } from "@/lib/decisions";
import { endingBelow } from "@/lib/psychology";
import { SEED_PRODUCTS } from "@/lib/seed-data";

describe("endingBelow", () => {
  it("finds the highest price with the ending strictly under a limit", () => {
    expect(endingBelow(100, ".99")).toBe(99.99);
    expect(endingBelow(99.99, ".99")).toBe(98.99);
    expect(endingBelow(50.5, ".99")).toBe(49.99);
    expect(endingBelow(150, "9")).toBe(149);
    expect(endingBelow(149, "9")).toBe(139);
    expect(endingBelow(20, "whole")).toBe(19);
    expect(endingBelow(0.5, ".99")).toBeNull();
  });
});

const base = { vatPct: 5, minMarginPct: 20, ending: ".99" };

describe("priceOptions", () => {
  it("cost up: pass = new price, absorb = old price, split in between", () => {
    const o = priceOptions({ ...base, oldPrice: 629.99, proposedPrice: 659.99, newCost: 470 });
    expect(o.pass.price).toBe(659.99);
    expect(o.absorb.price).toBe(629.99);
    expect(o.split.price).toBe(644.99);
  });
  it("keeps the exact previous price even under the minimum margin, and marks it", () => {
    // floor = 470 / 0.8 * 1.05 = 616.875 -> 616.99; keeping 609.99 earns only 19.1%
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470 });
    expect(o.absorb).toMatchObject({ price: 609.99, belowMin: true, adjusted: null });
    expect(o.pass.marginPct).toBeGreaterThanOrEqual(20);
  });
  it("moves the previous price up when it is below the supplier's price", () => {
    const o = priceOptions({ ...base, oldPrice: 480, proposedPrice: 659.99, newCost: 470 }); // cost on the shelf 493.50
    expect(o.absorb.price).toBe(616.99);
    expect(o.absorb.adjusted).toContain("minimum margin");
  });
  it("stays under the lowest competitor when the margin allows it", () => {
    // floor 616.99, competitor 640 -> cap 639.99
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470, lowestMarket: 640 });
    expect(o.pass.price).toBe(639.99);
    expect(o.pass.adjusted).toContain("lowest competitor");
    for (const d of ["pass", "split", "absorb"] as const) {
      expect(o[d].price).toBeLessThan(640);
      expect(o[d].belowMarket).toBe(true);
    }
    expect(o.pass.belowMin).toBe(false);
  });
  it("keeps the margin when a competitor is cheaper than the floor", () => {
    // competitor 600 is below the 616.99 floor: profit wins, card warns
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470, lowestMarket: 600 });
    expect(o.absorb.price).toBe(609.99);
    expect(o.pass.price).toBe(659.99);
    expect(o.pass.belowMarket).toBe(false);
    expect(priceGuard({ cost: 470, ...base, lowestMarket: 600 }).canBeatMarket).toBe(false);
  });
  it("cost down: split stays between the two prices", () => {
    const o = priceOptions({ ...base, oldPrice: 35.99, proposedPrice: 31.99, newCost: 22.5 });
    expect(o.split.price).toBeGreaterThanOrEqual(31.99);
    expect(o.split.price).toBeLessThanOrEqual(35.99);
    expect(o.pass.label).toBe("Price drop");
    expect(o.absorb.label).toBeNull();
  });
  it("same price: all options equal", () => {
    const o = priceOptions({ ...base, oldPrice: 99.99, proposedPrice: 99.99, newCost: 60 });
    expect(new Set([o.pass.price, o.split.price, o.absorb.price]).size).toBe(1);
  });
  it("knows the decision names", () => {
    expect(isDecision("split")).toBe(true);
    expect(isDecision("reject")).toBe(false);
  });
});

import { approvalButtons, BUTTON_CODES, cardText } from "@/lib/telegram";

describe("Telegram card", () => {
  const options = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470 });
  const pending = {
    sku: "ELX-1001", oldCost: 435.71, newCost: 470, oldPrice: 609.99, proposedPrice: 659.99,
    offerLabel: null, source: "pasted email", supplier: "Al Noor", quote: "ELX-1001 Nova X Smartphone: EUR 470.00", options,
  };
  it("has four buttons with prices and short callback data", () => {
    const wide = priceOptions({ ...base, oldPrice: 619.99, proposedPrice: 749.99, newCost: 470 });
    const kb = approvalButtons("abc12345", wide).inline_keyboard.flat();
    expect(kb.map((b) => b.callback_data)).toEqual(["pa:abc12345", "sp:abc12345", "ab:abc12345", "rj:abc12345"]);
    expect(kb[0].text).toContain("Approve");
    expect(kb[3].text).toBe("Decline");
    expect(kb.map((b) => b.style)).toEqual(["success", "primary", "primary", "danger"]);
    expect(kb[0].text).toContain("749.99");
    expect(kb[2].text).toContain("Keep  $619.99");
    for (const b of kb) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
  });
  it("maps every button code, keeping old approve cards working", () => {
    expect(BUTTON_CODES.ap).toBe("pass");
    expect(BUTTON_CODES.rj).toBe("reject");
  });
  const market = { source: "live" as const, offers: [{ seller: "Best Buy", price: 639.99, currency: "USD", title: "Pixel phone" }], lowest: 620, highest: 800, typical: 729.5, count: 9 };
  const withMarket = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470, typicalMarket: 729.5 });
  it("shows the updated price, the market price and the quoted line", () => {
    const t = cardText({ ...pending, options: withMarket }, "Nova X Smartphone", market, undefined, 20);
    expect(t).toContain("Best price: $659.99");
    expect(t).toContain("Market price: $729.50");
    expect(t).toContain("9 similar, $620.00 to $800.00");
    expect(t).toContain("At $728.99");
    expect(t).toContain("$189.99 profit each"); // 659.99 - 470, no VAT set here
    expect(t).toContain("Supplier wrote");
    expect(t.split("<blockquote")[0].trim().split("\n").length).toBeLessThanOrEqual(8);
  });
  it("has a button for the market price", () => {
    const kb = approvalButtons("k1", withMarket).inline_keyboard.flat();
    expect(kb.map((b) => b.callback_data)).toEqual(["pa:k1", "sp:k1", "ab:k1", "mk:k1", "rj:k1"]);
    expect(kb[3].text).toContain("Market  $728.99");
    expect(BUTTON_CODES.mk).toBe("market");
  });
  it("never offers a market price below the minimum margin, and says why", () => {
    const low = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470, typicalMarket: 500 });
    expect(low.market!.price).toBe(616.99); // the floor, not 500
    expect(low.market!.adjusted).toContain("minimum margin");
    expect(cardText({ ...pending, options: low }, "Nova X Smartphone", { ...market, typical: 500 }, undefined, 20)).toContain("Too low for your 20% minimum margin");
  });
  it("says so when nothing similar was found", () => {
    expect(cardText(pending, "Nova X Smartphone", null, undefined, 20)).toContain("no similar products found");
  });
  it("shrinks to a short receipt after a decision", () => {
    const t = cardText(pending, "Nova X Smartphone", null, "✓ <b>Split</b> · shop price now <b>€634.99</b>");
    expect(t).not.toContain("<pre>");
    expect(t).not.toContain("blockquote");
    expect(t).toContain("shop price now");
  });
  it("offers the closest safe price when the market price is too low", () => {
    const o = priceOptions({ vatPct: 0, minMarginPct: 20, ending: ".99", oldPrice: 249.99, proposedPrice: 262.99, newCost: 187.49, typicalMarket: 210 });
    const kb = approvalButtons("k1", o).inline_keyboard.flat().map((b) => b.text.replace(/\s+/g, " "));
    expect(kb).toEqual(["✓ Approve $262.99", "Split $256.99", "Keep $249.99", "Near market $234.99", "Decline"]);
  });
  it("says so when the market price is below the supplier's price, and does not suggest it", () => {
    const o = priceOptions({ vatPct: 0, minMarginPct: 20, ending: ".99", oldPrice: 64.99, proposedPrice: 77.99, newCost: 55.7, typicalMarket: 48 });
    const t = cardText({ ...pending, oldCost: 46.42, newCost: 55.7, oldPrice: 64.99, options: o }, "Keyboard", { ...market, typical: 48 }, undefined, 20);
    expect(t).toContain("below the supplier's price, so it is not suggested");
    expect(approvalButtons("k1", o).inline_keyboard.flat().some((b) => b.text.includes("48"))).toBe(false);
  });
  it("never suggests a price below the supplier's price, even with no minimum margin set", () => {
    for (const vatPct of [0, 5, 20]) for (const ending of [".99", ".95", ".90", "9", "whole"]) for (const minMarginPct of [0, 5, 20, 60])
      for (const newCost of [0.4, 9.99, 30.56, 187.49, 1250]) for (const old of [0.2, 0.9, 1, 1.4, 3]) for (const m of [null, 0.1, 0.8, 1, 1.5]) for (const low of [null, 0.05, 0.9, 1.2]) {
        const o = priceOptions({ vatPct, ending, minMarginPct, newCost, oldPrice: newCost * old, proposedPrice: newCost * old, typicalMarket: m && newCost * m, lowestMarket: low && newCost * low });
        // Shelf prices include VAT, so the cost is compared with VAT added.
        for (const c of Object.values(o)) if (c.price < newCost * (1 + vatPct / 100) - 0.006) throw new Error(JSON.stringify({ vatPct, ending, minMarginPct, newCost, old, m, low, price: c.price }));
      }
  });
  it("offers split and the previous price for the graphics card bill, with a margin warning", () => {
    const o = priceOptions({ vatPct: 0, minMarginPct: 20, ending: ".99", oldPrice: 489.99, proposedPrice: 499.99, newCost: 399.99, lowestMarket: 399, typicalMarket: 429.99 });
    const kb = approvalButtons("k1", o).inline_keyboard.map((line) => line.map((b) => b.text.replace(/\s+/g, " ")));
    expect(kb).toEqual([["✓ Approve $499.99"], ["Split $494.99", "Keep $489.99"], ["Decline"]]);
    const t = cardText({ ...pending, oldCost: 349.99, newCost: 399.99, oldPrice: 489.99, options: o }, "Graphics Card", null, undefined, 20);
    expect(t).toContain("Split leaves 19.2%, Keep leaves 18.4%: under your 20% minimum margin");
  });
  it("splits to the cent when the two prices are only one step apart", () => {
    const o = priceOptions({ vatPct: 0, minMarginPct: 20, ending: ".99", oldPrice: 50.99, proposedPrice: 51.99, newCost: 40 });
    expect(o.split.price).toBe(51.49);
    expect(offeredChoices(o)).toEqual(["pass", "split", "absorb"]);
  });
  it("leaves out a market price that is nearly the same as another button", () => {
    const o = priceOptions({ vatPct: 0, minMarginPct: 20, ending: ".99", oldPrice: 39.99, proposedPrice: 42.99, newCost: 30.56, typicalMarket: 34.84 });
    expect(offeredChoices(o)).toEqual(["pass", "split", "absorb"]);
  });
  it("never shows the same price twice, a market price close to another, or a suggested price under the minimum margin", () => {
    for (const p of SEED_PRODUCTS) for (const up of [-0.1, 0.03, 0.08, 0.2, 0.5]) for (const m of [null, 0.65, 0.9, 1.05, 1.3, 1.55]) {
      const newCost = p.cost * (1 + up);
      const o = priceOptions({ vatPct: 0, minMarginPct: p.minMarginPct ?? 20, ending: ".99", oldPrice: p.price, proposedPrice: Math.floor(p.price * (1 + up)) + 0.99, newCost, typicalMarket: m && p.price * m });
      const c = offeredChoices(o);
      const prices = c.map((d) => o[d]!.price);
      expect(new Set(prices).size).toBe(prices.length);
      expect(o.pass.belowMin).toBe(false);
      if (o.market) expect(o.market.belowMin).toBe(false);
      if (Math.abs(o.pass.price - o.absorb.price) >= 0.03) expect(c).toEqual(expect.arrayContaining(["split", "absorb"]));
      const mid = c.find((d) => d === "market");
      if (mid) for (const d of c) if (d !== mid) expect((Math.abs(o[d]!.price - o[mid]!.price) / Math.min(o[d]!.price, o[mid]!.price)) * 100).toBeGreaterThanOrEqual(MIN_GAP_PCT);
    }
  });
  it("merges buttons that land on the same price", () => {
    const flat = priceOptions({ ...base, oldPrice: 99.99, proposedPrice: 99.99, newCost: 60 });
    const kb = approvalButtons("k1", flat).inline_keyboard.flat().map((b) => b.callback_data);
    expect(kb).toEqual(["pa:k1", "rj:k1"]);
  });
});
