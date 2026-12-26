import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { isOwnerRequest, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { settings } from "@/lib/env";
import { escapeHtml, notifyPriceChanged } from "@/lib/telegram";
import { priceGuard } from "@/lib/decisions";
import { lowestStoredPrice } from "@/lib/market";
import { supersede } from "@/lib/pending";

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
  imageUrl: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(500).regex(/^(https?:\/\/|\/)/, "Photo link must start with https:// or /").nullish()),
  description: optText(2000),
  offerLabel: optText(40),
});

const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

/** Owner only: add a product, or update only the fields given for an existing one. */
export async function POST(req: Request) {
  const raw = await req.json().catch(() => null);
  if (!(await isOwnerRequest(req, raw?.ownerKey))) return Response.json({ ok: false, error: "Please log in with the owner account." }, { status: 401 });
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

  // "610, 640, 599" -> competitor prices sent with this save, used by the check below and stored after.
  const newCompetitorPrices = (b.competitorPrices ?? "")
    .split(/[,;\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .slice(0, 10);

  // Price rules, the same ones the agent uses: keep the minimum margin, and stay under the
  // lowest competitor whenever that margin allows it. Checked whenever price, cost or margin changes.
  if (patch.price !== undefined || patch.cost !== undefined || patch.minMarginPct !== undefined) {
    const price = patch.price ?? existing?.price;
    const cost = patch.cost ?? existing?.cost;
    const minMargin = patch.minMarginPct ?? existing?.minMarginPct ?? 20;
    if (price !== undefined && cost !== undefined) {
      const lowest = newCompetitorPrices.length ? Math.min(...newCompetitorPrices) : await lowestStoredPrice(b.sku, price);
      const g = priceGuard({ cost, vatPct: settings.vatPct(), minMarginPct: minMargin, ending: settings.priceEnding(), lowestMarket: lowest });
      const cur = settings.currency();
      if (price < g.floor) {
        return fail(
          `Price ${price.toFixed(2)} is below your ${minMargin}% minimum margin on cost ${cost.toFixed(2)}. ` +
            `Lowest allowed price: ${cur} ${g.floor.toFixed(2)}.`,
        );
      }
      if (g.canBeatMarket && g.cap != null && price > g.cap) {
        return fail(
          `Price ${price.toFixed(2)} is not under the lowest competitor (${cur} ${g.lowestMarket!.toFixed(2)}). ` +
            `Choose a price from ${cur} ${g.floor.toFixed(2)} to ${cur} ${g.cap.toFixed(2)}.`,
        );
      }
    }
  }

  let row;
  if (existing) {
    if (Object.keys(patch).length === 0 && !b.competitorPrices) return fail("Nothing to update. Fill at least one field.");
    // A new price makes an old "Price drop" style label untrue, unless a label came with this save.
    const priceMoved = patch.price !== undefined && Math.abs(patch.price - existing.price) >= 0.005;
    const costMoved = patch.cost !== undefined && Math.abs(patch.cost - existing.cost) >= 0.005;
    if (priceMoved && b.offerLabel === undefined) patch.offerLabel = null;
    [row] = await db()
      .update(schema.products)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(schema.products.sku, b.sku))
      .returning();
    // A waiting card was worked out from the old numbers: approving it would undo this edit.
    if (priceMoved || costMoved) {
      await supersede(b.sku, `⏱ ${escapeHtml(b.sku)} was edited in the owner panel, so this proposal no longer applies.`);
    }
  } else {
    if (!patch.name || patch.price === undefined || patch.cost === undefined) {
      return fail("A new product needs a name, shop price and supplier cost.");
    }
    [row] = await db()
      .insert(schema.products)
      .values({ ...patch, sku: b.sku, name: patch.name, price: patch.price, cost: patch.cost })
      .returning();
  }

  // Stored competitor prices, used when live search has nothing.
  if (b.competitorPrices) {
    const prices = newCompetitorPrices;
    if (prices.length) {
      await db().delete(schema.competitorPrices).where(eq(schema.competitorPrices.sku, b.sku));
      await db()
        .insert(schema.competitorPrices)
        .values(prices.map((price, i) => ({ sku: b.sku, seller: `Competitor ${i + 1}`, price, currency: settings.currency() })));
    }
  }

  await audit(existing ? "product_updated" : "product_added", "owner", { fields: Object.keys(patch) }, row.sku);
  if (existing) await notifyPriceChanged(row.name, existing.price, row.price);
  return Response.json({ ok: true, updated: !!existing, sku: row.sku, product: { sku: row.sku, name: row.name, price: row.price } });
}
