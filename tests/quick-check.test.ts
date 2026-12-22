import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { list, dbUsed } = vi.hoisted(() => ({ list: vi.fn(), dbUsed: vi.fn() }));
vi.mock("../lib/gmail", async (orig) => ({ ...(await orig<typeof import("../lib/gmail")>()), hasRecentMail: list, listSupplierEmails: vi.fn(async () => []) }));
vi.mock("../lib/pending", () => ({ expireOld: vi.fn(async () => { dbUsed(); return 0; }) }));
vi.mock("../lib/db", () => ({ db: () => ({ selectDistinct: () => ({ from: () => ({ where: async () => [] }) }) }), schema: { products: {} } }));

import { peekQuery, PEEK_WINDOW_MINUTES } from "../lib/gmail";
import { runQuickCheck } from "../lib/mailcheck";

const at = (minute: number) => new Date(Date.UTC(2026, 11, 22, 10, minute));

describe("every-minute email check", () => {
  beforeEach(() => { list.mockReset(); dbUsed.mockReset(); vi.stubEnv("GMAIL_USER", ""); vi.stubEnv("GMAIL_APP_PASSWORD", ""); vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

  it("leaves the database alone when there is no recent mail", async () => {
    list.mockResolvedValue(false);
    expect(await runQuickCheck(at(7))).toMatchObject({ ok: true, idle: true, emails: 0 });
    expect(dbUsed).not.toHaveBeenCalled();
  });
  it("runs the full check when recent mail matches", async () => {
    list.mockResolvedValue(true);
    expect((await runQuickCheck(at(7))).idle).toBeUndefined();
    expect(dbUsed).toHaveBeenCalledTimes(1);
  });
  it("always runs the full check once an hour", async () => {
    await runQuickCheck(at(0));
    expect(list).not.toHaveBeenCalled();
    expect(dbUsed).toHaveBeenCalledTimes(1);
  });
  it("runs the full check when Gmail fails, so the owner is alerted", async () => {
    list.mockRejectedValue(new Error("invalid_grant"));
    await runQuickCheck(at(7));
    expect(dbUsed).toHaveBeenCalledTimes(1);
  });
  it("looks back over several checks, in open and allow-list mode", () => {
    const now = 1_800_000_000_000;
    const after = `after:${now / 1000 - PEEK_WINDOW_MINUTES * 60}`;
    expect(peekQuery(["*"], now)).toContain("price");
    expect(peekQuery(["*"], now)).toContain(after);
    expect(peekQuery(["a@b.com"], now)).toBe(`-from:me ${after}`);
  });
});
