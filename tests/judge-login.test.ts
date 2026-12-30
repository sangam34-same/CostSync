/** The limited website judge login: what it may do, and what it must never see. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ pasted: 0, user: null as Record<string, unknown> | null, decide: vi.fn(async () => ({ ok: true })), save: vi.fn(), authRan: vi.fn(), ingest: vi.fn(async () => ({ proposals: [] })) }));
const PRIVATE = "Priya Private <priya@private.com>";
const change = { id: "abcd1234", sku: "ELX-1", source: `Email ${PRIVATE}`, supplier: "Acme sales@acme.com", quote: "ELX-1: 50", createdAt: new Date(0) };
const auditRow = { id: 1, ts: new Date(0), event: "gmail_received", sku: null, actor: "priya@private.com", details: { from: PRIVATE, subject: "Secret subject" } };

vi.mock("@/lib/auth-server", () => ({
  currentUser: async () => s.user,
  auth: { handler: () => Object.fromEntries(["GET", "POST", "PUT", "DELETE", "PATCH"].map((m) => [m, async () => { s.authRan(); return new Response("ok"); }])) },
}));
vi.mock("@/lib/db", () => {
  const schema = { pendingChanges: { t: "pc" }, auditLog: { t: "audit" }, products: { t: "products" } };
  const db = () => ({
    select: () => ({
      from: (t: { t: string }) => ({
        leftJoin: () => ({ where: () => ({ orderBy: async () => [{ change, name: "Speaker" }] }) }),
        orderBy: () => ({ limit: async () => (t.t === "audit" ? [auditRow] : [change]) }),
      }),
    }),
    insert: s.save, update: s.save, delete: s.save,
  });
  return { db, schema };
});
vi.mock("@/lib/pipeline", () => ({ decide: s.decide, processSupplierInput: s.ingest }));
vi.mock("@/lib/owner-insights", () => ({ loadDashboard: async () => ({ history: [{ ...change, by: "@priya" }] }) }));
vi.mock("@/lib/mailcheck", () => ({ runEmailCheck: async () => ({ ok: false, error: "GMAIL_APP_PASSWORD refused" }), runQuickCheck: vi.fn() }));
vi.mock("@/lib/usage", () => ({ pastedToday: async () => s.pasted }));
vi.mock("@/lib/reset", () => ({ resetDemoData: s.save }));
vi.mock("@/lib/sellers", async (orig) => ({ ...(await orig<typeof import("@/lib/sellers")>()), listSellers: s.save, decideSeller: s.save }));
vi.mock("@/lib/judges", () => ({ listJudges: s.save, clearJudges: s.save, removeJudge: s.save, joinCode: () => "CODE" }));
vi.mock("@/lib/summary", () => ({ loadSummaryData: s.save, buildSummary: s.save }));

import * as pending from "@/app/api/owner/pending/route";
import * as insights from "@/app/api/owner/insights/route";
import * as sellers from "@/app/api/owner/sellers/route";
import * as judges from "@/app/api/owner/judges/route";
import * as reset from "@/app/api/owner/reset/route";
import * as product from "@/app/api/store/product-save/route";
import * as summary from "@/app/api/cron/daily-summary/route";
import * as friday from "@/app/api/cron/friday-report/route";
import * as gmail from "@/app/api/cron/gmail/route";
import * as ingest from "@/app/api/ingest/email/route";
import * as authRoute from "@/app/api/auth/[...path]/route";
import { maskEmails, roleOnly } from "@/lib/judge-view";

const req = (method = "GET", body?: unknown) => new Request("http://localhost/x", { method, body: body ? JSON.stringify(body) : undefined });
const JUDGE = { email: "j@x.com", isOwner: false, isJudge: true };
const OWNER = { email: "o@x.com", isOwner: true, isJudge: false };
const decision = { id: "abcd1234", action: "pass" };

beforeEach(() => { s.user = JUDGE; s.pasted = 0; vi.clearAllMocks(); });

describe("judge login", () => {
  it("can decide on a price, recorded as the judge login", async () => {
    expect((await pending.POST(req("POST", decision))).status).toBe(200);
    expect(s.decide).toHaveBeenCalledWith("abcd1234", "pass", "judge login");
  });
  it("sees the dashboard and approvals without names, addresses or mail subjects", async () => {
    const text = JSON.stringify([await (await pending.GET(req())).json(), await (await insights.GET(req())).json()]);
    expect(text).toContain("Speaker");
    expect(text).not.toMatch(/@|priya|secret/i);
  });
  it.each([
    ["seller list", () => sellers.GET(req())],
    ["seller changes", () => sellers.POST(req("POST", { email: "a@b.com", action: "approve" }))],
    ["join code", () => judges.GET(req())],
    ["removing judges", () => judges.POST(req("POST", { action: "clear" }))],
    ["reset", () => reset.POST(req("POST"))],
    ["product edits", () => product.POST(req("POST", { sku: "ELX-1", price: 1 }))],
    ["daily summary", () => summary.POST(req("POST"))],
    ["weekly report", () => friday.GET(req())],
  ])("is refused: %s", async (_name, run) => {
    expect((await run()).status).toBe(401);
    expect(s.save).not.toHaveBeenCalled();
  });
  it("shares a daily allowance of short messages, which does not limit the owner", async () => {
    const paste = async (text: string) => (await ingest.POST(new Request("http://localhost/x", { method: "POST", headers: { "cf-connecting-ip": "10.0.0.9" }, body: JSON.stringify({ text }) }))).status;
    expect(await paste("x".repeat(2_001))).toBe(400);
    s.pasted = 40;
    expect(await paste("ELX-1: 50")).toBe(429);
    expect(s.ingest).not.toHaveBeenCalled();
    s.user = OWNER;
    expect(await paste("x".repeat(2_001))).toBe(200);
  });
  it("can paste a supplier message, up to a limit", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await ingest.POST(req("POST", { text: "ELX-1: 50" }))).status);
    expect(codes[0]).toBe(200);
    expect(codes[10]).toBe(429);
  });
  it("gets no mailbox details when the email check fails", async () => {
    expect(await (await gmail.POST(req("POST"))).text()).not.toContain("GMAIL");
  });
  it("cannot change its shared password, but can log out", async () => {
    const call = (...path: string[]) => authRoute.POST(req("POST"), { params: Promise.resolve({ path }) });
    for (const p of [["change-password"], ["change-email"], ["delete-user"], ["update-user"], ["email-otp", "change-email"]]) expect((await call(...p)).status).toBe(403);
    expect((await authRoute.GET(req(), { params: Promise.resolve({ path: ["list-sessions"] }) })).status).toBe(403);
    expect(s.authRan).not.toHaveBeenCalled();
    expect((await call("sign-out")).status).toBe(200);
  });
});

describe("others are unchanged", () => {
  it("the owner still sees everything", async () => {
    s.user = OWNER;
    expect(await (await pending.GET(req())).text()).toContain("priya@private.com");
    await pending.POST(req("POST", decision));
    expect(s.decide).toHaveBeenCalledWith("abcd1234", "pass", "owner panel");
  });
  it("customers and visitors get nothing", async () => {
    for (const u of [null, { email: "c@x.com", isOwner: false, isJudge: false }]) {
      s.user = u;
      for (const r of [await pending.GET(req()), await pending.POST(req("POST", decision)), await insights.GET(req()), await ingest.POST(req("POST", {})), await gmail.POST(req("POST"))]) expect(r.status).toBe(401);
    }
  });
  it("hides names in actors and addresses in text", () => {
    expect([roleOnly("judge @sam"), roleOnly("@priya"), roleOnly("owner panel")]).toEqual(["judge", "team member", "owner panel"]);
    expect(maskEmails({ a: ["x <a.b@c.co.uk>"] })).toEqual({ a: ["x <(hidden)>"] });
  });
});
