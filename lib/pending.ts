/** Create, approve, reject and expire pending price changes. */
import { randomBytes } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { audit } from "./audit";
import { settings } from "./env";
import { editCard, escapeHtml } from "./telegram";
import type { PendingChange } from "./schema";

export function newKey(): string {
  // 8 url-safe chars; fits easily in Telegram's 64-byte callback_data
  return randomBytes(6).toString("base64url");
}

/** Marks older pending rows for this SKU as expired so an old cost never wins over a newer one. */
async function supersede(sku: string) {
  const old = await db()
    .update(schema.pendingChanges)
    .set({ status: "expired", decidedAt: new Date() })
    .where(and(eq(schema.pendingChanges.sku, sku), eq(schema.pendingChanges.status, "pending")))
    .returning();
  for (const row of old) {
    if (row.telegramMessageId) await editCard(row.telegramMessageId, `⏱ Replaced by a newer cost for ${escapeHtml(sku)}.`);
    await audit("pending_superseded", "system", { pending_id: row.id }, sku);
  }
}

export async function createPending(
  values: Omit<typeof schema.pendingChanges.$inferInsert, "id" | "status" | "createdAt" | "decidedAt">,
): Promise<PendingChange> {
  await supersede(values.sku);
  const [row] = await db()
    .insert(schema.pendingChanges)
    .values({ ...values, id: newKey(), status: "pending" })
    .returning();
  await audit("pending_created", "agent", { pending_id: row.id, proposed_price: row.proposedPrice, source: row.source }, row.sku);
  return row;
}

export async function setTelegramMessage(id: string, messageId: number) {
  await db().update(schema.pendingChanges).set({ telegramMessageId: messageId }).where(eq(schema.pendingChanges.id, id));
}

export type DecisionResult =
  | { ok: true; row: PendingChange & { productName: string | null } }
  | { ok: false; reason: "not_found" | "already_decided" | "expired"; status?: string; row?: PendingChange };

async function whyNot(key: string): Promise<DecisionResult> {
  const [row] = await db().select().from(schema.pendingChanges).where(eq(schema.pendingChanges.id, key));
  if (!row) return { ok: false, reason: "not_found" };
  if (row.status === "pending") return { ok: false, reason: "expired", status: "expired", row };
  return { ok: false, reason: "already_decided", status: row.status, row };
}

/**
 * Approves in ONE SQL statement: claim the pending row (only if still pending and not
 * too old), update the product, write price history and the audit row. A second tap
 * finds status <> 'pending' and changes nothing.
 */
export async function approve(key: string, actor: string): Promise<DecisionResult> {
  const hours = Math.round(settings.pendingExpiryHours());
  const result = await db().execute(sql`
    WITH claimed AS (
      UPDATE pending_changes
         SET status = 'approved', decided_at = now()
       WHERE id = ${key}
         AND status = 'pending'
         AND created_at > now() - make_interval(hours => ${hours}::int)
      RETURNING *
    ), upd AS (
      UPDATE products p
         SET price = c.proposed_price, cost = c.new_cost, offer_label = c.offer_label, updated_at = now()
        FROM claimed c
       WHERE p.sku = c.sku
      RETURNING p.sku, p.name
    ), hist AS (
      INSERT INTO price_history (sku, old_price, new_price, approved_by)
      SELECT sku, old_price, proposed_price, ${actor} FROM claimed
    ), aud AS (
      INSERT INTO audit_log (event, sku, details, actor)
      SELECT 'price_approved', sku,
             jsonb_build_object('pending_id', id, 'old_price', old_price, 'new_price', proposed_price, 'new_cost', new_cost),
             ${actor}
        FROM claimed
    )
    SELECT c.id, c.sku, c.old_cost, c.new_cost, c.old_price, c.proposed_price, c.offer_label, c.market,
           c.source, c.supplier, c.quote, c.status, c.telegram_message_id, c.created_at, c.decided_at, u.name AS product_name
      FROM claimed c LEFT JOIN upd u ON u.sku = c.sku
  `);
  const r = result.rows[0] as Record<string, unknown> | undefined;
  if (!r) return whyNot(key);
  return {
    ok: true,
    row: {
      id: String(r.id),
      sku: String(r.sku),
      oldCost: Number(r.old_cost),
      newCost: Number(r.new_cost),
      oldPrice: Number(r.old_price),
      proposedPrice: Number(r.proposed_price),
      offerLabel: (r.offer_label as string | null) ?? null,
      market: r.market ?? null,
      source: String(r.source),
      supplier: (r.supplier as string | null) ?? null,
      quote: (r.quote as string | null) ?? null,
      status: "approved",
      telegramMessageId: r.telegram_message_id == null ? null : Number(r.telegram_message_id),
      createdAt: new Date(r.created_at as string),
      decidedAt: new Date(r.decided_at as string),
      productName: (r.product_name as string | null) ?? null,
    },
  };
}

export async function reject(key: string, actor: string): Promise<DecisionResult> {
  const [row] = await db()
    .update(schema.pendingChanges)
    .set({ status: "rejected", decidedAt: new Date() })
    .where(and(eq(schema.pendingChanges.id, key), eq(schema.pendingChanges.status, "pending")))
    .returning();
  if (!row) return whyNot(key);
  await audit("price_rejected", actor, { pending_id: key, proposed_price: row.proposedPrice }, row.sku);
  return { ok: true, row: { ...row, productName: null } };
}

/** Marks pending rows older than the expiry window as expired and edits their cards. */
export async function expireOld(): Promise<number> {
  const cutoff = new Date(Date.now() - settings.pendingExpiryHours() * 3600_000);
  const rows = await db()
    .update(schema.pendingChanges)
    .set({ status: "expired", decidedAt: new Date() })
    .where(and(eq(schema.pendingChanges.status, "pending"), lt(schema.pendingChanges.createdAt, cutoff)))
    .returning();
  for (const row of rows) {
    if (row.telegramMessageId) {
      await editCard(row.telegramMessageId, `⏱ Expired: proposal for ${escapeHtml(row.sku)} was not decided within ${settings.pendingExpiryHours()} hours. Nothing changed.`);
    }
    await audit("pending_expired", "system", { pending_id: row.id }, row.sku);
  }
  return rows.length;
}
