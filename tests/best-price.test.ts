/** The best price: profitable, never above the market when that is possible, and only ever from the safe list. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ reply: null as unknown, asked: [] as { sku: string; allowed_prices: number[] }[][] }));
vi.mock("@/lib/ai", () => ({
  jsonFromText: async (_system: string, user: string) => {
    s.asked.push(JSON.parse(user));
    if (s.reply instanceof Error) throw s.reply;
    return s.reply;
  },
}));

import { chooseBestPrices, safePrices, type BestPriceInput } from "@/lib/best-price";
import { marginPct } from "@/lib/pricing";
import { SEED_PRODUCTS } from "@/lib/seed-data";

const ssd: BestPriceInput = { sku: "SSD", name: "SSD 1 TB", oldPrice: 93.99, oldCost: 67.14, newCost: 72.51, minMarginPct: 20, vatPct: 0, ending: ".99", lowestMarket: 87.29, typicalMarket: 124.76 };
const kettle: BestPriceInput = { ...ssd, sku: "KET", name: "Electric Kettle", oldPrice: 39.99, oldCost: 28.56, newCost: 30.56, lowestMarket: 24.69, typicalMarket: 34.84 };
const monitor: BestPriceInput = { ...ssd, sku: "MON", name: "Monitor", oldPrice: 272.99, oldCost: 194.99, newCost: 204.74, lowestMarket: 219.99, typicalMarket: 268.99 };

beforeEach(() => Object.assign(s, { reply: { choices: [] }, asked: [] }));

describe("safe prices", () => {
  it("keeps today's margin when that is under the market price", () => {
    expect(safePrices(ssd)).toEqual({ prices: [90.99, 93.99, 96.99, 101.99], fallback: 101.99 });
  });
  it("never goes above the market price when a profitable price exists under it", () => {
    const r = safePrices(monitor);
    expect(r.fallback).toBe(268.99);
    expect(Math.max(...r.prices)).toBeLessThanOrEqual(268.99);
  });
  it("uses the lowest profitable price when the whole market is cheaper", () => {
    expect(safePrices(kettle)).toEqual({ prices: [38.99], fallback: 38.99 });
  });
  it("holds for every product and many changes: profit first, then the market limit", () => {
    for (const p of SEED_PRODUCTS) for (const vatPct of [0, 5]) for (const up of [-0.2, 0.02, 0.08, 0.3, 0.8]) for (const m of [null, 0.7, 0.95, 1.05, 1.5]) for (const low of [null, 0.6, 0.9]) {
      const newCost = Math.round(p.cost * (1 + up) * 100) / 100;
      const min = p.minMarginPct ?? 20;
      const typical = m && p.price * m;
      const { prices, fallback } = safePrices({ ...ssd, oldPrice: p.price, oldCost: p.cost, newCost, minMarginPct: min, vatPct, typicalMarket: typical, lowestMarket: low && p.price * low });
      expect(prices).toContain(fallback);
      for (const x of prices) {
        expect(marginPct(x, newCost, vatPct)).toBeGreaterThanOrEqual(min - 0.05);
        if (typical && x > typical + 0.005) expect(prices).toEqual([x]); // only the lowest profitable price may be above
      }
    }
  });
});

describe("when the supplier gets cheaper", () => {
  it("gives customers the saving without lowering the profit per sale", () => {
    // cost 50 -> 40 at price 79.99: the saving of 10 goes to the customer, profit stays about 30
    const r = safePrices({ ...ssd, oldPrice: 79.99, oldCost: 50, newCost: 40, lowestMarket: null, typicalMarket: 100 });
    expect(r.fallback).toBe(69.99);
    expect(Math.min(...r.prices)).toBe(69.99);
  });
});

describe("the AI picks from the safe list", () => {
  it("uses its choice and its reason", async () => {
    s.reply = { choices: [{ sku: "SSD", price: 96.99, reason: "Good profit and a small, fair increase for customers." }] };
    expect((await chooseBestPrices([ssd])).get("SSD")).toEqual({ price: 96.99, reason: "Good profit and a small, fair increase for customers.", by: "ai" });
    expect(s.asked[0][0].allowed_prices).toEqual([90.99, 93.99, 96.99, 101.99]);
  });
  it("ignores a price that is not in the list, or for another product", async () => {
    s.reply = { choices: [{ sku: "SSD", price: 50, reason: "Very cheap for customers." }, { sku: "HACK", price: 1, reason: "x" }] };
    const r = await chooseBestPrices([ssd]);
    expect(r.get("SSD")).toMatchObject({ price: 101.99, by: "rules" });
    expect(r.size).toBe(1);
  });
  it("replaces a reason that contains numbers, which only code may state", async () => {
    s.reply = { choices: [{ sku: "SSD", price: 101.99, reason: "You earn 45% more than before." }] };
    expect((await chooseBestPrices([ssd])).get("SSD")!.reason).toBe("It keeps a healthy profit and is not above the market price.");
  });
  it("falls back to the rules when the AI fails or answers nonsense", async () => {
    for (const bad of [new Error("down"), null, { choices: "x" }]) {
      s.reply = bad;
      expect((await chooseBestPrices([ssd])).get("SSD")).toMatchObject({ price: 101.99, by: "rules" });
    }
  });
  it("does not ask when there is only one safe price, and says honestly that the market is cheaper", async () => {
    const r = await chooseBestPrices([kettle]);
    expect(s.asked).toHaveLength(0);
    expect(r.get("KET")!.reason).toContain("Similar products sell for less");
  });
});
