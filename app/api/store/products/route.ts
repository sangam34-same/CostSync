import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { settings } from "@/lib/env";

export const dynamic = "force-dynamic";

/**
 * Public catalogue for public/shop.html. Never returns cost, margin or supplier.
 * previousPrice/changedAt come from the latest approved change, for the "Price updated" tag. When the
 * price was edited by hand after that change, the old "was" price no longer applies and is left out.
 */
export async function GET(req: Request) {
  if (rateLimited(req, 120)) return tooMany();
  const res = await db().execute(sql`
    SELECT p.sku, p.name, p.category, p.price, p.stock, p.image_url, p.description, p.offer_label,
           h.old_price AS previous_price, h.changed_at
      FROM products p
      LEFT JOIN LATERAL (
        SELECT old_price, new_price, changed_at FROM price_history
         WHERE sku = p.sku ORDER BY changed_at DESC LIMIT 1
      ) h ON abs(h.new_price - p.price) < 0.005
     ORDER BY p.sku
  `);
  const products = (res.rows as Record<string, unknown>[]).map((r) => ({
    sku: r.sku,
    name: r.name,
    category: r.category,
    price: Number(r.price),
    previousPrice: r.previous_price == null ? Number(r.price) : Number(r.previous_price),
    changedAt: r.changed_at ?? "",
    stock: Number(r.stock),
    imageUrl: r.image_url ?? null,
    description: r.description ?? null,
    offer: r.offer_label ?? "",
  }));
  return Response.json({ currency: settings.currency(), products }, { headers: { "cache-control": "no-store" } });
}
