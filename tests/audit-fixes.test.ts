/** Regression tests for bugs found in the December 2026 review. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ products: [] as Record<string, unknown>[], sent: [] as { text: string; chat?: number }[], extraction: {} as unknown, active: 0, peak: 0 }));

vi.mock("@/lib/db", () => ({ db: () => ({ select: () => ({ from: async () => state.products }), execute: async () => ({ rows: state.products }) }), schema: { products: {} } }));
vi.mock("../lib/db", () => ({ db: () => ({ select: () => ({ from: async () => state.products }), execute: async () => ({ rows: state.products }) }), schema: { products: {} } }));
vi.mock("../lib/audit", () => ({ audit: async () => {} }));
vi.mock("../lib/extract", () => ({ extractFromInput: async () => ({ extraction: state.extraction, sourceText: null }) }));
vi.mock("../lib/market", () => ({
  checkMarket: async () => {
    state.peak = Math.max(state.peak, ++state.active);
    await new Promise((r) => setTimeout(r, 5));
    state.active--;
    return { source: "none", offers: [], lowest: null };
  },
}));
vi.mock("../lib/pending", () => ({ createPending: async (v: object) => ({ id: "x1234567", ...v }), setTelegramMessage: async () => {}, approve: vi.fn(), reject: vi.fn() }));
vi.mock("../lib/judges", () => ({ listJudges: async () => [], copiesFor: async () => [], saveCopy: async () => {} }));
vi.mock("../lib/card-image", () => ({ renderCardPng: async () => { throw new Error("no image in tests"); } }));
vi.mock("../lib/telegram", async (orig) => ({
  ...(await orig<typeof import("../lib/telegram")>()),
  sendOwner: async (text: string, _extra: object, chat?: number) => { state.sent.push({ text, chat }); return { message_id: 1 }; },
}));

import { processSupplierInput } from "../lib/pipeline";
import { listSupplierEmails } from "../lib/gmail";
import { GET as history } from "../app/api/store/history/route";

const product = (n: number) => ({ sku: `ELX-${n}`, name: `Product ${n}`, cost: 50, price: 99.99, minMarginPct: 20, unitsPerMonth: 5 });
const line = (n: number, cost: number) => ({ code: `ELX-${n}`, name: `Product ${n}`, new_cost: cost, quote: `ELX-${n} Product ${n}: ${cost}` });

beforeEach(() => { state.sent = []; state.peak = 0; });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("supplier message replies", () => {
  it("answers the judge who sent a message without prices, not the owner", async () => {
    state.products = [product(1)];
    state.extraction = { items: [] };
    await processSupplierInput({ kind: "text", text: "hello" }, "Telegram text", 42);
    expect(state.sent).toHaveLength(1);
    expect(state.sent[0].chat).toBe(42);
  });

  it("says so when the cost is the same as today", async () => {
    state.products = [product(1)];
    state.extraction = { items: [line(1, 50)] };
    const r = await processSupplierInput({ kind: "text", text: "x" }, "Telegram text");
    expect(r.unchanged).toEqual(["ELX-1"]);
    expect(state.sent[0].text).toMatch(/Same cost as today.*ELX-1/);
  });

  it("checks the market for a long price list in small parallel groups", async () => {
    state.products = Array.from({ length: 12 }, (_, i) => product(i + 1));
    state.extraction = { items: state.products.map((_, i) => line(i + 1, 60)) };
    const r = await processSupplierInput({ kind: "text", text: "x" }, "Telegram text");
    expect(r.proposals).toHaveLength(12);
    expect(state.peak).toBe(5);
  });
});

describe("gmail", () => {
  it("releases an email it could not fetch and still returns the others", async () => {
    vi.stubEnv("SUPPLIER_ALLOWLIST", "*");
    for (const k of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REFRESH_TOKEN"]) vi.stubEnv(k, "test");
    const headers = [{ name: "From", value: "Al <al@supplier.test>" }, { name: "Subject", value: "New price" }];
    vi.stubGlobal("fetch", async (u: string) => {
      const url = String(u);
      if (url.includes("oauth2")) return Response.json({ access_token: "t" });
      if (url.includes("?maxResults")) return Response.json({ messages: [{ id: "bad" }, { id: "good" }] });
      if (url.includes("format=metadata")) return Response.json({ payload: { headers } });
      if (url.includes("/bad?")) return new Response("", { status: 500 });
      return Response.json({ payload: { mimeType: "text/plain", body: { data: Buffer.from("ELX-1 now 60").toString("base64url") } } });
    });
    const released: string[] = [];
    const emails = await listSupplierEmails(async () => true, [], undefined, async (id) => void released.push(id));
    expect(released).toEqual(["bad"]);
    expect(emails.map((e) => e.id)).toEqual(["good"]);
    expect(emails[0].inputs).toHaveLength(1);
  });
});

describe("public price history", () => {
  it("never shows who sent the supplier email", async () => {
    state.products = [{ decided_at: "2026-12-19", status: "approved", decision: "pass", source: "email from Sam <sam@supplier.test>", old_price: 1, final_price: 2, product: "P" }];
    const body = await (await history(new Request("http://localhost/api/store/history"))).text();
    expect(body).not.toContain("sam@supplier.test");
    expect(JSON.parse(body).decisions[0].channel).toBe("Email");
  });
});
