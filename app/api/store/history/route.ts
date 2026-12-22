import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { channelLabel } from "@/lib/impact-math";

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
      SELECT c.decided_at, c.status, c.decision, c.source, c.supplier, c.old_price, c.proposed_price, c.final_price,
             coalesce(p.name, c.sku) AS product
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
        // a label such as "Email": the raw source holds the sender's name and address
        channel: channelLabel(String(r.source ?? "")),
        // pass / split / absorb / reject: the shop's Owner view shows these as Passed on, Split, Absorbed, Rejected
        decision: r.status === "rejected" ? "reject" : (r.decision ?? "approved"),
        oldPrice: Number(r.old_price),
        // the price that was applied; for a rejection, the price that was proposed
        newPrice: Number(r.final_price ?? r.proposed_price),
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
