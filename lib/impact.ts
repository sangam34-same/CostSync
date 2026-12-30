/** Reads live numbers for the /impact page. Aggregates only: no per-product cost or margin. */
import { sql } from "drizzle-orm";
import { db } from "./db";
import { startedAt } from "./pending";
import { settings } from "./env";
import { marginPct } from "./pricing";
import { channelLabel, summarise, type DecidedChange, type ImpactSummary } from "./impact-math";

export type Impact = {
  summary: ImpactSummary;
  channels: { label: string; count: number }[];
  messagesRead: number;
  readFailures: number;
  linesDropped: number;
  linesUnmatched: number;
  products: number;
  productsBelowMinMargin: number;
  orders: number;
  revenue: number;
  since: Date | null;
  recent: { product: string; decision: string; oldPrice: number; newPrice: number; channel: string; at: Date }[];
  currency: string;
  manualMinutesPerChange: number;
};

const rows = <T>(r: { rows: unknown[] }) => r.rows as T[];

export async function loadImpact(): Promise<Impact> {
  const vatPct = settings.vatPct();
  const manualMinutesPerChange = settings.manualMinutesPerChange();

  const [changes, channelRows, auditRows, productRows, orderRows, recentRows] = await Promise.all([
    db().execute(sql`
      SELECT c.status, c.decision, c.old_cost, c.new_cost, c.old_price, c.final_price, ${startedAt} AS created_at, c.decided_at,
             p.units_per_month
        FROM pending_changes c LEFT JOIN products p ON p.sku = c.sku
    `),
    db().execute(sql`
      SELECT details->>'source' AS source, count(*)::int AS n
        FROM audit_log WHERE event = 'extracted' GROUP BY 1
    `),
    db().execute(sql`
      SELECT
        count(*) FILTER (WHERE event = 'extract_failed')::int AS read_failures,
        count(*) FILTER (WHERE event = 'line_dropped')::int AS lines_dropped,
        coalesce(sum((details->>'count')::int) FILTER (WHERE event = 'lines_unmatched'), 0)::int AS lines_unmatched
        FROM audit_log
    `),
    db().execute(sql`SELECT price, cost, min_margin_pct FROM products`),
    db().execute(sql`SELECT count(*)::int AS n, coalesce(sum(total), 0)::float8 AS revenue FROM orders`),
    db().execute(sql`
      SELECT coalesce(p.name, c.sku) AS product, c.status, c.decision, c.old_price,
             coalesce(c.final_price, c.proposed_price) AS new_price, c.source, c.decided_at
        FROM pending_changes c LEFT JOIN products p ON p.sku = c.sku
       WHERE c.status IN ('approved', 'rejected')
       ORDER BY c.decided_at DESC LIMIT 8
    `),
  ]);

  const decided: DecidedChange[] = rows<Record<string, unknown>>(changes).map((r) => ({
    status: String(r.status),
    decision: (r.decision as string | null) ?? null,
    oldCost: Number(r.old_cost),
    newCost: Number(r.new_cost),
    oldPrice: Number(r.old_price),
    finalPrice: r.final_price == null ? null : Number(r.final_price),
    unitsPerMonth: r.units_per_month == null ? null : Number(r.units_per_month),
    createdAt: new Date(r.created_at as string),
    decidedAt: r.decided_at ? new Date(r.decided_at as string) : null,
  }));

  const byChannel = new Map<string, number>();
  let messagesRead = 0;
  for (const r of rows<{ source: string | null; n: number }>(channelRows)) {
    const label = channelLabel(r.source ?? "");
    byChannel.set(label, (byChannel.get(label) ?? 0) + Number(r.n));
    messagesRead += Number(r.n);
  }

  const audit = rows<{ read_failures: number; lines_dropped: number; lines_unmatched: number }>(auditRows)[0];
  const products = rows<{ price: number; cost: number; min_margin_pct: number }>(productRows);
  const orders = rows<{ n: number; revenue: number }>(orderRows)[0];

  return {
    summary: summarise(decided, { vatPct, manualMinutesPerChange }),
    channels: [...byChannel.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
    messagesRead,
    readFailures: Number(audit?.read_failures ?? 0),
    linesDropped: Number(audit?.lines_dropped ?? 0),
    linesUnmatched: Number(audit?.lines_unmatched ?? 0),
    products: products.length,
    productsBelowMinMargin: products.filter((p) => marginPct(Number(p.price), Number(p.cost), vatPct) < Number(p.min_margin_pct) - 0.005).length,
    orders: Number(orders?.n ?? 0),
    revenue: Number(orders?.revenue ?? 0),
    since: decided.length ? new Date(Math.min(...decided.map((c) => c.createdAt.getTime()))) : null,
    recent: rows<Record<string, unknown>>(recentRows).map((r) => ({
      product: String(r.product),
      decision: r.status === "rejected" ? "reject" : String(r.decision ?? "pass"),
      oldPrice: Number(r.old_price),
      newPrice: Number(r.new_price),
      channel: channelLabel(String(r.source)),
      at: new Date(r.decided_at as string),
    })),
    currency: settings.currency(),
    manualMinutesPerChange,
  };
}
