import { randomBytes } from "node:crypto";
import { eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { settings } from "@/lib/env";
import { computeTotals, mergeLines, parseCoupons } from "@/lib/checkout";
import { escapeHtml, sendOwner } from "@/lib/telegram";
import { looksLikePromoCode } from "@/lib/promo";
import { currentUser } from "@/lib/auth-server";

export const dynamic = "force-dynamic";

// Shape sent by public/shop.html
const Order = z.object({
  customer: z.object({
    name: z.string().trim().min(2, "Enter your full name").max(100),
    email: z.string().trim().email("Enter a valid email").max(160),
    phone: z.string().trim().regex(/^[+\d][\d\s()-]{6,20}$/, "Enter a valid phone number"),
    address: z.string().trim().min(5, "Enter a delivery address").max(400),
  }),
  lines: z
    .array(
      z.object({
        sku: z.string().trim().min(1).max(64),
        qty: z.coerce.number().int().min(1).max(500),
        listPrice: z.coerce.number().optional(),
      }),
    )
    .min(1, "Your cart is empty")
    .max(50),
  payment: z.enum(["cod", "bank"]),
  coupon: z.string().trim().max(40).optional().default(""),
  note: z.string().max(500).optional(),
});

const fail = (error: string, status = 400) => Response.json({ ok: false, error }, { status });

export async function POST(req: Request) {
  if (rateLimited(req, 10)) return tooMany();
  // Orders need a signed-in (email-verified) account. The order is tied to that account's email.
  const user = await currentUser();
  if (!user) return fail("Please log in or sign up to place an order.", 401);
  const parsed = Order.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Invalid order");
  const { payment } = parsed.data;
  const customer = { ...parsed.data.customer, email: user.email };
  const lines = mergeLines(parsed.data.lines);

  let couponPct: number | undefined;
  const couponCode = parsed.data.coupon.toUpperCase();
  // A one-time offer code (XMAS-7KQ4P) is claimed in the same statement as the order below.
  let oneTimeCode: string | null = null;
  if (couponCode) {
    couponPct = parseCoupons(settings.coupons()).get(couponCode);
    if (!couponPct && looksLikePromoCode(couponCode)) {
      const [pc] = await db()
        .select({ pct: schema.promoCodes.pct, usedAt: schema.promoCodes.usedAt, expiresAt: schema.promoCodes.expiresAt })
        .from(schema.promoCodes)
        .where(eq(schema.promoCodes.code, couponCode));
      if (pc?.usedAt) return fail("That code has already been used. Codes work once.");
      if (pc && pc.expiresAt.getTime() <= Date.now()) return fail("That code has expired.");
      if (pc) {
        couponPct = pc.pct;
        oneTimeCode = couponCode;
      }
    }
    if (!couponPct) return fail("That coupon code is not valid.");
  }

  // Prices come from the database, never from the browser.
  const rows = await db()
    .select({ sku: schema.products.sku, name: schema.products.name, price: schema.products.price, stock: schema.products.stock, cost: schema.products.cost })
    .from(schema.products)
    .where(inArray(schema.products.sku, lines.map((l) => l.sku)));
  const bySku = new Map(rows.map((r) => [r.sku, r]));

  for (const l of lines) {
    const p = bySku.get(l.sku);
    if (!p) return fail("A product in your cart is no longer sold. Remove it and try again.", 409);
    if (p.stock < l.qty) return fail(`Only ${p.stock} of ${p.name} left. Lower the quantity and try again.`, 409);
    if (l.listPrice !== undefined && Math.abs(l.listPrice - p.price) > 0.005) {
      return fail(`The price of ${p.name} just changed to ${p.price.toFixed(2)}. Check your cart and place the order again.`, 409);
    }
  }

  const totals = computeTotals(
    lines.map((l) => ({ sku: l.sku, name: bySku.get(l.sku)!.name, qty: l.qty, unitPrice: bySku.get(l.sku)!.price })),
    { couponPct, freeDeliveryOver: settings.freeDeliveryOver(), deliveryFee: settings.deliveryFee() },
  );
  const id = "GV-" + Date.now().toString(36).toUpperCase().slice(-5) + randomBytes(2).toString("hex").toUpperCase();
  const linesJson = JSON.stringify(totals.lines.map((l) => ({ sku: l.sku, name: l.name, qty: l.qty, price: l.unitPrice, discount_pct: l.discountPct, cost: bySku.get(l.sku)!.cost })));

  // One statement: take stock for every line only if stock and price are unchanged, then save the
  // order and its lines. If any line fails, the last SELECT divides by zero, which aborts the whole
  // statement, so stock and order are never half-written.
  try {
    await db().execute(sql`
      WITH req AS (
        SELECT * FROM jsonb_to_recordset(${linesJson}::jsonb) AS r(sku text, name text, qty int, price float8, discount_pct float8, cost float8)
      ), upd AS (
        UPDATE products p SET stock = p.stock - req.qty, updated_at = now()
          FROM req
         WHERE p.sku = req.sku AND p.stock >= req.qty AND abs(p.price - req.price) < 0.005
        RETURNING p.sku
      ), ord AS (
        INSERT INTO orders (id, customer_name, email, phone, address, payment, coupon, subtotal, discount, coupon_discount, shipping, total)
        VALUES (${id}, ${customer.name}, ${customer.email}, ${customer.phone}, ${customer.address}, ${payment},
                ${couponCode || null}, ${totals.sub}, ${totals.discount}, ${totals.coupon}, ${totals.ship}, ${totals.total})
        RETURNING id
      ), lns AS (
        INSERT INTO order_lines (order_id, sku, name, qty, unit_price, discount_pct, unit_cost)
        SELECT ${id}, sku, name, qty, price, discount_pct, cost FROM req
      ), pc AS (
        -- one-time code: claimed only if still unused and not expired
        UPDATE promo_codes SET used_at = now(), order_id = ${id}
         WHERE code = ${oneTimeCode} AND used_at IS NULL AND expires_at > now()
        RETURNING code
      )
      SELECT 1 / (CASE WHEN (SELECT count(*) FROM upd) = (SELECT count(*) FROM req)
                        AND (${oneTimeCode}::text IS NULL OR (SELECT count(*) FROM pc) = 1)
                       THEN 1 ELSE 0 END) AS ok
    `);
  } catch (e) {
    if (String((e as { code?: string }).code ?? e).includes("22012") || String(e).includes("division by zero")) {
      return fail(
        oneTimeCode
          ? "Your code was just used or expired, or stock or a price changed. Check your cart and try again."
          : "Stock or a price changed while you were ordering. Check your cart and try again.",
        409,
      );
    }
    throw e;
  }

  await audit("order_placed", "customer", { order_id: id, total: totals.total, lines: lines.length });
  const cur = settings.currency();
  await sendOwner(
    [
      `🛒 <b>New order ${id}</b>`,
      ...totals.lines.map((l) => `  • ${l.qty} × ${escapeHtml(l.name)} @ ${cur} ${l.unitPrice.toFixed(2)}${l.discountPct ? ` (−${l.discountPct}%)` : ""}`),
      `Total: <b>${cur} ${totals.total.toFixed(2)}</b> (${payment === "cod" ? "cash on delivery" : "bank transfer"})`,
      `Customer: ${escapeHtml(customer.name)}, ${escapeHtml(customer.phone)}`,
    ].join("\n"),
  ).catch((e) => console.error("order notification failed", e));

  return Response.json({
    ok: true,
    id,
    total: totals.total,
    totals: { sub: totals.sub, discount: totals.discount, coupon: totals.coupon, ship: totals.ship, total: totals.total },
  });
}
