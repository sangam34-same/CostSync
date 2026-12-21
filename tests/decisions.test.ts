import { describe, expect, it } from "vitest";
import { isDecision, priceGuard, priceOptions } from "@/lib/decisions";
import { endingBelow } from "@/lib/psychology";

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
  it("never offers a price below the minimum margin: absorb is raised to the floor", () => {
    // floor = 470 / 0.8 * 1.05 = 616.875 -> 616.99; keeping 609.99 would earn only 19.1%
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470 });
    expect(o.absorb.price).toBe(616.99);
    expect(o.absorb.belowMin).toBe(false);
    expect(o.absorb.adjusted).toContain("minimum margin");
    for (const d of ["pass", "split", "absorb"] as const) expect(o[d].marginPct).toBeGreaterThanOrEqual(20);
  });
  it("stays under the lowest competitor when the margin allows it", () => {
    // floor 616.99, competitor 640 -> cap 639.99
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470, lowestMarket: 640 });
    expect(o.pass.price).toBe(639.99);
    expect(o.pass.adjusted).toContain("lowest competitor");
    for (const d of ["pass", "split", "absorb"] as const) {
      expect(o[d].price).toBeLessThan(640);
      expect(o[d].belowMarket).toBe(true);
      expect(o[d].belowMin).toBe(false);
    }
  });
  it("keeps the margin when a competitor is cheaper than the floor", () => {
    // competitor 600 is below the 616.99 floor: profit wins, card warns
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470, lowestMarket: 600 });
    expect(o.absorb.price).toBe(616.99);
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
    const kb = approvalButtons("abc12345", options).inline_keyboard.flat();
    expect(kb.map((b) => b.callback_data)).toEqual(["pa:abc12345", "sp:abc12345", "ab:abc12345", "rj:abc12345"]);
    expect(kb[0].text).toContain("Approve");
    expect(kb[3].text).toBe("Decline");
    expect(kb.map((b) => b.style)).toEqual(["success", "primary", "primary", "danger"]);
    expect(kb[0].text).toContain("659.99");
    expect(kb[2].text).toContain("616.99");
    for (const b of kb) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
  });
  it("maps every button code, keeping old approve cards working", () => {
    expect(BUTTON_CODES.ap).toBe("pass");
    expect(BUTTON_CODES.rj).toBe("reject");
  });
  it("shows the choices, margins, the profit guard and the quoted line", () => {
    const t = cardText(pending, "Nova X Smartphone", null, undefined, 20);
    expect(t).toMatch(/★ Approve\s+\$659\.99/);
    expect(t).toMatch(/Keep\s+\$616\.99/);
    expect(t).toContain("Recommended");
    expect(t).toContain("raised to keep the 20% minimum margin");
    expect(t).toContain("keeps ≥ 20% margin");
    expect(t).toContain("Supplier wrote");
    expect(t).toContain("<blockquote expandable>");
    expect(t.split("<blockquote")[0].split("\n").length).toBeLessThanOrEqual(14); // compact above the fold
  });
  it("shows monthly profit impact when sales volume is known", () => {
    const t = cardText(pending, "Nova X Smartphone", null, undefined, 20, 10);
    expect(t).toContain("Δ/mo");
    expect(t).toMatch(/at ~10 sold/);
  });
  it("shrinks to a short receipt after a decision", () => {
    const t = cardText(pending, "Nova X Smartphone", null, "✓ <b>Split</b> · shop price now <b>€634.99</b>");
    expect(t).not.toContain("<pre>");
    expect(t).not.toContain("blockquote");
    expect(t).toContain("shop price now");
  });
  it("merges buttons that land on the same price", () => {
    const flat = priceOptions({ ...base, oldPrice: 99.99, proposedPrice: 99.99, newCost: 60 });
    const kb = approvalButtons("k1", flat).inline_keyboard.flat().map((b) => b.callback_data);
    expect(kb).toEqual(["pa:k1", "rj:k1"]);
  });
});
