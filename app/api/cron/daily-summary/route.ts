import { isCron, isOwnerRequest, unauthorized } from "@/lib/auth";
import { env, settings } from "@/lib/env";
import { claimMessage } from "@/lib/processed";
import { buildSummary, loadSummaryData } from "@/lib/summary";
import { money, sendOwner, telegramReady } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Evening summary on Telegram. Cloudflare's scheduler calls it at 17:55 UTC (cf-worker.mjs), just
 * before the old Vercel site tries; the day is claimed in the database, so only one goes out. The seller can also send it on demand with ?force=1.
 * Without force it goes out at most once per shop day.
 */
async function run(req: Request) {
  if (!isCron(req) && !(await isOwnerRequest(req))) return unauthorized();
  if (!telegramReady()) return Response.json({ ok: false, sent: false, error: "Telegram is not set up." }, { status: 400 });

  const force = new URL(req.url).searchParams.get("force") === "1";
  const data = await loadSummaryData();
  if (!force && !(await claimMessage("summary", new Date().toLocaleDateString("en-CA", { timeZone: settings.timezone() })))) {
    return Response.json({ ok: true, sent: false, reason: "already sent today" });
  }

  const base = (env("PUBLIC_BASE_URL") ?? "https://costsync.costsync.workers.dev").replace(/\/$/, "");
  await sendOwner(buildSummary(data, (n) => money(n)), {
    reply_markup: base.startsWith("https://") ? { inline_keyboard: [[{ text: "Open dashboard", url: `${base}/owner`, style: "primary" }]] } : undefined,
  });
  return Response.json({ ok: true, sent: true });
}

export const GET = run;
export const POST = run;
