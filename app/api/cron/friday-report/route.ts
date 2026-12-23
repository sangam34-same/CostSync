import { sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { isCron, isOwnerRequest, unauthorized } from "@/lib/auth";
import { settings } from "@/lib/env";
import { sendOwner } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Weekly summary to the owner on Telegram. Scheduled by vercel.json (Vercel sends Bearer CRON_SECRET). */
export async function GET(req: Request) {
  if (!isCron(req) && !(await isOwnerRequest(req))) return unauthorized();
  const res = await db().execute(sql`
    SELECT
      (SELECT count(*) FROM pending_changes WHERE created_at > now() - interval '7 days')::int                          AS proposed,
      (SELECT count(*) FROM pending_changes WHERE decision = 'pass'   AND decided_at > now() - interval '7 days')::int  AS passed,
      (SELECT count(*) FROM pending_changes WHERE decision = 'market' AND decided_at > now() - interval '7 days')::int  AS market,
      (SELECT count(*) FROM pending_changes WHERE decision = 'split'  AND decided_at > now() - interval '7 days')::int  AS split,
      (SELECT count(*) FROM pending_changes WHERE decision = 'absorb' AND decided_at > now() - interval '7 days')::int  AS absorbed,
      (SELECT count(*) FROM pending_changes WHERE status = 'rejected' AND decided_at > now() - interval '7 days')::int  AS rejected,
      (SELECT count(*) FROM pending_changes WHERE status = 'expired'  AND decided_at > now() - interval '7 days')::int  AS expired,
      (SELECT count(*) FROM pending_changes WHERE status = 'pending')::int                                              AS waiting,
      (SELECT count(*) FROM orders WHERE created_at > now() - interval '7 days')::int                                   AS orders,
      (SELECT coalesce(sum(total), 0) FROM orders WHERE created_at > now() - interval '7 days')::float                AS revenue,
      (SELECT count(*) FROM products WHERE stock <= 5)::int                                                             AS low_stock
  `);
  const r = res.rows[0] as Record<string, number>;
  const c = settings.currency();
  const text = [
    "<b>📊 CostSync weekly report</b>",
    `Price proposals: ${r.proposed}`,
    `Approved ${r.passed} · Market price ${r.market} · Split ${r.split} · Kept ${r.absorbed}`,
    `Declined ${r.rejected} · Expired ${r.expired}`,
    `Still waiting for you: ${r.waiting}`,
    `Orders: ${r.orders} · Revenue: ${c} ${Number(r.revenue).toFixed(2)}`,
    `Products with 5 or fewer in stock: ${r.low_stock}`,
  ].join("\n");
  await sendOwner(text);
  return Response.json({ ok: true, report: r });
}
