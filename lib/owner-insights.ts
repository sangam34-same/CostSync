/**
 * Numbers behind the owner dashboard: profit (today, last 7 days, all time), per-product sales and
 * margins, the full decision history, agent statistics and plain-language insights.
 *
 * Profit = net sales (ex VAT, after volume discounts and coupons) minus what the items cost the
 * shop. Delivery fees are left out. The cost is the one recorded when the order was placed; for
 * older orders it falls back to the product's current cost. All days use the shop time zone (SHOP_TIMEZONE, default UTC).
 */
import { sql } from "drizzle-orm";
import { db } from "./db";
import { startedAt } from "./pending";
import { settings } from "./env";
import { marginPct } from "./pricing";

export const SHOP_TZ = settings.timezone();

export type Totals = { orders: number; sales: number; profit: number };
export type DailyPoint = Totals & { day: string };

export type ProductRow = {
  sku: string;
  name: string;
  category: string;
  price: number;
  cost: number;
  stock: number;
  minMarginPct: number;
  unitsPerMonth: number | null;
  marginPct: number;
  sold: number;
  sales: number;
  profit: number;
  lastSoldMs: number | null;
  lastChangeMs: number | null;
  /** Cheapest believable competitor price (a wildly lower one is usually a wrong match). */
  lowestRival: number | null;
};

export type HistoryRow = {
  id: string;
  sku: string;
  name: string;
  status: "approved" | "rejected";
  decision: "pass" | "market" | "split" | "absorb" | null;
  oldPrice: number;
  newPrice: number;
  oldCost: number;
  newCost: number;
  marginBefore: number;
  marginAfter: number;
  profitPerUnitBefore: number;
  profitPerUnitAfter: number;
  monthlyProfitChange: number | null;
  /** The part of that change that comes from the new shop price alone, without the supplier's cost change. */
  monthlyPriceEffect: number | null;
  source: string;
  supplier: string | null;
  by: string | null;
  decidedMs: number;
  decisionMinutes: number | null;
};

export type AgentStats = {
  proposals: number;
  approved: number;
  declined: number;
  expired: number;
  waiting: number;
  oldestWaitingHours: number | null;
  avgDecisionMinutes: number | null;
  emailsRead: number;
};

export type Insight = { level: "alert" | "watch" | "info" | "good"; title: string; detail: string; sku?: string };

export type Dashboard = {
  currency: string;
  vatPct: number;
  generatedAt: string;
  today: Totals;
  week: Totals;
  all: Totals;
  daily: DailyPoint[];
  projectedMonthlyProfit: number;
  avgMarginPct: number;
  products: ProductRow[];
  history: HistoryRow[];
  agent: AgentStats;
  insights: Insight[];
};

/* ---------- pure helpers (unit tested) ---------- */

export const profitPerUnit = (price: number, cost: number, vatPct: number) => price / (1 + vatPct / 100) - cost;

/** Days the current stock lasts at the expected sales rate; null when the rate is unknown. */
export function daysOfCover(stock: number, unitsPerMonth: number | null | undefined): number | null {
  if (!unitsPerMonth || unitsPerMonth <= 0) return null;
  return stock / (unitsPerMonth / 30);
}

