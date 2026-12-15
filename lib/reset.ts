import { sql } from "drizzle-orm";
import { db, schema } from "./db";
import { SEED_PRODUCTS } from "./seed-data";

/** Wipes demo data and loads the sample catalogue. Used by the seed script and /api/owner/reset. */
export async function resetDemoData() {
  await db().execute(sql`
    TRUNCATE products, pending_changes, price_history, competitor_prices, orders, order_lines, processed_messages
    RESTART IDENTITY
  `);
  await db().insert(schema.products).values(SEED_PRODUCTS);
  return SEED_PRODUCTS.length;
}
