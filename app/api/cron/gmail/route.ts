import { isCron, panelRole, rateLimited, tooMany, unauthorized } from "@/lib/auth";
import { runEmailCheck, runQuickCheck } from "@/lib/mailcheck";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a long price list needs several seconds per product

/**
 * Checks Gmail for new supplier emails. The scheduler (Bearer CRON_SECRET, cron-job.org every
 * minute) gets the quick check, which leaves the database asleep when there is no new mail.
 * The seller's "Check email now" button and Vercel's daily run (?full=1) always check fully.
 */
async function run(req: Request) {
  const cron = isCron(req);
  const role = cron ? "cron" : await panelRole(req);
  if (!role) return unauthorized();
  if (role === "judge" && rateLimited(req, 10, 60_000, "judge-gmail")) return tooMany();
  const full = !cron || new URL(req.url).searchParams.get("full") === "1";
  const result = await (full ? runEmailCheck() : runQuickCheck());
  // Counts only for a judge: an error text can describe the mailbox setup.
  if (role === "judge" && !result.ok) return Response.json({ ok: false, error: "Email could not be checked just now." }, { status: 502 });
  return Response.json(result, { status: result.ok ? 200 : 502 });
}

export const GET = run;
export const POST = run;
