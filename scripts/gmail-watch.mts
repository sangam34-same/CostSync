/**
 * Local stand-in for the hosted scheduler: `npm run gmail:watch` (with `npm run dev` running).
 * Calls /api/cron/gmail every 30 seconds with CRON_SECRET, so supplier emails turn into
 * Telegram cards on your computer too. After hosting, cron-job.org does this instead.
 */
import { readFileSync } from "node:fs";

const envText = readFileSync(".env.local", "utf8");
const get = (k: string) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [])[1]?.trim() ?? "";
const secret = get("CRON_SECRET");
const base = process.env.APP_URL ?? "http://localhost:3123";
const everyMs = Number(process.env.EVERY_SECONDS ?? 30) * 1000;
if (!secret) {
  console.error("Set CRON_SECRET in .env.local first.");
  process.exit(1);
}

async function check() {
  const time = new Date().toLocaleTimeString();
  try {
    const res = await fetch(`${base}/api/cron/gmail`, { method: "POST", headers: { authorization: `Bearer ${secret}` } });
    const d = await res.json().catch(() => ({}));
    if (res.ok) console.log(`${time}  checked: ${d.emails ?? 0} new email(s), ${d.proposals ?? 0} proposal(s)`);
    else console.log(`${time}  error ${res.status}: ${d.error ?? "unknown"}`);
  } catch (e) {
    console.log(`${time}  cannot reach ${base} (is "npm run dev" running?): ${(e as Error).message}`);
  }
}

console.log(`Checking supplier email every ${everyMs / 1000}s via ${base}. Press Ctrl+C to stop.`);
await check();
setInterval(check, everyMs);
