import { sql } from "drizzle-orm";
import { db, schema } from "./db";
import { SEED_PRODUCTS } from "./seed-data";

/**
 * Wipes demo data (proposals, history, orders, activity log, offer codes) and reloads the sample
 * catalogue, so the Impact page starts from zero. Used by the seed script and /api/owner/reset.
 *
 * Kept on purpose:
 *  - Gmail "already handled" markers, so old test emails are not read again and turned into
 *    duplicate cards (only Telegram/WhatsApp markers are cleared);
 *  - login accounts and seller approvals.
 */
export async function resetDemoData() {
  await db().execute(sql`
    TRUNCATE products, pending_changes, price_history, competitor_prices, orders, order_lines, audit_log, promo_codes
    RESTART IDENTITY
  `);
  await db().execute(sql`DELETE FROM processed_messages WHERE source <> 'gmail'`);
  await db().insert(schema.products).values(SEED_PRODUCTS);
  return SEED_PRODUCTS.length;
}
