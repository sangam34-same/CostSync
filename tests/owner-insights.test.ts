import { describe, expect, it } from "vitest";
import { buildInsights, daysOfCover, fillDays, profitPerUnit, summarise, type AgentStats, type HistoryRow, type ProductRow } from "@/lib/owner-insights";

const fmt = (n: number) => `€${n.toFixed(2)}`;
const agent: AgentStats = { proposals: 0, approved: 0, declined: 0, expired: 0, waiting: 0, oldestWaitingHours: null, avgDecisionMinutes: null, emailsRead: 0 };
const product = (over: Partial<ProductRow> = {}): ProductRow => ({
  sku: "ELX-1", name: "Widget", category: "General", price: 105, cost: 70, stock: 50, minMarginPct: 20, unitsPerMonth: 20,
  marginPct: 30, sold: 0, sales: 0, profit: 0, lastSoldMs: null, lastChangeMs: null, lowestRival: null, ...over,
});

describe("profit helpers", () => {
  it("profit per unit takes VAT out of the shelf price", () => {
    expect(profitPerUnit(105, 70, 5)).toBeCloseTo(30, 5);
  });
  it("days of cover from stock and expected monthly sales", () => {
    expect(daysOfCover(30, 30)).toBeCloseTo(30, 5);
    expect(daysOfCover(10, 60)).toBeCloseTo(5, 5);
    expect(daysOfCover(10, null)).toBeNull();
    expect(daysOfCover(10, 0)).toBeNull();
  });
});

describe("daily totals", () => {
  const rows = [
    { day: "2026-12-19", orders: 2, sales: 100, profit: 30 },
    { day: "2026-12-15", orders: 1, sales: 50, profit: 10 },
    { day: "2026-12-01", orders: 4, sales: 400, profit: 90 },
  ];
  it("fills missing days with zeros, oldest first, ending today", () => {
    const f = fillDays(rows, "2026-12-19", 14);
    expect(f).toHaveLength(14);
    expect(f[13].day).toBe("2026-12-19");
    expect(f[0].day).toBe("2026-12-06");
    expect(f.find((p) => p.day === "2026-12-10")).toEqual({ day: "2026-12-10", orders: 0, sales: 0, profit: 0 });
    expect(f[13].profit).toBe(30);
  });
  it("splits today, the last 7 days (including today) and all time", () => {
    const s = summarise(rows, "2026-12-19");
    expect(s.today).toEqual({ orders: 2, sales: 100, profit: 30 });
    expect(s.week).toEqual({ orders: 3, sales: 150, profit: 40 }); // Dec 13-19
    expect(s.all).toEqual({ orders: 7, sales: 550, profit: 130 });
  });
});

describe("insights", () => {
  const base = { products: [product()], agent, all: { orders: 3, sales: 1, profit: 1 }, history: [] as HistoryRow[], fmt };
  it("is quiet when everything is healthy", () => {
    expect(buildInsights(base).filter((i) => i.level === "alert" || i.level === "watch")).toEqual([]);
  });
  it("alerts when a product is below its minimum margin, listed before anything else", () => {
    const out = buildInsights({ ...base, products: [product({ marginPct: 15 }), product({ sku: "B", name: "Other", stock: 3 })] });
    expect(out[0].level).toBe("alert");
    expect(out[0].title).toMatch(/below the minimum margin/);
    expect(out.some((i) => i.level === "watch" && /low on stock/.test(i.title))).toBe(true);
  });
  it("flags thin margins and stock that will not last", () => {
    const out = buildInsights({ ...base, products: [product({ marginPct: 21 }), product({ sku: "C", name: "Fast", stock: 40, unitsPerMonth: 100 })] });
    expect(out.some((i) => /thin margin/.test(i.title))).toBe(true);
    expect(out.some((i) => /low on stock/.test(i.title))).toBe(true);
  });
  it("says when there are no orders yet, and names the best earner once there are", () => {
    expect(buildInsights({ ...base, all: { orders: 0, sales: 0, profit: 0 } }).some((i) => i.title === "No orders yet")).toBe(true);
    const out = buildInsights({ ...base, products: [product({ sold: 4, profit: 80 }), product({ sku: "B", name: "Gadget", sold: 1, profit: 10 })] });
    expect(out.find((i) => i.level === "good")?.title).toBe("Best earner: Widget");
  });
  it("warns about proposals that have waited a long time", () => {
    const out = buildInsights({ ...base, agent: { ...agent, proposals: 2, waiting: 2, oldestWaitingHours: 20 } });
    expect(out.find((i) => /waiting for you/.test(i.title))?.level).toBe("watch");
  });
  it("points out products priced above the cheapest rival", () => {
    const out = buildInsights({ ...base, products: [product({ price: 100, lowestRival: 80 })] });
    expect(out.some((i) => /above the cheapest rival/.test(i.title))).toBe(true);
  });
});
