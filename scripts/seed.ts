/**
 * Loads the sample catalogue into the database.
 * Run after `npm run db:push`:  npm run seed
 * WARNING: clears products, pending changes, history, orders and competitor prices first.
 * The audit log is kept.
 */
import { config } from "dotenv";
config({ path: ".env.local" });
config();

async function main() {
  const { resetDemoData } = await import("../lib/reset");
  const n = await resetDemoData();
  console.log(`Seeded ${n} products.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
