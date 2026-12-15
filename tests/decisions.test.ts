import { describe, expect, it } from "vitest";
import { isDecision, priceOptions } from "@/lib/decisions";

const base = { vatPct: 5, minMarginPct: 20, ending: ".99" };

describe("priceOptions", () => {
  it("cost up: pass = new price, absorb = old price, split in between", () => {
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470 });
    expect(o.pass.price).toBe(659.99);
    expect(o.absorb.price).toBe(609.99);
    expect(o.split.price).toBe(634.99);
  });
  it("warns when absorbing drops below the minimum margin", () => {
    const o = priceOptions({ ...base, oldPrice: 609.99, proposedPrice: 659.99, newCost: 470 });
    expect(o.pass.belowMin).toBe(false);
    expect(o.absorb.belowMin).toBe(true); // 609.99/1.05 = 580.94 net, margin 19.1%
    expect(o.absorb.marginPct).toBeCloseTo(19.1, 1);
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
    expect(kb[0].text).toContain("659.99");
    expect(kb[2].text).toContain("609.99");
    for (const b of kb) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64);
  });
  it("maps every button code, keeping old approve cards working", () => {
    expect(BUTTON_CODES.ap).toBe("pass");
    expect(BUTTON_CODES.rj).toBe("reject");
  });
  it("shows the choices, margins, the warning and the quoted line", () => {
    const t = cardText(pending, "Nova X Smartphone", null, undefined, 20);
    expect(t).toContain("Pass on: EUR 659.99");
    expect(t).toContain("Absorb: EUR 609.99");
    expect(t).toContain("below minimum");
    expect(t).toContain("Read from");
  });
});
