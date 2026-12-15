import { db, schema } from "./db";

export async function audit(
  event: string,
  actor: string,
  details?: Record<string, unknown>,
  sku?: string | null,
) {
  try {
    await db().insert(schema.auditLog).values({ event, actor, details: details ?? null, sku: sku ?? null });
  } catch (err) {
    // The audit log must never break the main flow.
    console.error("audit write failed", event, err);
  }
}
