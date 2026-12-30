import { describe, expect, it } from "vitest";
import { answer, guessTopic, isQuestion } from "@/lib/ask";
import { cheaperThan, latestPrices, supplierKey } from "@/lib/suppliers";
import { cardText } from "@/lib/telegram";

const day = (n: number) => Date.UTC(2026, 11, n);
const prices = [
  { sku: "A", supplier: "Northline Traders", cost: 37.79, ms: day(26) },
  { sku: "A", supplier: "Al Noor", cost: 69.42, ms: day(17) },
  { sku: "B", supplier: "Acme Audio Ltd.", cost: 10, ms: day(1) },
  { sku: "B", supplier: "ACME AUDIO", cost: 15, ms: day(20) },
];

describe("cheaper supplier finder", () => {
  it("finds who charged less", () => {
    expect(cheaperThan(prices, "A", 43.49, "Delta Distribution")).toEqual({ supplier: "Northline Traders", cost: 37.79, ms: day(26) });
  });
  it("never points back at the supplier that sent the bill", () => {
    expect(cheaperThan(prices, "A", 43.49, "northline traders llc")).toBeNull();
  });
  it("uses each supplier's newest price, not an old low one", () => {
    expect(supplierKey("Acme Audio Ltd.")).toBe(supplierKey("ACME AUDIO"));
    expect(latestPrices(prices).filter((p) => p.sku === "B")).toHaveLength(1);
    expect(cheaperThan(prices, "B", 14)).toBeNull();
  });
  it("ignores a difference too small to matter", () => {
    expect(cheaperThan(prices, "A", 37.95)).toBeNull();
  });
  it("is never pushed: not on approval cards, not in answers to other questions", () => {
    const t = cardText({ sku: "A", oldCost: 37.79, newCost: 43.49, oldPrice: 50.99, proposedPrice: 54.99, source: "email" }, "Wireless Earbuds", null, undefined, 20);
    expect(t).not.toMatch(/cheaper|Northline/i);
    for (const topic of ["product", "least_profit", "most_profit", "low_stock", "waiting", "recent_changes", "sales"]) expect(say(topic, ["A"])).not.toMatch(/Northline|Al Noor/);
    expect(say("cheaper_suppliers", ["A"])).toContain("Northline Traders");
  });
});

describe("question or supplier message?", () => {
  it.each(["Which products make the least profit?", "who sells the earbuds cheaper", "What is my margin on the 4K monitor?", "Is anything running out?", "/ask profit", "show me low stock"])("question: %s", (q) => expect(isQuestion(q)).toBe(true));
  it.each(["Wireless Earbuds now cost $43.49 each", "ELX-1006 +6%", "Show price list: Earbuds 43.49", "Are you ready for our new prices? Earbuds 43.49", "What a year!\nEarbuds 43.49\nTracker 30.56\nThanks", "/start", "Dear customer, prices go up next week"])("supplier message: %s", (q) => expect(isQuestion(q)).toBe(false));
});

const p = (sku: string, name: string, price: number, cost: number, units: number | null, stock = 100) =>
  ({ sku, name, category: "", price, cost, stock, minMarginPct: 20, unitsPerMonth: units, marginPct: ((price - cost) / price) * 100, sold: 0, sales: 0, profit: 0, lastSoldMs: null, lastChangeMs: null, lowestRival: null });
const shop = { products: [p("A", "Wireless Earbuds", 50.99, 43.49, 17), p("B", "Laptop", 800, 600, 5, 2), p("C", "Cable", 10, 7, 10)], history: [], agent: { waiting: 1 } as any, today: { orders: 0, sales: 0, profit: 0 }, week: { orders: 0, sales: 0, profit: 0 }, vatPct: 0 };
const say = (topic: any, skus: string[] = []) => answer({ topic, skus }, shop, prices, (n) => `$${n.toFixed(2)}`);

describe("answers come from the shop's numbers", () => {
  it("ranks least profit by month and names thin margins", () => {
    const t = say("least_profit");
    expect(t.indexOf("Cable")).toBeLessThan(t.indexOf("Wireless Earbuds"));
    expect(t).toContain("about $127.50 a month · $7.50 each · 14.7% margin");
    expect(t).toContain("Under your minimum margin: Wireless Earbuds");
  });
  it("answers about one product, stock, suppliers and waiting cards", () => {
    expect(say("product", ["B"])).toContain("Profit $200.00 each (25.0% margin), about $1000.00 a month");
    expect(say("low_stock")).toContain("Laptop</b>: 2 left, about 12 days");
    expect(say("cheaper_suppliers", ["A"])).toContain("Northline Traders charged $37.79 on 26 Dec");
    expect(say("cheaper_suppliers", ["B"])).toContain("ACME AUDIO charged $15.00");
    expect(answer({ topic: "cheaper_suppliers", skus: ["A"] }, { ...shop, products: [p("A", "Wireless Earbuds", 50.99, 37.79, 17)] }, prices, (n) => `$${n.toFixed(2)}`)).toContain("already pay the lowest price");
    expect(say("cheaper_suppliers", ["C"])).toContain("not seen a cheaper supplier price for that product");
    expect(say("waiting")).toContain("1 price change waiting");
  });
  it("says what it can answer instead of guessing", () => expect(say("other")).toContain("I can answer questions about your shop"));
  it("still sorts questions when the AI is down", () => {
    const list = [{ sku: "ELX-1006", name: "Wireless Earbuds" }];
    expect(guessTopic("Which products make the least profit?", list).topic).toBe("least_profit");
    expect(guessTopic("who is cheaper for wireless earbuds?", list)).toEqual({ topic: "cheaper_suppliers", skus: ["ELX-1006"] });
    expect(guessTopic("tell me a joke", list).topic).toBe("other");
  });
});
