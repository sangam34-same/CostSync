import { describe, expect, it } from "vitest";
import { looksLikePromoCode, newPromoCode, promoExpiry } from "@/lib/promo";

describe("one-time promo codes", () => {
  it("makes readable codes like XMAS-7KQ4P, never with 0/O/1/I/L", () => {
    for (let i = 0; i < 200; i++) {
      const c = newPromoCode("XMAS");
      expect(c).toMatch(/^XMAS-[A-HJ-NP-Z2-9]{5}$/);
      expect(looksLikePromoCode(c)).toBe(true);
    }
  });
  it("gives a different code each time", () => {
    const codes = new Set(Array.from({ length: 500 }, () => newPromoCode("XMAS")));
    expect(codes.size).toBeGreaterThan(495);
  });
  it("rejects anything that is not a promo code before touching the database", () => {
    expect(looksLikePromoCode("XMAS10")).toBe(false);
    expect(looksLikePromoCode("XMAS-0OIL1")).toBe(false);
    expect(looksLikePromoCode("'; drop table orders; --")).toBe(false);
  });
  it("expires no later than the end of the sale", () => {
    const now = Date.parse("2026-12-26T22:00:00+04:00");
    expect(promoExpiry(now).getTime()).toBeLessThanOrEqual(Date.parse("2026-12-27T00:00:00+04:00"));
  });
});
