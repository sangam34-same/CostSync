/**
 * processSupplierInput(): every channel (Gmail, Telegram photo/PDF/text, WhatsApp,
 * pasted demo email) ends here, so behaviour is identical whatever the source.
 *
 * read/extract -> match -> calculate -> market -> psychology -> save pending -> ask owner
 */
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { settings } from "./env";
import { audit } from "./audit";
import { extractFromInput, type SupplierInput } from "./extract";
import { matchLines } from "./match";
import { newCostFrom, passOnPrice } from "./pricing";
import { applyEnding } from "./psychology";
import { checkMarket, type MarketResult } from "./market";
import { convertCost, normaliseCurrency, verifyQuote } from "./verify";
import { DECISION_LABEL, priceOptions, type Decision } from "./decisions";
import { approve, createPending, reject, setTelegramMessage, type DecisionResult } from "./pending";
import { copiesFor, listJudges, saveCopy } from "./judges";
import { approvalButtons, cardCaption, cardText, editCard, editCardPhoto, escapeHtml, money, sendOwner, sendOwnerPhoto } from "./telegram";
import { renderCardPng, type CardInput } from "./card-image";

export type PipelineResult = {
  proposals: { pendingId: string; sku: string; oldPrice: number; proposedPrice: number }[];
  unchanged: string[];
  unmatched: string[];
  /** Lines dropped by a trust check (quote or currency), with the reason. */
  skipped: string[];
  error?: string;
};

/** How many market searches run at once, so a long price list finishes inside the time limit. */
const MARKET_BATCH = 5;

