import { describe, expect, it } from "vitest";
import { matchLine, matchLines, normalise } from "@/lib/match";
import { filterOffers, parsePrice, priceCurrency, summariseOffers, titleMatches } from "@/lib/market";
import { validateExtraction } from "@/lib/extract";
import { repairJson } from "@/lib/ai";
import { isAllowedSender, isPriceSubject, senderAddress, supplierQuery } from "@/lib/gmail";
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
  it("drops used, cases and bundles and keeps the cheapest offer per seller", () => {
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
    expect(offers.map((o) => `${o.seller} ${o.price}`)).toEqual(["Noon 389", "Amazon.ae 399", "Sharaf DG 449", "Virgin 459"]);
  });
  it("compares with the same class of product, not the cheapest thing with the same words", () => {
    const at = (source: string, price: number) => ({ title: `${source} Bluetooth Speaker`, source, price: `$${price}` });
    const offers = filterOffers("Bluetooth Speaker", [at("Junk", 4.69), at("Anker", 69.99), at("Beats", 79.99), at("JBL", 99.99), at("Hifi", 900)], "USD", new Map(), 79.99);
    const m = summariseOffers(offers);
    expect(m).toMatchObject({ lowest: 69.99, highest: 99.99, typical: 79.99, count: 3 });
  });
  it("gives no market price from only two offers", () => {
    const o = (price: number) => ({ seller: String(price), price, currency: "USD" });
    expect(summariseOffers([o(70), o(90)])).toMatchObject({ typical: null, count: 2 });
  });
  it("matches sizes written differently, and never another size", () => {
    expect(titleMatches("Smart TV 55 in", 'Hisense 55" 4K UHD Google Smart TV')).toBe(true);
    expect(titleMatches("Smart TV 55 in", "TCL 65 inch Smart TV")).toBe(false);
    expect(titleMatches("External Hard Drive 2 TB", "WD 2TB External Hard Drive")).toBe(true);
  });
  it("reads the currency written in a price", () => {
    expect(priceCurrency("AED 79.00")).toBe("AED");
    expect(priceCurrency("€12.50")).toBe("EUR");
    expect(priceCurrency("1,299")).toBeNull();
  });
  it("converts AED offers into the shop currency", () => {
    const items = [
      { title: "JBL Flip 6", source: "Noon", price: "AED 400.00" },
      { title: "JBL Flip 6", source: "EU shop", price: "€95.00" },
    ];
    const offers = filterOffers("JBL Flip 6", items, "EUR", new Map([["AED", 0.25]]));
    expect(offers.map((o) => `${o.seller} ${o.price} ${o.currency}`)).toEqual(["EU shop 95 EUR", "Noon 100 EUR"]);
  });
  it("drops offers it cannot convert instead of comparing at the wrong scale", () => {
    const offers = filterOffers("JBL Flip 6", [{ title: "JBL Flip 6", source: "Noon", price: "AED 400.00" }], "EUR");
    expect(offers).toEqual([]);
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
  it("open demo mode (*) accepts any sender, but only mail about prices", () => {
    expect(isAllowedSender("judge@university.edu", ["*"], [])).toBe(true);
    expect(isAllowedSender("not-an-address", ["*"], [])).toBe(false);
    expect(isPriceSubject("New price list for January")).toBe(true);
    expect(isPriceSubject("Quote: cables")).toBe(true);
    expect(isPriceSubject("Lunch on Friday?")).toBe(false);
    expect(isPriceSubject("Priceless memories")).toBe(false);
  });
  it("builds the Gmail search for each mode", () => {
    expect(supplierQuery(["*"], [])).toContain("{price prices");
    expect(supplierQuery(["*"], [])).toContain("has:attachment");
    expect(supplierQuery(["*"], [])).toContain("-from:me");
    expect(supplierQuery(["a@x.com"], ["y.ae"])).toBe("from:(a@x.com OR y.ae) newer_than:2d");
    expect(supplierQuery([], [])).toBeNull();
  });
});

import { addMissedPercentLines } from "@/lib/extract";

