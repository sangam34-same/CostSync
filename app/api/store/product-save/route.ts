import { z } from "zod";
import { db, schema } from "@/lib/db";
import { isOwner, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const Product = z.object({
  sku: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._-]+$/, "letters, digits, . _ - only"),
  name: z.string().trim().min(1).max(200),
  category: z.string().trim().max(80).default("General"),
  cost: z.coerce.number().positive(),
  price: z.coerce.number().positive(),
  stock: z.coerce.number().int().min(0).default(0),
  minMarginPct: z.coerce.number().min(0).max(95).default(20),
  imageUrl: z.string().url().max(500).nullish().or(z.literal("").transform(() => null)),
  description: z.string().max(2000).nullish(),
  offerLabel: z.string().max(40).nullish(),
});

/** Owner only: add or update a product. */
export async function POST(req: Request) {
  if (!isOwner(req)) return unauthorized();
  const parsed = Product.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") }, { status: 400 });
  }
  const v = { ...parsed.data, imageUrl: parsed.data.imageUrl ?? null, updatedAt: new Date() };
  const [row] = await db()
    .insert(schema.products)
    .values(v)
    .onConflictDoUpdate({ target: schema.products.sku, set: v })
    .returning();
  await audit("product_saved", "owner", { name: row.name, price: row.price }, row.sku);
  return Response.json({ ok: true, product: row });
}
