import { sql } from "drizzle-orm";
import { db } from "./db";

/** Messages pasted on the website in the last 24 hours, counted in the database so every server sees the same number. */
export async function pastedToday(): Promise<number> {
  const r = await db().execute(sql`SELECT count(*)::int AS n FROM audit_log WHERE event = 'extracted' AND details->>'source' = 'pasted email' AND ts > now() - interval '24 hours'`);
  return Number((r.rows[0] as { n: number } | undefined)?.n ?? 0);
}
