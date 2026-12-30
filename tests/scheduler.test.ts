import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
vi.mock("../.open-next/worker.js", () => ({ default: { fetch: () => {} } }));
// @ts-expect-error plain JavaScript entry point
import { REPORTS, checkEmail, sendReport } from "../cf-worker.mjs";

const at = (minute: number) => Date.UTC(2026, 11, 29, 10, minute);
const run = async (minute: number, reply: () => Response) => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => reply());
  const sleep = vi.fn(async () => {});
  await checkEmail({ CRON_SECRET: "s", WORKER_SELF_REFERENCE: { fetch } }, at(minute), sleep);
  return { fetch, sleep };
};

describe("Cloudflare email scheduler", () => {
  it("looks six times a minute, ten seconds apart, with the cron secret", async () => {
    const { fetch, sleep } = await run(7, () => Response.json({ ok: true, idle: true }));
    expect(fetch).toHaveBeenCalledTimes(6);
    expect(sleep.mock.calls).toEqual(Array(5).fill([10_000]));
    expect(fetch.mock.calls[0]![1]).toEqual({ headers: { authorization: "Bearer s" } });
  });
  it("does one full check in the first minute of the hour", async () => {
    expect((await run(0, () => Response.json({ ok: true, emails: 0, proposals: 0 }))).fetch).toHaveBeenCalledTimes(1);
  });
  it("stops until the next minute when a check fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await run(7, () => Response.json({ ok: false }, { status: 502 }))).fetch).toHaveBeenCalledTimes(1);
  });
});

describe("Cloudflare reports", () => {
  it("every report schedule is registered in wrangler.jsonc, and calls its route with the secret", async () => {
    const config = readFileSync("wrangler.jsonc", "utf8");
    for (const [cron, path] of Object.entries(REPORTS as Record<string, string>)) {
      expect(config).toContain(`"${cron}"`);
      const fetch = vi.fn(async (_u: string, _i: RequestInit) => Response.json({ ok: true }));
      await sendReport({ CRON_SECRET: "s", WORKER_SELF_REFERENCE: { fetch } }, path);
      expect(fetch).toHaveBeenCalledWith(`https://costsync.internal${path}`, { headers: { authorization: "Bearer s" } });
    }
  });
});
