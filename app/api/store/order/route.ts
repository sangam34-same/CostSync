import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

const Order = z.object({
  sku: z.string().trim().min(1).max(64),
  qty: z.coerce.number().int().min(1).max(20),
  customerName: z.string().trim().min(1).max(100),
  contact: z.string().trim().min(3).max(120),
});

export async function POST(req: Request) {
  if (rateLimited(req, 10)) return tooMany();
  const parsed = Order.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid order" }, { status: 400 });
  const { sku, qty, customerName, contact } = parsed.data;

  // One statement: take stock only if enough is left, and record the order at the current price.
  const res = await db().execute(sql`
    WITH taken AS (
      UPDATE products SET stock = stock - ${qty}, updated_at = now()
       WHERE sku = ${sku} AND stock >= ${qty}
      RETURNING sku, price
    )
    INSERT INTO orders (sku, qty, customer_name, contact, unit_price)
    SELECT sku, ${qty}, ${customerName}, ${contact}, price FROM taken
    RETURNING id, unit_price
  `);
  const row = res.rows[0] as { id: number; unit_price: number } | undefined;
  if (!row) return Response.json({ error: "out of stock or unknown product" }, { status: 409 });

  await audit("order_placed", "customer", { order_id: row.id, qty }, sku);
  return Response.json({ ok: true, orderId: row.id, unitPrice: Number(row.unit_price), total: Number(row.unit_price) * qty });
}
