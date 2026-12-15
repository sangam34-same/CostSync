import { asc } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { settings } from "@/lib/env";

export const dynamic = "force-dynamic";

/** Public catalogue. Never returns cost or margin. */
export async function GET(req: Request) {
  if (rateLimited(req, 120)) return tooMany();
  const p = schema.products;
  const rows = await db()
    .select({
      sku: p.sku,
      name: p.name,
      category: p.category,
      price: p.price,
      stock: p.stock,
      imageUrl: p.imageUrl,
      description: p.description,
      offerLabel: p.offerLabel,
      updatedAt: p.updatedAt,
    })
    .from(p)
    .orderBy(asc(p.category), asc(p.name));
  return Response.json(
    { currency: settings.currency(), products: rows },
    { headers: { "cache-control": "no-store" } },
  );
}
