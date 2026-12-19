import { after } from "next/server";
import { isCron, isOwnerRequest, unauthorized } from "@/lib/auth";
import { runEmailCheck } from "@/lib/mailcheck";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Checks Gmail for new supplier emails. Called by the scheduler (Bearer CRON_SECRET, cron-job.org
 * every minute, Vercel once a day) or by the seller's "Check email now" button.
 * With ?repeat=30 it checks again 30 seconds after answering, so a once-a-minute scheduler
 * gives a check every 30 seconds.
 */
async function run(req: Request) {
  if (!isCron(req) && !(await isOwnerRequest(req))) return unauthorized();
  const first = await runEmailCheck();

  const repeat = Number(new URL(req.url).searchParams.get("repeat"));
  const again = first.ok && Number.isFinite(repeat) && repeat >= 10 && repeat <= 40;
  if (again) {
    // Runs after the response is sent; the function stays alive up to maxDuration.
    after(async () => {
      await new Promise((r) => setTimeout(r, repeat * 1000));
      await runEmailCheck();
    });
  }
  return Response.json({ ...first, nextCheckInSeconds: again ? repeat : null }, { status: first.ok ? 200 : 502 });
}

export const GET = run;
export const POST = run;
