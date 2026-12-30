/** What people with limited or no access must never receive, and what they see when something fails. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ judge: true, decide: vi.fn(), ran: vi.fn() }));
vi.mock("@/lib/auth-server", () => ({
  currentUser: async () => ({ email: "x@x.com", isOwner: !s.judge, isJudge: s.judge }),
  auth: { handler: () => Object.fromEntries(["GET", "POST", "PUT", "DELETE", "PATCH"].map((m) => [m, async () => { s.ran(); return new Response("ok"); }])) },
}));
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: () => ({}) }));
vi.mock("@/lib/pipeline", async (orig) => ({ ...(await orig<typeof import("@/lib/pipeline")>()), decide: s.decide }));

import * as pending from "@/app/api/owner/pending/route";
import * as authRoute from "@/app/api/auth/[...path]/route";
import { readProblem } from "@/lib/pipeline";

const post = (body: unknown, ip = "10.1.1.1") => new Request("http://localhost/x", { method: "POST", headers: { "cf-connecting-ip": ip }, body: JSON.stringify(body) });
beforeEach(() => { s.judge = true; vi.clearAllMocks(); });

describe("deciding on a price", () => {
  it("returns the price, never the saved row with the sender in it", async () => {
    s.decide.mockResolvedValue({ ok: true, row: { finalPrice: 101.99, source: "email from Sam <sam@supplier.test>" } });
    const res = await pending.POST(post({ id: "abcd1234", action: "pass" }));
    expect(await res.json()).toEqual({ ok: true, price: 101.99 });
  });
  it("explains a second tap in plain words, without the row", async () => {
    s.decide.mockResolvedValue({ ok: false, reason: "already_decided", row: { source: "sam@supplier.test" } });
    const res = await pending.POST(post({ id: "abcd1234", action: "pass" }));
    expect(res.status).toBe(409);
    const text = await res.text();
    expect(text).toContain("already decided");
    expect(text).not.toContain("supplier.test");
  });
});

describe("when the AI service fails", () => {
  it("hides the technical reason", () => {
    const raw = "all AI providers failed: Error: api.groq.com 429: Rate limit reached in organization org_123";
    expect(readProblem(raw)).toMatch(/busy right now/);
    expect(readProblem(raw)).not.toMatch(/groq|org_/);
    expect(readProblem("model reply was not JSON")).toMatch(/could not read/);
  });
});

describe("login attempts", () => {
  const call = (ip: string, ...path: string[]) => authRoute.POST(post({}, ip), { params: Promise.resolve({ path }) });
  it("are limited per visitor, and signing out is not", async () => {
    s.judge = false;
    for (let i = 0; i < 30; i++) expect((await call("10.2.2.2", "sign-in", "email")).status).toBe(200);
    expect((await call("10.2.2.2", "sign-in", "email")).status).toBe(429);
    expect((await call("10.2.2.2", "sign-out")).status).toBe(200);
    expect((await call("10.3.3.3", "sign-in", "email")).status).toBe(200);
  });
});
