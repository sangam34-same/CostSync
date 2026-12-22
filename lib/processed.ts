import { and, eq } from "drizzle-orm";
import { db, schema } from "./db";

/**
 * Records that a message was handled. Returns true the first time, false if it was
 * already handled, so the same Gmail or Telegram message is never processed twice.
 */
export async function claimMessage(source: string, externalId: string): Promise<boolean> {
  const rows = await db()
    .insert(schema.processedMessages)
    .values({ source, externalId })
    .onConflictDoNothing()
    .returning({ id: schema.processedMessages.externalId });
  return rows.length > 0;
}

/** Undoes a claim when the message could not even be fetched, so the next check tries again. */
export async function releaseMessage(source: string, externalId: string): Promise<void> {
  await db()
    .delete(schema.processedMessages)
    .where(and(eq(schema.processedMessages.source, source), eq(schema.processedMessages.externalId, externalId)));
}
