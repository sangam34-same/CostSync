import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * Public price history for the shop's Owner view.
 *  - decisions: owner decisions on price proposals (approved or rejected), newest first
 *  - history:   applied price changes; ?sku=... for one product
 * Prices only: no cost, margin or quoted supplier text.
 */
export async function GET(req: Request) {
  if (rateLimited(req, 120)) return tooMany();
  const sku = new URL(req.url).searchParams.get("sku");

  const [decisions, history] = await Promise.all([
    db().execute(sql`
      SELECT c.decided_at, c.status, c.source, c.supplier, c.old_price, c.proposed_price, coalesce(p.name, c.sku) AS product
        FROM pending_changes c LEFT JOIN products p ON p.sku = c.sku
       WHERE c.status IN ('approved', 'rejected') ${sku ? sql`AND c.sku = ${sku}` : sql``}
       ORDER BY c.decided_at DESC LIMIT 100
    `),
    db().execute(sql`
      SELECT sku, old_price, new_price, changed_at FROM price_history
       ${sku ? sql`WHERE sku = ${sku}` : sql``}
       ORDER BY changed_at DESC LIMIT 200
    `),
  ]);

  return Response.json(
    {
      decisions: (decisions.rows as Record<string, unknown>[]).map((r) => ({
        at: r.decided_at,
        product: r.product,
        supplier: r.supplier ?? "",
        channel: r.source,
        decision: r.status === "approved" ? "approved" : "reject",
        oldPrice: Number(r.old_price),
        newPrice: Number(r.proposed_price),
      })),
      history: (history.rows as Record<string, unknown>[]).map((r) => ({
        sku: r.sku,
        oldPrice: Number(r.old_price),
        newPrice: Number(r.new_price),
        changedAt: r.changed_at,
      })),
    },
    { headers: { "cache-control": "no-store" } },
  );
}
