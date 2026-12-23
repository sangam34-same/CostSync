import { after } from "next/server";
import { and, eq, lt } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { claimMessage } from "@/lib/processed";
import { mailConfigured, recentMailOrUnknown, runEmailCheck } from "@/lib/mailcheck";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a long price list needs several seconds per product

const WINDOW_MS = 10_000;
let lastLook = 0;

/**
 * Self-driving email check. Open pages (shop, impact, seller panel) call this every 10 seconds. It
 * asks Gmail first; only when recent mail matches does one call per 10-second window claim the full
 * check in the database. So many visitors do not mean many checks, and the database is left alone
 * when there is no mail. It returns nothing about the mailbox.
 */
export async function POST(req: Request) {
  if (rateLimited(req, 40, 60_000, "tick")) return tooMany();
  if (!mailConfigured()) return Response.json({ started: false });
  if (Date.now() - lastLook < WINDOW_MS - 1000) return Response.json({ started: false });
  lastLook = Date.now();

  after(async () => {
    try {
      if (!(await recentMailOrUnknown())) return;
      if (!(await claimMessage("tick", String(Math.floor(Date.now() / WINDOW_MS))))) return;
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
