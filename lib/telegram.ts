/** Thin Telegram Bot API client. */
import { env, requireEnv, settings } from "./env";
import type { PendingChange } from "./schema";
import type { MarketResult } from "./market";
import { pctChange } from "./pricing";
import { DECISIONS, DECISION_LABEL, priceGuard, type Decision, type PriceOptions } from "./decisions";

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

/** Short amounts for tight table columns: €940, €1.2k, €18k. */
export function moneyShort(n: number, currency = settings.currency()): string {
  const sym = SYMBOL[currency.toUpperCase()] ?? `${currency} `;
  const sign = n < 0 ? "−" : "";
  const a = Math.abs(n);
  const body = a >= 10_000 ? `${Math.round(a / 1000)}k` : a >= 1000 ? `${(a / 1000).toFixed(1)}k` : `${Math.round(a)}`;
  return `${sign}${sym}${body}`;
}

/** Profit per unit at a shelf price (VAT taken out), in the shop currency. */
export const unitProfit = (price: number, cost: number, vatPct = settings.vatPct()) => price / (1 + vatPct / 100) - cost;

/**
 * One sentence that explains the recommendation in plain words: what the supplier did and
 * what the recommended price does for the customer and for the shop's margin.
 */
export function recommendationWhy(p: { oldCost: number; newCost: number; oldPrice: number }, rec: { price: number; marginPct: number; adjusted?: string | null }): string {
  const costUp = p.newCost > p.oldCost;
  const priceMove = change(p.oldPrice, rec.price);
  if (rec.adjusted?.includes("competitor")) return `Priced just under the cheapest rival while keeping a ${rec.marginPct.toFixed(1)}% margin.`;
  if (Math.abs(rec.price - p.oldPrice) < 0.005) return `No price change needed: margin is ${rec.marginPct.toFixed(1)}% at today's price.`;
  if (costUp) return `Cost rose, so the price moves ${priceMove} to protect your ${rec.marginPct.toFixed(1)}% margin.`;
  return `Supplier saving passed to customers: price ${priceMove}, your profit per unit protected.`;
}

/**
 * The approval card, built around one decision:
 *   1. what happened (the supplier's change),
 *   2. what CostSync recommends and why, in one sentence,
 *   3. what each option does to margin and monthly profit, as a small aligned table,
 *   4. where that leaves the shop against rivals.
 * Market list, the supplier's exact line and any adjustments fold into an expandable section.
 * With a status line (after a decision) it shrinks to a one-glance receipt.
 */
