/** Thin Telegram Bot API client. */
import { env, requireEnv, settings } from "./env";
import type { PendingChange } from "./schema";
import type { MarketResult } from "./market";
import { pctChange } from "./pricing";

const api = (method: string) => `https://api.telegram.org/bot${requireEnv("TELEGRAM_BOT_TOKEN")}/${method}`;

export async function tg<T = unknown>(method: string, body: Record<string, unknown>): Promise<T> {
  const res = await fetch(api(method), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`telegram ${method} failed: ${data.description ?? res.status}`);
  return data.result as T;
}

export const telegramReady = () => !!env("TELEGRAM_BOT_TOKEN") && !!env("OWNER_CHAT_ID");

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export async function sendOwner(text: string, extra: Record<string, unknown> = {}) {
  if (!telegramReady()) return null;
  return tg<{ message_id: number }>("sendMessage", {
    chat_id: requireEnv("OWNER_CHAT_ID"),
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  });
}

const money = (n: number) => `${settings.currency()} ${n.toFixed(2)}`;

export function cardText(
  p: Pick<PendingChange, "sku" | "oldCost" | "newCost" | "oldPrice" | "proposedPrice" | "offerLabel" | "source"> &
    Partial<Pick<PendingChange, "supplier" | "quote">>,
  productName: string,
  market: MarketResult | null,
  statusLine?: string,
): string {
  const lines = [
    `<b>${escapeHtml(productName)}</b> (${escapeHtml(p.sku)})`,
    `Cost: ${money(p.oldCost)} → ${money(p.newCost)} (${pctChange(p.oldCost, p.newCost) > 0 ? "+" : ""}${pctChange(p.oldCost, p.newCost)}%)`,
    `Price: ${money(p.oldPrice)} → <b>${money(p.proposedPrice)}</b>`,
  ];
  if (p.offerLabel) lines.push(`Offer: ${escapeHtml(p.offerLabel)}`);
  if (market) {
    if (market.offers.length) {
      lines.push(`Market (${market.source === "live" ? "live" : "stored prices"}):`);
      for (const o of market.offers) lines.push(`  • ${escapeHtml(o.seller)}: ${o.currency} ${o.price.toFixed(2)}`);
    }
    if (market.note) lines.push(`<i>${escapeHtml(market.note)}</i>`);
  }
  if (p.quote) lines.push(`✅ Read from: <i>"${escapeHtml(p.quote.slice(0, 300))}"</i>`);
  lines.push(`Source: ${escapeHtml(p.source)}${p.supplier ? ` · ${escapeHtml(p.supplier)}` : ""}`);
  if (statusLine) lines.push("", statusLine);
  return lines.join("\n");
}

export const approvalButtons = (key: string) => ({
  inline_keyboard: [
    [
      { text: "✅ Approve", callback_data: `ap:${key}` },
      { text: "❌ Reject", callback_data: `rj:${key}` },
    ],
  ],
});

export async function editCard(messageId: number, text: string) {
  if (!telegramReady()) return;
  try {
    await tg("editMessageText", {
      chat_id: requireEnv("OWNER_CHAT_ID"),
      message_id: messageId,
      text,
      parse_mode: "HTML",
      reply_markup: { inline_keyboard: [] },
    });
  } catch (e) {
    // "message is not modified" and old messages are fine to ignore
    console.warn("editCard", e);
  }
}

export async function answerCallback(id: string, text: string) {
  try {
    await tg("answerCallbackQuery", { callback_query_id: id, text });
  } catch (e) {
    console.warn("answerCallback", e);
  }
}

/** Downloads a file sent to the bot and returns it as base64. */
export async function downloadFile(fileId: string): Promise<{ base64: string; path: string }> {
  const file = await tg<{ file_path: string; file_size?: number }>("getFile", { file_id: fileId });
  if (file.file_size && file.file_size > 15 * 1024 * 1024) throw new Error("file too large");
  const res = await fetch(`https://api.telegram.org/file/bot${requireEnv("TELEGRAM_BOT_TOKEN")}/${file.file_path}`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`telegram file download ${res.status}`);
  return { base64: Buffer.from(await res.arrayBuffer()).toString("base64"), path: file.file_path };
}
