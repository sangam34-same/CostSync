import { describe, expect, it } from "vitest";
import { matchLine, matchLines, normalise } from "@/lib/match";
import { filterOffers, parsePrice, titleMatches } from "@/lib/market";
import { validateExtraction } from "@/lib/extract";
import { repairJson } from "@/lib/ai";
import { isAllowedSender, senderAddress } from "@/lib/gmail";
import { SEED_PRODUCTS } from "@/lib/seed-data";

const products = SEED_PRODUCTS.map((p) => ({ sku: p.sku, name: p.name }));

describe("match", () => {
  it("normalises names", () => {
    expect(normalise("  Samsung 25W   USB-C Charger! ")).toBe("samsung 25w usb c charger");
  });
  it("matches by code first, ignoring case and dashes", () => {
    expect(matchLine({ code: "elx 1017", name: "whatever" }, products)?.sku).toBe("ELX-1017");
  });
  it("matches by normalised name", () => {
    expect(matchLine({ name: "power bank 20000 MAH" }, products)?.sku).toBe("ELX-1017");
  });
  it("never invents a match", () => {
    const { matched, unmatched } = matchLines([{ name: "Lumen Ring Light 18 in" }, { name: "Wireless Earbuds" }], products);
    expect(matched.map((m) => m.product.sku)).toEqual(["ELX-1006"]);
    expect(unmatched.map((u) => u.name)).toEqual(["Lumen Ring Light 18 in"]);
  });
  it("does not match a different product by a near name", () => {
    expect(matchLine({ name: "Wireless Headset" }, products)).toBeNull();
    expect(matchLine({ name: "SSD 2 TB" }, products)).toBeNull();
  });
});

describe("market filtering", () => {
  it("requires 70% of the product's words in the title", () => {
    expect(titleMatches("JBL Flip 6", "JBL Flip 6 Portable Speaker Blue")).toBe(true);
    expect(titleMatches("JBL Flip 6", "JBL Charge 5")).toBe(false);
  });
  it("parses price strings", () => {
    expect(parsePrice("AED 1,299.50")).toBe(1299.5);
    expect(parsePrice(12)).toBe(12);
    expect(parsePrice("call")).toBeNull();
  });
  it("drops used, cases and bundles and keeps the lowest sellers", () => {
    const offers = filterOffers(
      "JBL Flip 6",
      [
        { title: "JBL Flip 6 speaker", source: "Amazon.ae", price: "AED 399.00" },
        { title: "JBL Flip 6 (Renewed)", source: "Cheap", price: "AED 199.00" },
        { title: "Hard case for JBL Flip 6", source: "Cases", price: "AED 49.00" },
        { title: "JBL Flip 6 Black", source: "Noon", price: "AED 389.00" },
        { title: "JBL Flip 6 Blue", source: "Noon", price: "AED 395.00" },
        { title: "JBL Flip 6", source: "Sharaf DG", price: "AED 449.00" },
        { title: "JBL Flip 6", source: "Virgin", price: "AED 459.00" },
      ],
      "AED",
    );
    expect(offers.map((o) => `${o.seller} ${o.price}`)).toEqual(["Noon 389", "Amazon.ae 399", "Sharaf DG 449"]);
  });
});

describe("extraction validation", () => {
  it("accepts good output and coerces number strings", () => {
    const x = validateExtraction({
      supplier: "Al Noor",
      currency: "AED",
      vat_included: false,
      items: [{ code: "GV-ANK-PC10", name: "Anker PowerCore 10000", new_cost: "AED 68.00", pct_change: null }],
    });
    expect(x.items[0].new_cost).toBe(68);
  });
  it("rejects items with no cost information", () => {
    expect(() => validateExtraction({ items: [{ name: "JBL Flip 6" }] })).toThrow();
  });
  it("rejects malformed output", () => {
    expect(() => validateExtraction({ products: [] })).toThrow();
  });
  it("repairs fenced or chatty JSON", () => {
    expect(repairJson('Here you go:\n```json\n{"items": []}\n```')).toEqual({ items: [] });
    expect(repairJson('Sure! {"items": [1,2,],} thanks')).toEqual({ items: [1, 2] });
  });
});

describe("gmail sender", () => {
  it("extracts the address", () => {
    expect(senderAddress('"Sales Desk" <Sales@AlNoor.ae>')).toBe("sales@alnoor.ae");
    expect(senderAddress("sales@alnoor.ae")).toBe("sales@alnoor.ae");
  });
  it("accepts allow-listed addresses and supplier domains only", () => {
    expect(isAllowedSender("a@x.com", ["a@x.com"], [])).toBe(true);
    expect(isAllowedSender("sales@alnoortrading.ae", [], ["alnoortrading.ae"])).toBe(true);
    expect(isAllowedSender("sales@evil-alnoortrading.ae", [], ["alnoortrading.ae"])).toBe(false);
    expect(isAllowedSender("stranger@gmail.com", ["a@x.com"], ["alnoortrading.ae"])).toBe(false);
  });
});
