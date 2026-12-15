import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";

export const dynamic = "force-dynamic";

/** Public price history. ?sku=... for one product. Prices only, no cost. */
export async function GET(req: Request) {
  if (rateLimited(req, 120)) return tooMany();
  const sku = new URL(req.url).searchParams.get("sku");
  const h = schema.priceHistory;
  const rows = await db()
    .select({ sku: h.sku, oldPrice: h.oldPrice, newPrice: h.newPrice, changedAt: h.changedAt })
    .from(h)
    .where(sku ? eq(h.sku, sku) : undefined)
    .orderBy(desc(h.changedAt))
    .limit(200);
  return Response.json({ history: rows }, { headers: { "cache-control": "no-store" } });
}