/** `replyTo`: the chat that sent the message (a judge); notes about it go there. Default: the owner. */
export async function processSupplierInput(input: SupplierInput, source: string, replyTo?: number): Promise<PipelineResult> {
  const tell = (text: string) => sendOwner(text, {}, replyTo);
  const result: PipelineResult = { proposals: [], unchanged: [], unmatched: [], skipped: [] };

  let extraction, sourceText: string | null;
  try {
    ({ extraction, sourceText } = await extractFromInput(input));
  } catch (e) {
    result.error = String(e instanceof Error ? e.message : e);
    await audit("extract_failed", "agent", { source, error: result.error });
    await tell(`⚠️ Could not read the supplier ${escapeHtml(source)} message. Nothing was changed.\n<i>${escapeHtml(result.error.slice(0, 300))}</i>`);
    return result;
  }
  await audit("extracted", "agent", { source, supplier: extraction.supplier, items: extraction.items.length });

  if (extraction.items.length === 0) {
    await tell(`ℹ️ Read a ${escapeHtml(source)} message but found no price changes.`);
    return result;
  }

  const products = await db().select().from(schema.products);
  const { matched, unmatched } = matchLines(extraction.items, products);
  result.unmatched = unmatched.map((u) => (u.code ? `${u.code} ${u.name}` : u.name));

  const vatPct = settings.vatPct();
  const ending = settings.priceEnding();
  const shopCurrency = settings.currency();
  const rates = settings.fxRates();

  const work: { line: (typeof matched)[number]["line"]; product: (typeof matched)[number]["product"]; newCost: number }[] = [];
  for (const { line, product } of matched) {
    // Trust check: the number must be in the quoted line, and the line in the message.
    const check = verifyQuote(line, sourceText);
    if (!check.ok) {
      result.skipped.push(`${product.name}: ${check.reason}`);
      await audit("line_dropped", "agent", { source, reason: check.reason, quote: line.quote ?? null }, product.sku);
      continue;
    }
    // Absolute costs in another currency are converted; with no rate the line is skipped.
    let supplierCost = line.new_cost ?? null;
    if (supplierCost != null) {
      supplierCost = convertCost(supplierCost, extraction.currency ?? null, shopCurrency, rates);
      if (supplierCost == null) {
        const reason = `no exchange rate for ${normaliseCurrency(extraction.currency) ?? extraction.currency} (set FX_RATES)`;
        result.skipped.push(`${product.name}: ${reason}`);
        await audit("line_dropped", "agent", { source, reason }, product.sku);
        continue;
      }
    }
    const newCost = newCostFrom(
      product.cost,
      { newCost: supplierCost, pctChange: line.pct_change ?? null },
      { vatIncluded: extraction.vat_included ?? null, vatPct },
    );
    if (newCost === null || Math.abs(newCost - product.cost) < 0.005) {
      result.unchanged.push(product.sku);
      continue;
    }
    work.push({ line, product, newCost });
  }

  const markets = new Map<string, MarketResult>();
  const toCheck = [...new Map(work.map((w) => [w.product.sku, w.product])).values()];
  for (let i = 0; i < toCheck.length; i += MARKET_BATCH) {
    await Promise.all(
      toCheck.slice(i, i + MARKET_BATCH).map(async (product) => {
        try {
          markets.set(product.sku, await checkMarket(product));
        } catch (e) {
          markets.set(product.sku, { source: "none", offers: [], lowest: null, note: `Market check failed: ${String(e).slice(0, 120)}` });
        }
      }),
    );
  }

  for (const { line, product, newCost } of work) {
    // Keep today's margin when the cost moves (never below the minimum margin).
    const base = passOnPrice({ oldPrice: product.price, oldCost: product.cost, newCost, minMarginPct: product.minMarginPct, vatPct });
    const market = markets.get(product.sku)!;
    // Every option goes through the price guard: never below the minimum margin,
    // and under the lowest competitor whenever that margin allows it.
    const options = priceOptions({
      oldPrice: product.price,
      proposedPrice: applyEnding(base, ending),
      newCost,
      vatPct,
      minMarginPct: product.minMarginPct,
      ending,
      lowestMarket: market.lowest,
    });
    const proposed = options.pass.price;
    const label = options.pass.label;

    const pending = await createPending({
      sku: product.sku,
      oldCost: product.cost,
      newCost,
      oldPrice: product.price,
      proposedPrice: proposed,
      offerLabel: label,
      market,
      source,
      supplier: extraction.supplier ?? null,
      quote: line.quote ?? null,
      options,
    });

    try {
      const buttons = approvalButtons(pending.id, options);
      let msg: { message_id: number } | null = null;
      let png: Buffer | null = null;
      const caption = cardCaption(pending, product.name, market);
      const textCard = cardText(pending, product.name, market, undefined, product.minMarginPct, product.unitsPerMonth);
      // The designed image card first; the text card if drawing or uploading fails.
      try {
        png = await renderCardPng(cardInput(pending, product, market));
        msg = await sendOwnerPhoto(png, caption, { reply_markup: buttons });
      } catch (imgErr) {
        console.warn("image card failed, sending text card", imgErr);
        png = null;
        msg = await sendOwner(textCard, { reply_markup: buttons });
      }
      if (msg) await setTelegramMessage(pending.id, msg.message_id);
      // Demo judges get the same card, so they can approve from their own Telegram.
      for (const j of await listJudges()) {
        try {
          const copy = png ? await sendOwnerPhoto(png, caption, { reply_markup: buttons }, j.chatId) : await sendOwner(textCard, { reply_markup: buttons }, j.chatId);
          if (copy) await saveCopy(pending.id, j.chatId, copy.message_id);
        } catch (e) {
          console.warn("card to judge failed", j.chatId, e);
        }
      }
    } catch (e) {
      console.error("sending approval card failed", e);
      await audit("card_send_failed", "agent", { pending_id: pending.id, error: String(e) }, product.sku);
    }
    result.proposals.push({ pendingId: pending.id, sku: product.sku, oldPrice: product.price, proposedPrice: proposed });
  }

  if (result.unchanged.length) {
    await tell(`ℹ️ Same cost as today, so no price change is needed: ${result.unchanged.map(escapeHtml).join(", ")}`);
  }
  if (result.skipped.length) {
    await tell(
      `🛑 ${result.skipped.length} line(s) failed a check and were not used:\n` +
        result.skipped.map((u) => `  • ${escapeHtml(u)}`).join("\n"),
    );
  }
  if (result.unmatched.length) {
    await audit("lines_unmatched", "agent", { source, count: result.unmatched.length });
    await tell(
      `ℹ️ <b>Not in your catalogue</b> · ${result.unmatched.length === 1 ? "1 line" : `${result.unmatched.length} lines`} skipped, no price changed\n` +
        result.unmatched.map((u) => `  • ${escapeHtml(u)}`).join("\n") +
        `\n<i>Add the product in the owner panel if you want CostSync to track it.</i>`,
    );
  }
  return result;
}

