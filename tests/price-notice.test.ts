/** One short Telegram message after a price changes on the website. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ calls: [] as { url: string; body: Record<string, unknown> }[], copies: [] as { chatId: number; messageId: number }[], fail: false }));

vi.mock("@/lib/db", () => ({ db: () => ({}), schema: { products: {} } }));
vi.mock("@/lib/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/judges", () => ({ listJudges: async () => [], copiesFor: async () => s.copies, saveCopy: async () => {} }));
const row = (finalPrice: number) => ({ id: "k1", sku: "ELX-1", productName: "Kettle <1 L>", oldCost: 28.56, newCost: 30.56, oldPrice: 39.99, proposedPrice: 42.99, finalPrice, source: "x", market: null, options: null, telegramMessageId: 7 });
vi.mock("@/lib/pending", () => ({
  approve: async (_k: string, _a: string, d: string) => ({ ok: true, row: row(d === "absorb" ? 39.99 : 42.99) }),
  reject: async () => ({ ok: true, row: row(39.99) }),
  createPending: vi.fn(),
  setTelegramMessage: vi.fn(),
}));

import { decide } from "@/lib/pipeline";

const notices = () => s.calls.filter((c) => c.url.endsWith("/sendMessage"));

beforeEach(() => {
  Object.assign(s, { calls: [], copies: [], fail: false });
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "test");
  vi.stubEnv("OWNER_CHAT_ID", "1");
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    s.calls.push({ url: String(url), body: JSON.parse(init.body) });
    if (s.fail && String(url).endsWith("/sendMessage")) throw new Error("telegram down");
    return Response.json({ ok: true, result: { message_id: 9 } });
  });
});

describe("price change message", () => {
  it("says the old and the new price once", async () => {
    await decide("k1", "pass", "owner");
    expect(notices()).toHaveLength(1);
    expect(notices()[0].body.chat_id).toBe("1");
    expect(notices()[0].body.text).toMatch(/Price changed on the website<\/b>\nKettle &lt;1 L&gt;: \D*39\.99 → <b>\D*42\.99<\/b>$/);
  });
  it("sends nothing when the price stays the same or is declined", async () => {
    await decide("k1", "absorb", "owner");
    await decide("k1", "reject", "owner");
    expect(notices()).toHaveLength(0);
  });
  it("also tells the judges who received the card", async () => {
    s.copies = [{ chatId: 55, messageId: 8 }];
    await decide("k1", "pass", "judge @a");
    expect(notices().map((c) => c.body.chat_id)).toEqual(["1", 55]);
  });
  it("does not turn a saved price into an error when Telegram is down", async () => {
    s.fail = true;
    expect((await decide("k1", "pass", "owner")).ok).toBe(true);
  });
});