const addDays = (day: string, n: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** The last `n` days ending at `today`, with zeros for days without orders. */
export function fillDays(rows: DailyPoint[], today: string, n = 14): DailyPoint[] {
  const by = new Map(rows.map((r) => [r.day, r]));
  return Array.from({ length: n }, (_, i) => {
    const day = addDays(today, -(n - 1 - i));
    return by.get(day) ?? { day, orders: 0, sales: 0, profit: 0 };
  });
}

const empty = (): Totals => ({ orders: 0, sales: 0, profit: 0 });
const add = (a: Totals, r: Totals): Totals => ({ orders: a.orders + r.orders, sales: a.sales + r.sales, profit: a.profit + r.profit });

/** Today, the last 7 days (including today) and everything, from per-day rows. */
export function summarise(rows: DailyPoint[], today: string): { today: Totals; week: Totals; all: Totals } {
  const weekStart = addDays(today, -6);
  let t = empty(), w = empty(), a = empty();
  for (const r of rows) {
    a = add(a, r);
    if (r.day === today) t = add(t, r);
    if (r.day >= weekStart && r.day <= today) w = add(w, r);
  }
  return { today: t, week: w, all: a };
}

const levelRank = { alert: 0, watch: 1, info: 2, good: 3 } as const;
const names = (list: { name: string }[], n = 3) => list.slice(0, n).map((p) => p.name).join(", ") + (list.length > n ? ` and ${list.length - n} more` : "");

export function buildInsights(input: {
  products: ProductRow[];
  agent: AgentStats;
  all: Totals;
  history: HistoryRow[];
  fmt: (n: number) => string;
  now?: number;
}): Insight[] {
  const { products, agent, all, history, fmt } = input;
  const now = input.now ?? Date.now();
  const out: Insight[] = [];

  const below = products.filter((p) => p.marginPct < p.minMarginPct - 0.05);
  if (below.length) {
    out.push({ level: "alert", title: `${below.length} product${below.length > 1 ? "s are" : " is"} below the minimum margin`, detail: `${names(below)}. Raise the price or renegotiate the cost.`, sku: below[0].sku });
  }

  if (agent.waiting > 0) {
    const old = (agent.oldestWaitingHours ?? 0) >= 12;
    out.push({
      level: old ? "watch" : "info",
      title: `${agent.waiting} price proposal${agent.waiting > 1 ? "s" : ""} waiting for you`,
      detail: old ? `The oldest has waited ${Math.round(agent.oldestWaitingHours ?? 0)} hours. You get a reminder every day until you decide.` : "Open the Approvals tab or tap a button in Telegram.",
    });
  }

  const risky = products
    .map((p) => ({ p, days: daysOfCover(p.stock, p.unitsPerMonth) }))
    .filter((x) => x.p.stock <= 10 || (x.days != null && x.days <= 14))
    .sort((a, b) => (a.days ?? 999) - (b.days ?? 999));
  if (risky.length) {
    const first = risky[0];
    out.push({
      level: "watch",
      title: `${risky.length} product${risky.length > 1 ? "s" : ""} running low on stock`,
      detail: `${names(risky.map((x) => x.p))}.${first.days != null ? ` ${first.p.name} lasts about ${Math.max(1, Math.round(first.days))} days at the expected sales rate.` : ""}`,
      sku: first.p.sku,
    });
  }

  const thin = products.filter((p) => p.marginPct >= p.minMarginPct - 0.05 && p.marginPct < p.minMarginPct + 2);
  if (thin.length) out.push({ level: "watch", title: `${thin.length} product${thin.length > 1 ? "s have" : " has"} a thin margin`, detail: `${names(thin)} sit within 2 points of the minimum margin, so one supplier increase would push them under.`, sku: thin[0].sku });

  const dearer = products
    .filter((p) => p.lowestRival != null && p.price > p.lowestRival * 1.03)
    .sort((a, b) => b.price - b.lowestRival! - (a.price - a.lowestRival!));
  if (dearer.length) {
    const p = dearer[0];
    out.push({ level: "info", title: `${dearer.length} product${dearer.length > 1 ? "s are" : " is"} priced above the cheapest rival`, detail: `${p.name} is ${fmt(p.price - p.lowestRival!)} above the cheapest rival (${fmt(p.lowestRival!)}).${dearer.length > 1 ? ` Also: ${names(dearer.slice(1))}.` : ""}`, sku: p.sku });
  }

  const absorbed = history.filter((h) => h.decision === "absorb" && h.newCost > h.oldCost && now - h.decidedMs < 30 * 86_400_000);
  if (absorbed.length) {
    const h = absorbed[0];
    out.push({ level: "info", title: `You absorbed ${absorbed.length} supplier increase${absorbed.length > 1 ? "s" : ""} this month`, detail: `${h.name}: profit per unit fell from ${fmt(h.profitPerUnitBefore)} to ${fmt(h.profitPerUnitAfter)}.`, sku: h.sku });
  }

  const sellers = products.filter((p) => p.sold > 0).sort((a, b) => b.profit - a.profit);
  if (sellers.length) {
    const p = sellers[0];
    out.push({ level: "good", title: `Best earner: ${p.name}`, detail: `${p.sold} sold, ${fmt(p.profit)} profit so far${sellers.length > 1 ? `. Next: ${names(sellers.slice(1, 3))}.` : "."}`, sku: p.sku });
  } else if (all.orders === 0) {
    out.push({ level: "info", title: "No orders yet", detail: "Profit figures start as soon as customers check out in the shop. Projected monthly profit uses expected sales until then." });
  }

  if (agent.proposals > 0) {
    const decided = agent.approved + agent.declined;
    out.push({
      level: "good",
      title: `The agent has handled ${agent.proposals} proposal${agent.proposals > 1 ? "s" : ""}`,
      detail: `${agent.emailsRead} supplier message${agent.emailsRead === 1 ? "" : "s"} read${agent.avgDecisionMinutes != null ? `, decisions take you about ${agent.avgDecisionMinutes < 1 ? "under a minute" : Math.round(agent.avgDecisionMinutes) + " min"}` : ""}${decided ? `, ${Math.round((agent.approved / decided) * 100)}% approved` : ""}.`,
    });
  }

  return out.sort((a, b) => levelRank[a.level] - levelRank[b.level]).slice(0, 9);
}

/* ---------- database ---------- */

type Row = Record<string, unknown>;
const num = (v: unknown) => (v == null ? 0 : Number(v));
const rowsOf = (res: unknown): Row[] => ((res as { rows?: Row[] }).rows ?? []) as Row[];

export async function loadDashboard(fmt: (n: number) => string = (n) => n.toFixed(2)): Promise<Dashboard> {
  const vat = settings.vatPct();
  const d = db();

  const [prodRes, dailyRes, todayRes, soldRes, histRes, rivalRes, agentRes] = await Promise.all([
    d.execute(sql`SELECT sku, name, category, cost, price, stock, min_margin_pct, units_per_month FROM products ORDER BY name`),
    d.execute(sql`
      WITH o AS (
        SELECT o.id, (o.created_at AT TIME ZONE ${SHOP_TZ})::date AS day,
               (o.subtotal - o.discount - o.coupon_discount) / (1 + ${vat}::float8 / 100.0) AS sales,
               (SELECT coalesce(sum(l.qty * coalesce(l.unit_cost, p.cost)), 0)
                  FROM order_lines l LEFT JOIN products p ON p.sku = l.sku WHERE l.order_id = o.id) AS cost
          FROM orders o)
      SELECT day::text AS day, count(*)::int AS orders, coalesce(sum(sales), 0)::float8 AS sales, coalesce(sum(sales - cost), 0)::float8 AS profit
        FROM o GROUP BY day ORDER BY day`),
    d.execute(sql`SELECT (now() AT TIME ZONE ${SHOP_TZ})::date::text AS today`),
    d.execute(sql`
      SELECT l.sku, sum(l.qty)::int AS sold,
             coalesce(sum(l.qty * l.unit_price * (1 - l.discount_pct / 100.0) / (1 + ${vat}::float8 / 100.0)), 0)::float8 AS sales,
             coalesce(sum(l.qty * (l.unit_price * (1 - l.discount_pct / 100.0) / (1 + ${vat}::float8 / 100.0) - coalesce(l.unit_cost, p.cost))), 0)::float8 AS profit,
             (extract(epoch from max(o.created_at)) * 1000)::float8 AS last_ms
        FROM order_lines l JOIN orders o ON o.id = l.order_id LEFT JOIN products p ON p.sku = l.sku GROUP BY l.sku`),
    d.execute(sql`
      SELECT c.id, c.sku, p.name, c.decision, c.status, c.old_price, c.final_price, c.old_cost, c.new_cost, c.source, c.supplier,
             p.units_per_month, p.min_margin_pct,
             (extract(epoch from c.decided_at) * 1000)::float8 AS decided_ms,
             (extract(epoch from ${startedAt}) * 1000)::float8 AS created_ms,
             (SELECT a.actor FROM audit_log a WHERE a.details->>'pending_id' = c.id AND a.event LIKE 'price_%' ORDER BY a.id DESC LIMIT 1) AS by
        FROM pending_changes c LEFT JOIN products p ON p.sku = c.sku
       WHERE c.status IN ('approved', 'rejected') ORDER BY c.decided_at DESC LIMIT 200`),
    d.execute(sql`
      SELECT sku, min(price)::float8 AS lowest
        FROM (SELECT DISTINCT ON (sku, seller) sku, seller, price FROM competitor_prices ORDER BY sku, seller, fetched_at DESC) t
       GROUP BY sku`),
    d.execute(sql`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE status = 'approved')::int AS approved,
             count(*) FILTER (WHERE status = 'rejected')::int AS declined,
             count(*) FILTER (WHERE status = 'expired')::int AS expired,
             count(*) FILTER (WHERE status = 'pending')::int AS waiting,
             (extract(epoch from now() - min(started) FILTER (WHERE status = 'pending')) / 3600)::float8 AS oldest_hours,
             (avg(extract(epoch from decided_at - started)) FILTER (WHERE status IN ('approved', 'rejected')) / 60)::float8 AS avg_minutes,
             (SELECT count(*)::int FROM audit_log WHERE event = 'extracted') AS emails
        FROM (SELECT status, decided_at, ${startedAt} AS started FROM pending_changes c) x`),
  ]);

  const today = String(rowsOf(todayRes)[0]?.today ?? new Date().toISOString().slice(0, 10));
  const dailyRows: DailyPoint[] = rowsOf(dailyRes).map((r) => ({ day: String(r.day), orders: num(r.orders), sales: num(r.sales), profit: num(r.profit) }));
  const sums = summarise(dailyRows, today);

  const sold = new Map(rowsOf(soldRes).map((r) => [String(r.sku), r]));
  const rival = new Map(rowsOf(rivalRes).map((r) => [String(r.sku), num(r.lowest)]));

  const history: HistoryRow[] = rowsOf(histRes).map((r) => {
    const approved = r.status === "approved";
    const oldPrice = num(r.old_price);
    const newPrice = approved && r.final_price != null ? num(r.final_price) : oldPrice;
    const oldCost = num(r.old_cost);
    const newCost = num(r.new_cost);
    const before = profitPerUnit(oldPrice, oldCost, vat);
    // A declined proposal changes nothing: the old cost and price stay.
    const after = approved ? profitPerUnit(newPrice, newCost, vat) : before;
    const units = r.units_per_month == null ? null : num(r.units_per_month);
    return {
      id: String(r.id),
      sku: String(r.sku),
      name: String(r.name ?? r.sku),
      status: approved ? "approved" : "rejected",
      decision: (r.decision as HistoryRow["decision"]) ?? null,
      oldPrice,
      newPrice,
      oldCost,
      newCost: approved ? newCost : oldCost,
      marginBefore: marginPct(oldPrice, oldCost, vat),
      marginAfter: approved ? marginPct(newPrice, newCost, vat) : marginPct(oldPrice, oldCost, vat),
      profitPerUnitBefore: before,
      profitPerUnitAfter: after,
      monthlyProfitChange: approved && units != null ? (after - before) * units : null,
      monthlyPriceEffect: approved && units != null ? (profitPerUnit(newPrice, oldCost, vat) - before) * units : null,
      source: String(r.source ?? ""),
      supplier: r.supplier == null ? null : String(r.supplier),
      by: r.by == null ? null : String(r.by),
      decidedMs: num(r.decided_ms),
      decisionMinutes: r.decided_ms != null && r.created_ms != null ? Math.max(0, (num(r.decided_ms) - num(r.created_ms)) / 60_000) : null,
    };
  });
  const lastChange = new Map<string, number>();
  for (const h of history) if (h.status === "approved" && Math.abs(h.newPrice - h.oldPrice) >= 0.005 && !lastChange.has(h.sku)) lastChange.set(h.sku, h.decidedMs);

  const products: ProductRow[] = rowsOf(prodRes).map((r) => {
    const price = num(r.price);
    const cost = num(r.cost);
    const s = sold.get(String(r.sku));
    const rv = rival.get(String(r.sku));
    return {
      sku: String(r.sku),
      name: String(r.name),
      category: String(r.category),
      price,
      cost,
      stock: num(r.stock),
      minMarginPct: num(r.min_margin_pct),
      unitsPerMonth: r.units_per_month == null ? null : num(r.units_per_month),
      marginPct: marginPct(price, cost, vat),
      sold: s ? num(s.sold) : 0,
      sales: s ? num(s.sales) : 0,
      profit: s ? num(s.profit) : 0,
      lastSoldMs: s?.last_ms != null ? num(s.last_ms) : null,
      lastChangeMs: lastChange.get(String(r.sku)) ?? null,
      // A rival under 55% of our price is almost always a different product, so it is not trusted.
      lowestRival: rv != null && rv >= price * 0.55 ? rv : null,
    };
  });

  const a = rowsOf(agentRes)[0] ?? {};
  const agent: AgentStats = {
    proposals: num(a.total),
    approved: num(a.approved),
    declined: num(a.declined),
    expired: num(a.expired),
    waiting: num(a.waiting),
    oldestWaitingHours: a.oldest_hours == null ? null : num(a.oldest_hours),
    avgDecisionMinutes: a.avg_minutes == null ? null : num(a.avg_minutes),
    emailsRead: num(a.emails),
  };

  const projectedMonthlyProfit = products.reduce((s, p) => s + (p.unitsPerMonth ? profitPerUnit(p.price, p.cost, vat) * p.unitsPerMonth : 0), 0);
  const avgMarginPct = products.length ? products.reduce((s, p) => s + p.marginPct, 0) / products.length : 0;

  return {
    currency: settings.currency(),
    vatPct: vat,
    generatedAt: new Date().toISOString(),
    ...sums,
    daily: fillDays(dailyRows, today, 14),
    projectedMonthlyProfit,
    avgMarginPct,
    products,
    history,
    agent,
    insights: buildInsights({ products, agent, all: sums.all, history, fmt }),
  };
}
