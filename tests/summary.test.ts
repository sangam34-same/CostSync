import { describe, expect, it } from "vitest";
import { buildSummary, type SummaryData } from "@/lib/summary";

const fmt = (n: number) => `€${n.toFixed(2)}`;
const base: SummaryData = {
  dateLabel: "Friday 19 December",
  today: { orders: 3, sales: 506.61, profit: 126.65 },
  yesterdayProfit: 80,
  week: { orders: 7, sales: 1200, profit: 300 },
  waiting: 4,
  oldestWaitingHours: 6.4,
  decidedToday: { approved: 2, declined: 1 },
  low: [{ name: "Phone Charger 30 W", stock: 3, days: 4.2 }],
  best: { name: "Wireless Earbuds", qty: 3 },
};

describe("evening summary", () => {
  it("shows profit with the change against yesterday, orders, waiting proposals, decisions, stock and best seller", () => {
    const t = buildSummary(base, fmt);
    expect(t).toContain("<b>€126.65</b>  ▲ €46.65 vs yesterday");
    expect(t).toContain("3 orders · €506.61 sales (excl. VAT)");
    expect(t).toContain("Last 7 days  €300.00 profit · 7 orders");
    expect(t).toContain("4 price proposals waiting");
    expect(t).toContain("(oldest 6 h)");
    expect(t).toContain("Decided today: 2 approved · 1 declined");
    expect(t).toContain("Phone Charger 30 W: 3 left (about 4 days)");
    expect(t).toContain("Best seller today: Wireless Earbuds (3 sold)");
  });
  it("shows a down arrow when profit fell", () => {
    expect(buildSummary({ ...base, yesterdayProfit: 200 }, fmt)).toContain("▼ €73.35 vs yesterday");
  });
  it("handles a quiet day without noise", () => {
    const t = buildSummary({ ...base, today: { orders: 0, sales: 0, profit: 0 }, yesterdayProfit: 0, week: { orders: 0, sales: 0, profit: 0 }, waiting: 0, oldestWaitingHours: null, decidedToday: { approved: 0, declined: 0 }, low: [], best: null }, fmt);
    expect(t).toContain("No orders today");
    expect(t).toContain("No proposals waiting");
    expect(t).toContain("A quiet day");
    expect(t).not.toContain("vs yesterday");
  });
  it("uses singular wording for one order or proposal, and escapes product names", () => {
    const t = buildSummary({ ...base, today: { orders: 1, sales: 10, profit: 2 }, waiting: 1, oldestWaitingHours: 0.2, low: [{ name: "<b>Evil</b> & Co", stock: 1, days: null }] }, fmt);
    expect(t).toContain("1 order ·");
    expect(t).toContain("1 price proposal waiting");
    expect(t).not.toContain("(oldest");
    expect(t).toContain("&lt;b&gt;Evil&lt;/b&gt; &amp; Co: 1 left");
  });
});
