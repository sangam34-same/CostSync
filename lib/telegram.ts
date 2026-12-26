/** Thin Telegram Bot API client. */
import { env, requireEnv, settings } from "./env";
import type { PendingChange } from "./schema";
import type { MarketResult } from "./market";
import { pctChange } from "./pricing";
import type { Decision, PriceOptions } from "./decisions";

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

export async function sendOwner(text: string, extra: Record<string, unknown> = {}, chatId?: number | string) {
  if (!telegramReady()) return null;
  return tg<{ message_id: number }>("sendMessage", {
    chat_id: chatId ?? requireEnv("OWNER_CHAT_ID"),
    text,
    parse_mode: "HTML",
    disable_web_page_preview: true,
    ...extra,
  });
}

const SYMBOL: Record<string, string> = { EUR: "€", USD: "$", GBP: "£", INR: "₹", JPY: "¥" };

/** €1,008.99 / AED 79.00: the shop currency as a short, readable amount. */
export function money(n: number, currency = settings.currency()): string {
  const amount = n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const sym = SYMBOL[currency.toUpperCase()];
  return sym ? `${sym}${amount}` : `${currency} ${amount}`;
}

export const change = (from: number, to: number) => {
  const pct = pctChange(from, to);
  return pct === 0 ? "no change" : `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct)}%`;
};

/** A cost change this large, read from a picture, is more likely a misread number. */
const BIG_CHANGE_PCT = 40;

/**
 * The approval card, kept to what the owner needs to decide: the supplier's change, the updated
 * price CostSync suggests, and the market price of similar products. The rivals and the supplier's
 * exact line fold into an expandable section. With a status line it becomes a short receipt.
 * `fromPicture`: the cost was read from a photo or scan, so there was no text to check it against.
 */
export function cardText(
  p: Pick<PendingChange, "sku" | "oldCost" | "newCost" | "oldPrice" | "proposedPrice" | "source"> & Partial<Pick<PendingChange, "supplier" | "quote" | "options">>,
  productName: string,
  market: MarketResult | null,
  statusLine?: string,
  minMarginPct?: number,
  fromPicture = false,
): string {
  const lines = [
    `<b>${escapeHtml(productName)}</b> · <code>${escapeHtml(p.sku)}</code>`,
    `Supplier cost: ${money(p.oldCost)} → ${money(p.newCost)} (${change(p.oldCost, p.newCost)})`,
  ];
  if (statusLine) return [...lines, "", statusLine].join("\n");

  if (fromPicture) {
    const big = Math.abs(pctChange(p.oldCost, p.newCost)) >= BIG_CHANGE_PCT;
    lines.push(`📷 <b>Read from a picture.</b> Please check the cost on the bill${big ? ": this is an unusually big change" : ""}.`);
  }
  const rec = p.options?.pass;
  lines.push(`Shop price now: ${money(p.oldPrice)}`, "");
  lines.push(`💰 <b>Updated price: ${money(rec?.price ?? p.proposedPrice)}</b>${rec ? ` · ${rec.marginPct.toFixed(1)}% margin` : ""}`);
  if (rec?.adjusted) lines.push(`<i>${escapeHtml(rec.adjusted)}</i>`);

  if (market?.typical != null) {
    lines.push(`📊 <b>Market price: ${money(market.typical)}</b> · ${market.count} similar, ${money(market.lowest!)} to ${money(market.highest!)}`);
    if (!p.options?.market && minMarginPct != null) lines.push(`<i>Selling at the market price would leave less than your ${minMarginPct}% minimum margin.</i>`);
  } else if (market?.lowest != null) {
    lines.push(`📊 Market price: only ${market.count ?? market.offers.length} similar found, from ${money(market.lowest)}`);
  } else {
    lines.push("📊 Market price: no similar products found");
  }

  const details = (market?.offers ?? []).map((o) => `${o.title ? `${escapeHtml(o.title)}, ` : ""}${escapeHtml(o.seller)}: ${money(o.price, o.currency)}`);
  if (market?.source === "stored" && market.note) details.push(escapeHtml(market.note));
  if (p.quote) details.push(`Supplier wrote: “${escapeHtml(p.quote.replace(/^[-*•\s]+/, "").slice(0, 300))}” ✓`);
  details.push(`<i>Source: ${escapeHtml(p.source)}</i>`);
  lines.push("", `<blockquote expandable>${details.join("\n")}</blockquote>`);
  return lines.join("\n");
}

/** Callback data: pa = pass on, mk = market price, sp = split, ab = absorb, rj = reject (ap = old "approve", same as pass). */
export const BUTTON_CODES = { pa: "pass", ap: "pass", mk: "market", sp: "split", ab: "absorb", rj: "reject" } as const;

/** Telegram inline-button colours (Bot API `style`): green, blue, red. */
type ButtonStyle = "success" | "primary" | "danger";
type Button = { text: string; callback_data: string; style?: ButtonStyle };

/**
 * Buttons: the updated price on its own green row; the market price (or, without one, the halfway
 * price) and today's price in blue; decline in red. Options with the same price are merged.
 */
export const approvalButtons = (key: string, options?: PriceOptions | null): { inline_keyboard: Button[][] } => {
  const price = (d: Decision) => (options?.[d] ? money(options[d].price) : "");
  const same = (a: Decision, b: Decision) => !!options?.[a] && !!options[b] && Math.abs(options[a].price - options[b].price) < 0.005;

  const second: Button[] = [];
  const keepIsMarket = same("absorb", "market");
  if (options?.market) {
    if (!same("market", "pass") && !keepIsMarket) second.push({ text: `Market  ${price("market")}`, callback_data: `mk:${key}`, style: "primary" });
  } else if (!same("split", "pass")) second.push({ text: `Split  ${price("split")}`, callback_data: `sp:${key}`, style: "primary" });
  if (!same("absorb", "pass") && (options?.market || !same("absorb", "split")))
    second.push({ text: `Keep  ${price("absorb")}${keepIsMarket ? " (market)" : ""}`, callback_data: `ab:${key}`, style: "primary" });
  return {
    inline_keyboard: [
      [{ text: `✓  Approve ${price("pass")}`.trimEnd(), callback_data: `pa:${key}`, style: "success" }],
      ...(second.length ? [second] : []),
      [{ text: "Decline", callback_data: `rj:${key}`, style: "danger" }],
    ],
  };
};

/**
 * Replaces a card's text and removes its buttons. Photo cards have a caption instead of text,
 * so when Telegram says there is no text to edit, the caption is edited.
 */
export async function editCard(messageId: number, text: string, chatId?: number | string) {
  if (!telegramReady()) return;
  const base = { chat_id: chatId ?? requireEnv("OWNER_CHAT_ID"), message_id: messageId, parse_mode: "HTML", reply_markup: { inline_keyboard: [] } };
  try {
    await tg("editMessageText", { ...base, text });
  } catch (e) {
    if (/no text in the message|message can't be edited|there is no text/i.test(String(e))) {
      try {
        await tg("editMessageCaption", { ...base, caption: text.slice(0, 1024) });
        return;
      } catch (e2) {
        console.warn("editCard caption", e2);
        return;
      }
    }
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
