/** Create, approve, reject and expire pending price changes. */
import { randomBytes } from "node:crypto";
import { and, eq, lt, sql } from "drizzle-orm";
import { db, schema } from "./db";
import { audit } from "./audit";
import { settings } from "./env";
import { editCard, escapeHtml } from "./telegram";
import { editCopies } from "./judges";
import type { PendingChange } from "./schema";
import { isDecision, type Decision } from "./decisions";

/** When a change was first proposed. created_at of pending_changes (alias c) moves with every reminder (lib/remind.ts). */
export const startedAt = sql`coalesce((SELECT min(a0.ts) FROM audit_log a0 WHERE a0.event = 'pending_created' AND a0.details->>'pending_id' = c.id), c.created_at)`;

export function newKey(): string {
  // 8 url-safe chars; fits easily in Telegram's 64-byte callback_data
  return randomBytes(6).toString("base64url");
}

/** Marks older pending rows for this SKU as expired so an old cost never wins over a newer one. */
export async function supersede(sku: string, note = `⏱ Replaced by a newer cost for ${escapeHtml(sku)}.`) {
  const old = await db()
    .update(schema.pendingChanges)
    .set({ status: "expired", decidedAt: new Date() })
    .where(and(eq(schema.pendingChanges.sku, sku), eq(schema.pendingChanges.status, "pending")))
    .returning();
  for (const row of old) {
    if (row.telegramMessageId) await editCard(row.telegramMessageId, note);
    await editCopies(row.id, note);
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
 * Applies the owner's choice (pass, split or absorb) in ONE SQL statement: claim the pending row
 * (only if still pending and not too old), set the product's cost and the chosen price, write
 * price history (only when the price really changes) and the audit row. A second tap finds
 * status <> 'pending' and changes nothing.
 */
export async function approve(key: string, actor: string, decision: Decision = "pass"): Promise<DecisionResult> {
  if (!isDecision(decision)) return { ok: false, reason: "not_found" };
  const hours = Math.round(settings.pendingExpiryHours());
  const result = await db().execute(sql`
    WITH claimed AS (
      UPDATE pending_changes
         SET status = 'approved',
             decision = ${decision}::text,
             final_price = coalesce((options -> ${decision}::text ->> 'price')::float8,
                                    CASE WHEN ${decision}::text = 'absorb' THEN old_price ELSE proposed_price END),
             decided_at = now()
       WHERE id = ${key}
         AND status = 'pending'
         AND (${decision}::text <> 'market' OR options -> 'market' IS NOT NULL)
         AND created_at > now() - make_interval(hours => ${hours}::int)
      RETURNING *
    ), upd AS (
      UPDATE products p
         SET price = c.final_price,
             cost = c.new_cost,
             offer_label = CASE WHEN c.options IS NULL THEN c.offer_label ELSE c.options -> ${decision}::text ->> 'label' END,
             updated_at = now()
        FROM claimed c
       WHERE p.sku = c.sku
      RETURNING p.sku
    ), hist AS (
      INSERT INTO price_history (sku, old_price, new_price, approved_by)
      SELECT sku, old_price, final_price, ${actor} FROM claimed WHERE abs(final_price - old_price) >= 0.005
    ), aud AS (
      INSERT INTO audit_log (event, sku, details, actor)
      SELECT 'price_' || ${decision}::text, sku,
             jsonb_build_object('pending_id', id, 'decision', ${decision}::text, 'old_price', old_price,
                                'new_price', final_price, 'new_cost', new_cost),
             ${actor}
        FROM claimed
    )
    SELECT c.id FROM claimed c
  `);
  if (!result.rows[0]) return whyNot(key);
  return withName(key);
}

async function withName(key: string): Promise<DecisionResult> {
  const [r] = await db()
    .select({ row: schema.pendingChanges, name: schema.products.name })
    .from(schema.pendingChanges)
    .leftJoin(schema.products, eq(schema.products.sku, schema.pendingChanges.sku))
    .where(eq(schema.pendingChanges.id, key));
  return { ok: true, row: { ...r.row, productName: r.name ?? null } };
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
    await editCopies(row.id, `⏱ Expired: proposal for ${escapeHtml(row.sku)} was not decided in time. Nothing changed.`);
    await audit("pending_expired", "system", { pending_id: row.id }, row.sku);
  }
  return rows.length;
}
