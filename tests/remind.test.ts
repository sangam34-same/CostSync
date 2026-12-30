import { beforeEach, describe, expect, it, vi } from "vitest";
import { priceOptions } from "@/lib/decisions";
const t = vi.hoisted(() => ({ rows: [] as unknown[], sent: [] as { text: string; extra: any }[], edited: [] as [number, string][], saved: [] as unknown[], events: [] as string[], fail: false }));
vi.mock("@/lib/db", () => ({ db: () => ({ execute: async () => ({ rows: t.rows }) }), schema: {} }));
vi.mock("@/lib/audit", () => ({ audit: async (e: string) => void t.events.push(e) }));
vi.mock("@/lib/pending", () => ({ setTelegramMessage: async (...a: unknown[]) => void t.saved.push(a) }));
vi.mock("@/lib/telegram", async (orig) => ({
  ...(await orig<object>()),
  sendOwner: async (text: string, extra: any) => { if (t.fail) throw new Error("down"); t.sent.push({ text, extra }); return { message_id: 77 }; },
  editCard: async (id: number, text: string) => void t.edited.push([id, text]),
}));
import { remindWaiting, reminderText } from "@/lib/remind";

const fmt = (n: number) => `$${n.toFixed(2)}`;
describe("reminder wording", () => {
  it("shows what waiting costs each month", () => {
    const s = reminderText({ oldCost: 28.56, newCost: 30.56, unitsPerMonth: 48, waitingHours: 23.6 }, fmt);
    expect(s).toContain("1 day");
    expect(s).toContain("losing about $96.00 a month");
    expect(s).toContain("$2.00 more for each one, and you sell about 48 a month");
  });
  it("does not invent a monthly figure when sales are unknown", () => {
    const s = reminderText({ oldCost: 10, newCost: 12, unitsPerMonth: null, waitingHours: 49 }, fmt);
    expect(s).toContain("2 days");
    expect(s).toContain("$2.00 less on every sale");
    expect(s).not.toContain("a month");
  });
  it("never talks about a loss when the supplier got cheaper", () => {
    const s = reminderText({ oldCost: 12, newCost: 10, unitsPerMonth: 30, waitingHours: 24 }, fmt);
    expect(s).toContain("$2.00 less for each one");
    expect(s).not.toContain("losing");
  });
});

describe("remindWaiting", () => {
  const options = priceOptions({ vatPct: 0, minMarginPct: 20, ending: ".99", oldPrice: 39.99, proposedPrice: 42.99, newCost: 30.56 });
  const row = { id: "abcd1234", sku: "ELX-1033", name: "Fitness Tracker", units: 48, min_margin_pct: 20, old_message: 5, old_cost: 28.56, new_cost: 30.56, old_price: 39.99, proposed_price: 42.99, source: "email", supplier: null, quote: null, options, market: null, waiting_hours: 24 };
  beforeEach(() => { t.rows = [row]; t.sent.length = t.edited.length = t.saved.length = t.events.length = 0; t.fail = false; });
  it("sends one fresh card with working buttons and retires the old one", async () => {
    expect(await remindWaiting()).toEqual({ reminded: 1, failed: 0 });
    expect(t.sent).toHaveLength(1);
    expect(t.sent[0].text).toContain("Fitness Tracker");
    expect(t.sent[0].extra.reply_markup.inline_keyboard.flat().map((b: any) => b.callback_data)).toEqual(["pa:abcd1234", "sp:abcd1234", "ab:abcd1234", "rj:abcd1234"]);
    expect(t.saved).toEqual([["abcd1234", 77]]);
    expect(t.edited[0][0]).toBe(5);
  });
  it("sends nothing when nothing waits", async () => {
    t.rows = [];
    expect(await remindWaiting()).toEqual({ reminded: 0, failed: 0 });
    expect(t.sent).toHaveLength(0);
  });
  it("keeps the old card usable when Telegram is down", async () => {
    t.fail = true;
    expect(await remindWaiting()).toEqual({ reminded: 0, failed: 1 });
    expect(t.edited).toHaveLength(0);
    expect(t.events).toEqual(["reminder_failed"]);
  });
});