export type Action = Decision | "reject";

/** Shared by the Telegram buttons and the owner panel. Edits the card either way. */
export async function decide(key: string, action: Action, actor: string): Promise<DecisionResult> {
  const res = await applyDecision(key, action, actor);
  await refreshDecidedCard(res, action, actor);
  return res;
}

/** Saves the decision only (fast, one SQL statement): the shop price changes here. */
export async function applyDecision(key: string, action: Action, actor: string): Promise<DecisionResult> {
  return action === "reject" ? reject(key, actor) : approve(key, actor, action);
}

/** Redraws the Telegram card as a receipt (image with banner, or text). Slow: run it after replying. */
export async function refreshDecidedCard(res: DecisionResult, action: Action, actor: string): Promise<void> {
  if (res.ok) {
    const row = res.row;
    let name = row.productName;
    if (!name) {
      const [p] = await db().select({ name: schema.products.name }).from(schema.products).where(eqSku(row.sku));
      name = p?.name ?? row.sku;
    }
    if (row.telegramMessageId) {
      const status =
        action === "reject"
          ? `✕ <b>Declined</b> · price and cost unchanged\n<i>${escapeHtml(actor)}</i>`
          : `✓ <b>${({ pass: "Approved", split: "Split approved", absorb: "Kept price" } as const)[action]}</b> · ` +
            (row.finalPrice != null && Math.abs(row.finalPrice - row.oldPrice) >= 0.005
              ? `live price <b>${money(row.finalPrice)}</b> <i>(was ${money(row.oldPrice)})</i>`
              : `live price stays <b>${money(row.oldPrice)}</b>, cost updated`) +
            `\n<i>${escapeHtml(actor)}</i>`;
      const text = cardText(row, name, (row.market as MarketResult) ?? null, status);
      // Photo cards get the approved / declined version of the image; text cards are edited.
      // The owner card and every judge copy are redrawn.
      const targets: { id: number; chatId?: number }[] = [
        { id: row.telegramMessageId },
        ...(await copiesFor(row.id)).map((c) => ({ id: c.messageId, chatId: c.chatId })),
      ];
      let png: Buffer | null = null;
      try {
        const [product] = await db().select().from(schema.products).where(eqSku(row.sku));
        if (!row.options || !product) throw new Error("no options or product");
        png = await renderCardPng(cardInput(row, product, (row.market as MarketResult) ?? null), {
          kind: action === "reject" ? "declined" : "approved",
          title:
            action === "reject"
              ? "Declined · nothing changed"
              : `${({ pass: "Approved", split: "Split approved", absorb: "Price kept" } as const)[action]} · live price ${money(row.finalPrice ?? row.oldPrice)}`,
          detail: action === "reject" ? `by ${actor}` : `was ${money(row.oldPrice)} · by ${actor}`,
        });
      } catch (e) {
        console.warn("receipt image failed, editing text instead", e);
      }
      for (const t of targets) {
        try {
          if (png) await editCardPhoto(t.id, png, text, undefined, t.chatId);
          else await editCard(t.id, text, t.chatId);
        } catch (e) {
          console.warn("receipt edit failed, editing text instead", e);
          await editCard(t.id, text, t.chatId);
        }
      }
    }
  }
}

const eqSku = (sku: string) => eq(schema.products.sku, sku);

/** The data the card image needs, from a pending row and its product. */
function cardInput(
  row: { sku: string; supplier?: string | null; oldCost: number; newCost: number; oldPrice: number; options?: unknown; quote?: string | null },
  product: { name: string; minMarginPct: number; unitsPerMonth?: number | null },
  market: MarketResult | null,
): CardInput {
  return {
    sku: row.sku,
    productName: product.name,
    supplier: row.supplier ?? null,
    oldCost: row.oldCost,
    newCost: row.newCost,
    oldPrice: row.oldPrice,
    options: row.options as CardInput["options"],
    market,
    minMarginPct: product.minMarginPct,
    unitsPerMonth: product.unitsPerMonth,
    quoteVerified: !!row.quote,
  };
}
