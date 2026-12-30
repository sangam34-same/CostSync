import { afterEach, beforeEach, expect, it, vi } from "vitest";
const log = vi.hoisted(() => [] as string[]);
const row = vi.hoisted(() => ({ oldPrice: 489.99, finalPrice: 499.99 as number | null }));
vi.mock("next/server", () => ({ after: () => {} }));
vi.mock("@/lib/auth", () => ({ isTelegram: () => true, isOwnerChat: () => true, unauthorized: () => new Response(null, { status: 401 }) }));
vi.mock("@/lib/processed", () => ({ claimMessage: async () => true }));
vi.mock("@/lib/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/judges", () => ({ isJudgeChat: async () => false }));
vi.mock("@/lib/telegram", () => ({
  BUTTON_CODES: { pa: "pass", ab: "absorb", rj: "reject" }, money: String, escapeHtml: String, sendOwner: async () => {}, downloadFile: async () => {},
  answerCallback: async () => void log.push("tap answered"),
}));
vi.mock("@/lib/pipeline", () => ({
  applyDecision: async () => { log.push("price saved"); return { ok: true, row }; },
  refreshDecidedCard: async () => void log.push("telegram told"),
  processSupplierInput: async () => {},
}));
import { POST } from "../app/api/telegram/route";
const tap = (code: string) =>
  POST(new Request("http://x", { method: "POST", body: JSON.stringify({ update_id: 1, callback_query: { id: "c", data: `${code}:abcd1234`, from: { id: 1 }, message: { chat: { id: 1 } } } }) }));

beforeEach(() => { log.length = 0; row.finalPrice = 499.99; vi.useFakeTimers(); });
afterEach(() => void vi.useRealTimers());

it("saves the price first and tells Telegram only after open shop pages had time to show it", async () => {
  const done = tap("pa");
  await vi.advanceTimersByTimeAsync(3_000);
  expect(log).toEqual(["price saved", "tap answered"]);
  await vi.advanceTimersByTimeAsync(1_000);
  await done;
  expect(log).toEqual(["price saved", "tap answered", "telegram told"]);
});
it("does not wait when nothing changes in the shop", async () => {
  await tap("rj");
  row.finalPrice = 489.99;
  await tap("ab");
  expect(log.filter((l) => l === "telegram told")).toHaveLength(2);
});
