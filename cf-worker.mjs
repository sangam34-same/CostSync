/**
 * Entry point on Cloudflare: the built site plus a scheduler that reads supplier email with no page open.
 * Cloudflare's shortest schedule is one minute, so each run looks at Gmail six times, ten seconds apart.
 * Every look is its own request to this site (own time limit) and the quick check leaves the database
 * asleep when there is no recent mail. An email is claimed in the database first, so it never makes two cards.
 */
import site from "./.open-next/worker.js";
export * from "./.open-next/worker.js";

const LOOKS = 6;
const GAP_MS = 10_000;
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export async function checkEmail(env, scheduledTime, sleep = pause) {
  // In the first minute of each hour the quick check is a full one, so once is enough.
  const looks = new Date(scheduledTime).getUTCMinutes() === 0 ? 1 : LOOKS;
  for (let i = 0; i < looks; i++) {
    if (i) await sleep(GAP_MS);
    try {
      const res = await env.WORKER_SELF_REFERENCE.fetch("https://costsync.internal/api/cron/gmail", {
        headers: { authorization: `Bearer ${env.CRON_SECRET}` },
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        console.error(`scheduled email check failed: ${res.status}`);
        return; // the next minute tries again; the owner is told on Telegram by the check itself
      }
      if (!result.idle) console.log(`scheduled email check: ${result.emails} read, ${result.proposals} proposal(s)`);
    } catch (e) {
      console.error("scheduled email check could not run", e);
      return;
    }
  }
}

/** Telegram reports: the schedules in wrangler.jsonc and the route each one calls. */
export const REPORTS = {
  // Before 05:00, when the old Vercel site closes cards older than 48 hours.
  "0 4 * * *": "/api/cron/remind",
  "55 17 * * *": "/api/cron/daily-summary",
  "0 6 * * FRI": "/api/cron/friday-report",
};

export async function sendReport(env, path) {
  const res = await env.WORKER_SELF_REFERENCE.fetch(`https://costsync.internal${path}`, {
    headers: { authorization: `Bearer ${env.CRON_SECRET}` },
  });
  if (!res.ok) throw new Error(`${path} failed: ${res.status}`);
}

export default {
  fetch: site.fetch,
  async scheduled(event, env, ctx) {
    const report = REPORTS[event.cron];
    ctx.waitUntil(report ? sendReport(env, report) : checkEmail(env, event.scheduledTime));
  },
};
