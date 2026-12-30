import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";

export const dynamic = "force-dynamic";

/**
 * A short stamp that changes whenever any product changes. Open shop pages ask for it every two
 * seconds and load the full catalogue only when it is different, so a new price shows almost at once.
 */
export async function GET(req: Request) {
  if (rateLimited(req, 600, 60_000, "version")) return tooMany();
  const res = await db().execute(sql`SELECT count(*)::int AS n, extract(epoch FROM max(updated_at))::text AS t FROM products`);
  const r = res.rows[0] as { n: number; t: string | null };
  return Response.json({ v: `${r.n}-${r.t ?? 0}` }, { headers: { "cache-control": "no-store" } });
}
