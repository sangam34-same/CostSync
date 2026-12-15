import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { isOwner, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { settings } from "@/lib/env";

export const dynamic = "force-dynamic";

const optNum = (min: number, max = Number.MAX_SAFE_INTEGER) =>
  z.preprocess((v) => (v === "" || v === null || v === undefined ? undefined : Number(v)), z.number().min(min).max(max).optional());
const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" ? v.trim() : v), z.string().max(max).optional());

// Shape sent by the "Add or update a product" form in public/shop.html (and the /owner panel).
const Body = z.object({
  ownerKey: z.string().optional(),
  sku: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9._-]+$/, "Product code: letters, digits, . _ - only"),
  name: optText(200),
  category: optText(80),
  price: optNum(0.01),
  cost: optNum(0.01),
  stock: optNum(0),
  minMargin: optNum(0, 89),
  minMarginPct: optNum(0, 89),
  unitsPerMonth: optNum(0),
  supplierDomain: z.preprocess(
    (v) => (typeof v === "string" ? v.trim().toLowerCase().replace(/^.*@/, "") : v),
    z.string().regex(/^$|^[a-z0-9.-]+\.[a-z]{2,}$/, "Supplier email domain looks wrong, e.g. alnoortrading.ae").optional(),
  ),
  competitorPrices: optText(300),
  imageUrl: z.preprocess((v) => (v === "" ? null : v), z.string().max(500).regex(/^(https?:\/\/|\/)/, "Photo link must start with https:// or /").nullish()),
  description: optText(2000),
  offerLabel: optText(40),
});

const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

/** Owner only: add a product, or update only the fields given for an existing one. */
export async function POST(req: Request) {
  const raw = await req.json().catch(() => null);
  if (!isOwner(req, raw?.ownerKey)) return Response.json({ ok: false, error: "Wrong owner key." }, { status: 401 });
  const parsed = Body.safeParse(raw);
  if (!parsed.success) return fail(parsed.error.issues.map((i) => i.message).join("; "));
  const b = parsed.data;

  const [existing] = await db().select().from(schema.products).where(eq(schema.products.sku, b.sku));
  const patch: Partial<typeof schema.products.$inferInsert> = {};
  if (b.name) patch.name = b.name;
  if (b.category) patch.category = b.category;
  if (b.price !== undefined) patch.price = b.price;
  if (b.cost !== undefined) patch.cost = b.cost;
  if (b.stock !== undefined) patch.stock = Math.floor(b.stock);
  const margin = b.minMarginPct ?? b.minMargin;
  if (margin !== undefined) patch.minMarginPct = margin;
  if (b.unitsPerMonth !== undefined) patch.unitsPerMonth = Math.floor(b.unitsPerMonth);
  if (b.supplierDomain !== undefined) patch.supplierDomain = b.supplierDomain || null;
  if (b.imageUrl !== undefined) patch.imageUrl = b.imageUrl;
  if (b.description) patch.description = b.description;
  // The form sends offerLabel "" on purpose to remove an offer.
  if (b.offerLabel !== undefined) patch.offerLabel = b.offerLabel || null;

  let row;
  if (existing) {
    if (Object.keys(patch).length === 0 && !b.competitorPrices) return fail("Nothing to update. Fill at least one field.");
    [row] = await db()
      .update(schema.products)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.products.sku, b.sku))
      .returning();
  } else {
    if (!patch.name || patch.price === undefined || patch.cost === undefined) {
      return fail("A new product needs a name, shop price and supplier cost.");
    }
    [row] = await db()
      .insert(schema.products)
      .values({ ...patch, sku: b.sku, name: patch.name, price: patch.price, cost: patch.cost })
      .returning();
  }

  // "610, 640, 599" -> stored competitor prices, used when live search has nothing.
  if (b.competitorPrices) {
    const prices = b.competitorPrices
      .split(/[,;\s]+/)
      .map(Number)
      .filter((n) => Number.isFinite(n) && n > 0)
      .slice(0, 10);
    if (prices.length) {
      await db().delete(schema.competitorPrices).where(eq(schema.competitorPrices.sku, b.sku));
      await db()
        .insert(schema.competitorPrices)
        .values(prices.map((price, i) => ({ sku: b.sku, seller: `Competitor ${i + 1}`, price, currency: settings.currency() })));
    }
  }

  await audit(existing ? "product_updated" : "product_added", "owner", { fields: Object.keys(patch) }, row.sku);
  return Response.json({ ok: true, updated: !!existing, sku: row.sku, product: { sku: row.sku, name: row.name, price: row.price } });
}