export function cardText(
  p: Pick<PendingChange, "sku" | "oldCost" | "newCost" | "oldPrice" | "proposedPrice" | "offerLabel" | "source"> &
    Partial<Pick<PendingChange, "supplier" | "quote" | "options">>,
  productName: string,
  market: MarketResult | null,
  statusLine?: string,
  minMarginPct?: number,
  unitsPerMonth?: number | null,
): string {
  const verified = p.quote ? "  ✓" : "";
  const head = [
    `<b>${escapeHtml(productName)}</b>`,
    `<code>${escapeHtml(p.sku)}</code>${p.supplier ? `  ·  ${escapeHtml(p.supplier)}` : ""}${verified}`,
    "",
    `Supplier cost  ${money(p.oldCost)} → ${money(p.newCost)}  <b>${change(p.oldCost, p.newCost)}</b>`,
  ];

  // Receipt after a decision: no table, no details, just the outcome.
  if (statusLine) return [...head, "", statusLine].join("\n");

  const lines = [...head];
  const vat = settings.vatPct();

  if (p.options) {
    const rec = p.options.pass;
    lines.push("", `<b>Recommended  ${money(rec.price)}</b>  <i>(now ${money(p.oldPrice)})</i>`, `<i>${escapeHtml(recommendationWhy(p, rec))}</i>`);

    // Options table: margin, and monthly profit against today when sales volume is known.
    const units = unitsPerMonth && unitsPerMonth > 0 ? unitsPerMonth : null;
    const today = units ? unitProfit(p.oldPrice, p.oldCost, vat) * units : null;
    const rows = DECISIONS.map((d) => {
      const o = p.options![d];
      const mark = d === "pass" ? "★" : " ";
      const label = ({ pass: "Approve", split: "Split", absorb: "Keep" } as const)[d].padEnd(7);
      let tail = "";
      if (units && today != null) {
        const month = unitProfit(o.price, p.newCost, vat) * units;
        const delta = month - today;
        tail = `  ${((delta >= 0 ? "+" : "") + moneyShort(delta)).padStart(6)}`;
      }
      return `${mark} ${label}${money(o.price).padStart(9)}  ${o.marginPct.toFixed(1).padStart(5)}%${tail}`;
    });
    const header = `  ${"".padEnd(7)}${"Price".padStart(9)}  Margin${units ? "    Δ/mo" : ""}`;
    lines.push(`<pre>${escapeHtml([header, ...rows].join("\n"))}</pre>`);
    if (units && today != null) lines.push(`<i>Δ/mo = change in monthly profit vs. today (${moneyShort(today)}/mo at ~${units} sold).</i>`);
  } else if (p.offerLabel) lines.push(`Offer: ${escapeHtml(p.offerLabel)}`);

  // Where the recommendation sits against rivals, and the profit rule.
  if (minMarginPct != null && p.options) {
    const rec = p.options.pass.price;
    if (market?.lowest != null) {
      const g = priceGuard({ cost: p.newCost, vatPct: vat, minMarginPct, ending: settings.priceEnding(), lowestMarket: market.lowest });
      if (rec < market.lowest) lines.push(`🟢 Cheaper than every rival (lowest ${money(market.lowest)})`);
      else if (g.canBeatMarket) lines.push(`🟡 Rivals from ${money(market.lowest)} · you can go to ${money(g.cap!)} safely`);
      else lines.push(`🟠 Rivals from ${money(market.lowest)} · matching them breaks your ${minMarginPct}% floor (${money(g.floor)})`);
    } else {
      lines.push(`⚪ No rival prices found · every option keeps ≥ ${minMarginPct}% margin`);
    }
  }

  // Details, folded away until tapped.
  const details: string[] = [];
  if (market?.offers.length) {
    details.push(`<b>Market</b> · ${market.source === "live" ? "live" : "saved prices"}`);
    for (const o of market.offers) details.push(`${escapeHtml(o.seller)}   ${money(o.price, o.currency)}`);
  } else if (market?.note) {
    details.push(`<b>Market</b> · ${escapeHtml(market.note)}`);
  }
  const notes = p.options ? DECISIONS.filter((d) => p.options![d].adjusted).map((d) => `${DECISION_LABEL[d]}: ${escapeHtml(p.options![d].adjusted!)}`) : [];
  if (notes.length) details.push("", "<b>Adjusted</b>", ...notes);
  if (p.quote) details.push("", "<b>Supplier wrote</b>", `“${escapeHtml(p.quote.replace(/^[-*•\s]+/, "").slice(0, 300))}”`, "✓ Line checked against the message");
  details.push("", `<i>Source: ${escapeHtml(p.source)}</i>`);
  lines.push(`<blockquote expandable>${details.join("\n")}</blockquote>`);

  return lines.join("\n");
}

/** Callback data: pa = pass on, sp = split, ab = absorb, rj = reject (ap = old "approve", same as pass). */
export const BUTTON_CODES = { pa: "pass", ap: "pass", sp: "split", ab: "absorb", rj: "reject" } as const;

/** Telegram inline-button colours (Bot API `style`): green, blue, red. */
type ButtonStyle = "success" | "primary" | "danger";
type Button = { text: string; callback_data: string; style?: ButtonStyle };

/**
 * Buttons: the recommended price on its own full-width green row, the two alternatives side by
 * side in blue, and decline in red. Options that land on the same price are merged.
 */
