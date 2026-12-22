import { after } from "next/server";
import { and, eq, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { claimMessage } from "@/lib/processed";
import { mailConfigured, runEmailCheck } from "@/lib/mailcheck";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a long price list needs several seconds per product

const WINDOW_MS = 30_000;

/**
 * Self-driving email check. Open pages (shop, impact, seller panel) call this every 30 seconds;
 * whichever call arrives first in a 30-second window claims it in the database and runs the
 * check, everyone else is told it was checked recently. So many visitors still mean at most one
 * check per 30 seconds, and nobody can make it run more often. It returns nothing about the mailbox.
 */
export async function POST(req: Request) {
  if (rateLimited(req, 20, 60_000, "tick")) return tooMany();
  if (!mailConfigured()) return Response.json({ started: false });
  const bucket = String(Math.floor(Date.now() / WINDOW_MS));
  if (!(await claimMessage("tick", bucket))) return Response.json({ started: false });

  after(async () => {
    try {
      await runEmailCheck();
    } catch (e) {
      console.error("tick check failed", e);
    }
    // Housekeeping: forget window markers older than a day.
    await db()
      .delete(schema.processedMessages)
      .where(and(eq(schema.processedMessages.source, "tick"), lt(schema.processedMessages.processedAt, new Date(Date.now() - 86_400_000))))
      .catch(() => {});
  });
  return Response.json({ started: true });
}
