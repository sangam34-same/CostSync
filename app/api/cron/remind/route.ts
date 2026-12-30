import { isCron, unauthorized } from "@/lib/auth";
import { remindWaiting } from "@/lib/remind";
import { telegramReady } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Once a day (cf-worker.mjs): reminds the owner of price changes that still wait for a decision. */
export async function GET(req: Request) {
  if (!isCron(req)) return unauthorized();
  if (!telegramReady()) return Response.json({ ok: false, error: "Telegram is not set up." }, { status: 400 });
  return Response.json({ ok: true, ...(await remindWaiting()) });
}