export const approvalButtons = (key: string, options?: PriceOptions | null): { inline_keyboard: Button[][] } => {
  const price = (d: Decision) => (options ? money(options[d].price) : "");
  const same = (a: Decision, b: Decision) => !!options && Math.abs(options[a].price - options[b].price) < 0.005;

  const second: Button[] = [];
  if (!same("split", "pass")) second.push({ text: `Split  ${price("split")}`, callback_data: `sp:${key}`, style: "primary" });
  if (!same("absorb", "pass") && !same("absorb", "split")) second.push({ text: `Keep  ${price("absorb")}`, callback_data: `ab:${key}`, style: "primary" });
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

/** Sends a photo (PNG bytes) to the owner with an HTML caption and optional buttons. */
export async function sendOwnerPhoto(png: Buffer, caption: string, extra: Record<string, unknown> = {}, chatId?: number | string) {
  if (!telegramReady()) return null;
  const form = new FormData();
  form.append("chat_id", String(chatId ?? requireEnv("OWNER_CHAT_ID")));
  form.append("caption", caption.slice(0, 1024));
  form.append("parse_mode", "HTML");
  for (const [k, v] of Object.entries(extra)) form.append(k, typeof v === "string" ? v : JSON.stringify(v));
  form.append("photo", new Blob([new Uint8Array(png)], { type: "image/png" }), "card.png");
  const res = await fetch(api("sendPhoto"), { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`telegram sendPhoto failed: ${data.description ?? res.status}`);
  return data.result as { message_id: number };
}

/** Swaps the picture of a photo card (e.g. to the approved version) and sets caption and buttons. */
export async function editCardPhoto(messageId: number, png: Buffer, caption: string, buttons: unknown = { inline_keyboard: [] }, chatId?: number | string) {
  if (!telegramReady()) return;
  const form = new FormData();
  form.append("chat_id", String(chatId ?? requireEnv("OWNER_CHAT_ID")));
  form.append("message_id", String(messageId));
  form.append("media", JSON.stringify({ type: "photo", media: "attach://card", caption: caption.slice(0, 1024), parse_mode: "HTML" }));
  form.append("reply_markup", JSON.stringify(buttons));
  form.append("card", new Blob([new Uint8Array(png)], { type: "image/png" }), "card.png");
  const res = await fetch(api("editMessageMedia"), { method: "POST", body: form, signal: AbortSignal.timeout(30_000) });
  const data = await res.json().catch(() => ({}));
  if (!data.ok) throw new Error(`telegram editMessageMedia failed: ${data.description ?? res.status}`);
}

/**
 * Short caption under the card image: the headline in text (for notifications and search),
 * and the details the picture leaves out, folded away.
 */
export function cardCaption(
  p: Pick<PendingChange, "sku" | "oldPrice" | "source"> & Partial<Pick<PendingChange, "quote" | "options">>,
  productName: string,
  market: MarketResult | null,
): string {
  const rec = p.options?.pass;
  const lines = [`<b>${escapeHtml(productName)}</b> · <code>${escapeHtml(p.sku)}</code>`];
  if (rec) lines.push(`Recommended <b>${money(rec.price)}</b> (now ${money(p.oldPrice)})`);
  const details: string[] = [];
  if (p.quote) details.push(`Supplier wrote: “${escapeHtml(p.quote.replace(/^[-*•\s]+/, "").slice(0, 200))}” ✓`);
  const notes = p.options ? DECISIONS.filter((d) => p.options![d].adjusted).map((d) => `${DECISION_LABEL[d]}: ${escapeHtml(p.options![d].adjusted!)}`) : [];
  details.push(...notes);
  if (market?.offers.length) details.push(`Rivals: ${market.offers.map((o) => `${escapeHtml(o.seller)} ${money(o.price, o.currency)}`).join(" · ")}`);
  else if (market?.note) details.push(escapeHtml(market.note));
  details.push(`<i>Source: ${escapeHtml(p.source)}</i>`);
  lines.push(`<blockquote expandable>${details.join("\n")}</blockquote>`);
  return lines.join("\n");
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