describe("percent-line safety net", () => {
  const email = [
    "- ELX-1002 Zephyr 14 Laptop: EUR 720.00 per unit",
    "- ELX-1004 Pulse Smartwatch: +6%",
    "- ELX-1009 Bluetooth Speaker: no change",
    "- Lumen Ring Light: down 3%",
    "- ELX-1020 Hard Drive (pack of 2): EUR 54.50",
  ].join("\n");
  it("adds percent lines the AI left out, with the right sign and code", () => {
    const got = addMissedPercentLines(
      { items: [{ code: "ELX-1002", name: "Zephyr 14 Laptop", new_cost: 720, quote: "- ELX-1002 Zephyr 14 Laptop: EUR 720.00 per unit" }] },
      email,
    );
    const added = got.items.slice(1).map((i) => `${i.code ?? "-"} | ${i.name} | ${i.pct_change}`);
    expect(added).toEqual(["ELX-1004 | Pulse Smartwatch | 6", "- | Lumen Ring Light | -3"]);
    expect(got.items[1].quote).toBe("- ELX-1004 Pulse Smartwatch: +6%");
  });
  it("does not duplicate a percent line the AI already read", () => {
    const got = addMissedPercentLines(
      { items: [{ code: "ELX-1004", name: "Pulse Smartwatch", pct_change: 6, quote: "- ELX-1004 Pulse Smartwatch: +6%" }] },
      "- ELX-1004 Pulse Smartwatch: +6%",
    );
    expect(got.items).toHaveLength(1);
  });
});

import { mentionsProduct } from "@/lib/match";

describe("only price emails about the shop's products", () => {
  const shop = [
    { sku: "ELX-1004", name: "Pulse Smartwatch" },
    { sku: "ELX-1020", name: "External Hard Drive 2 TB" },
  ];
  it("finds a product by code in any spelling, or by full name", () => {
    expect(mentionsProduct("- ELX-1004 new cost +6%", shop)).toBe(true);
    expect(mentionsProduct("elx1004: EUR 120", shop)).toBe(true);
    expect(mentionsProduct("External Hard Drive 2 TB now 54.50", shop)).toBe(true);
  });
  it("ignores price emails about things the shop does not sell", () => {
    expect(mentionsProduct("New price list: office chairs EUR 89, desks EUR 140", shop)).toBe(false);
    expect(mentionsProduct("ELX-10040 something else", shop)).toBe(false);
  });
  it("accepts more price wording in the subject", () => {
    expect(isPriceSubject("Updated cost sheet")).toBe(true);
    expect(isPriceSubject("New rates from January")).toBe(true);
    expect(isPriceSubject("Team lunch on Friday")).toBe(false);
  });
});

import { parseVerdict, ruleVerdict, shouldProcess } from "@/lib/classify";

describe("AI email gatekeeper", () => {
  const shop = [{ sku: "ELX-1004", name: "Pulse Smartwatch" }];
  it("reads the model's verdict and rejects malformed answers", () => {
    expect(parseVerdict({ is_price_update: true, confidence: 0.92, reason: "supplier price list" })).toEqual({ isPriceUpdate: true, confidence: 0.92, reason: "supplier price list" });
    expect(parseVerdict({ is_price_update: "yes", confidence: 1 })).toBeNull();
    expect(parseVerdict(null)).toBeNull();
  });
  it("only processes confident yes answers", () => {
    expect(shouldProcess({ isPriceUpdate: true, confidence: 0.9, reason: "", by: "ai" })).toBe(true);
    expect(shouldProcess({ isPriceUpdate: true, confidence: 0.4, reason: "", by: "ai" })).toBe(false);
    expect(shouldProcess({ isPriceUpdate: false, confidence: 1, reason: "", by: "ai" })).toBe(false);
  });
  it("falls back to rules when the AI is down", () => {
    const base = { from: "a@b.com", attachments: [] as { kind: "pdf" | "image" }[] };
    expect(shouldProcess(ruleVerdict({ ...base, subject: "New prices", text: "ELX-1004 +5%" }, shop))).toBe(true);
    expect(shouldProcess(ruleVerdict({ ...base, subject: "Lunch?", text: "ELX-1004 is cool" }, shop))).toBe(false);
    expect(shouldProcess(ruleVerdict({ ...base, subject: "Price list", text: "chairs 89" }, shop))).toBe(false);
  });
});
