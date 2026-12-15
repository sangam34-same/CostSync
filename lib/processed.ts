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
