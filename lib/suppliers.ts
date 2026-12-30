/**
 * Cheaper supplier finder. Every price a supplier sends is remembered (audit event 'supplier_price';
 * older ones come from the proposals). The owner sees who charged less only when they ask (lib/ask.ts);
 * approval cards never suggest a supplier.
 */
import { sql } from "drizzle-orm";
import { db } from "./db";

export type SupplierPrice = { sku: string; supplier: string; cost: number; ms: number };
export type CheaperSupplier = { supplier: string; cost: number; ms: number };

/** Prices older than this say little about today. */
const LOOK_BACK_DAYS = 180;
/** A smaller difference is not worth changing supplier for. */
const MIN_SAVING_PCT = 1;

/** "Acme Audio Ltd." and "ACME Audio" are the same company. */
export const supplierKey = (name: string) =>
  name.toLowerCase().replace(/[.,]/g, "").replace(/\b(ltd|limited|llc|inc|co|company|gmbh|plc|pvt|fze|corp)\b/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** The newest price of each supplier for each product. */
export function latestPrices(rows: SupplierPrice[]): SupplierPrice[] {
  const by = new Map<string, SupplierPrice>();
  for (const r of rows) {
    if (!supplierKey(r.supplier) || !(r.cost > 0)) continue;
    const key = `${r.sku}|${supplierKey(r.supplier)}`;
    const known = by.get(key);
    if (!known || r.ms > known.ms) by.set(key, r);
  }
  return [...by.values()];
}

/** The cheapest supplier clearly below `cost`, leaving out the one that sent this bill. */
export function cheaperThan(rows: SupplierPrice[], sku: string, cost: number, notSupplier?: string | null): CheaperSupplier | null {
  const skip = notSupplier ? supplierKey(notSupplier) : null;
  const best = latestPrices(rows)
    .filter((r) => r.sku === sku && supplierKey(r.supplier) !== skip && r.cost <= cost * (1 - MIN_SAVING_PCT / 100))
    .sort((a, b) => a.cost - b.cost)[0];
  return best ? { supplier: best.supplier, cost: best.cost, ms: best.ms } : null;
}

export async function loadSupplierPrices(): Promise<SupplierPrice[]> {
  const res = await db().execute(sql`
    SELECT sku, supplier, new_cost::float8 AS cost, (extract(epoch FROM created_at) * 1000)::float8 AS ms
      FROM pending_changes
     WHERE supplier IS NOT NULL AND created_at > now() - make_interval(days => ${LOOK_BACK_DAYS}::int)
    UNION ALL
    SELECT sku, details->>'supplier', (details->>'cost')::float8, (extract(epoch FROM ts) * 1000)::float8
      FROM audit_log
     WHERE event = 'supplier_price' AND sku IS NOT NULL AND details->>'supplier' IS NOT NULL
       AND ts > now() - make_interval(days => ${LOOK_BACK_DAYS}::int)
  `);
  return (res.rows as Record<string, unknown>[]).map((r) => ({ sku: String(r.sku), supplier: String(r.supplier), cost: Number(r.cost), ms: Number(r.ms) }));
}

export const shortDate = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
