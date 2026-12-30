/**
 * processSupplierInput(): every channel (Gmail, Telegram photo/PDF/text, WhatsApp,
 * pasted demo email) ends here, so behaviour is identical whatever the source.
 *
 * read/extract -> match -> new cost -> market -> best price -> save pending -> ask owner
 */
import { eq } from "drizzle-orm";
import { db, schema } from "./db";
import { settings } from "./env";
import { audit } from "./audit";
import { extractFromInput, type SupplierInput } from "./extract";
import { matchLines } from "./match";
import { newCostFrom } from "./pricing";
import { chooseBestPrices } from "./best-price";
import { checkMarket, type MarketResult } from "./market";
import { convertCost, normaliseCurrency, verifyQuote } from "./verify";
import { priceOptions, type Decision } from "./decisions";
import { approve, createPending, reject, setTelegramMessage, type DecisionResult } from "./pending";
import { copiesFor, listJudges, saveCopy } from "./judges";
import { approvalButtons, cardText, editCard, escapeHtml, money, notifyPriceChanged, sendOwner } from "./telegram";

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

/** For a message with several parts (an email with files), so the owner gets one card per change and no needless notes. */
export type PartOptions = {
  /** Do not say "no price changes found" for this part; the caller says it once for the whole message. */
  quiet?: boolean;
  /** Changes already proposed from this message. The same product at the same cost is not proposed twice. */
  seen?: Set<string>;
};

/** True when nothing at all was found in a part: no change, no known product, no failed line, no error. */
export const foundNothing = (r: PipelineResult) =>
  !r.error && !r.proposals.length && !r.unchanged.length && !r.unmatched.length && !r.skipped.length;

/** What a person sees when a message could not be read. */
export const readProblem = (detail: string) =>
  /all AI providers failed|429|rate.?limit|timeout|timed out|aborted/i.test(detail)
    ? "The AI reader is busy right now, so nothing was changed. Please send the message again in a minute."
    : "I could not read that message, so nothing was changed. Please send it again, or type the product and its new price.";

/** `replyTo`: the chat that sent the message (a judge); notes about it go there. Default: the owner. */
export async function processSupplierInput(input: SupplierInput, source: string, replyTo?: number, part: PartOptions = {}): Promise<PipelineResult> {
  const seen = part.seen ?? new Set<string>();
  const tell = (text: string) => sendOwner(text, {}, replyTo);
  const result: PipelineResult = { proposals: [], unchanged: [], unmatched: [], skipped: [] };

  let extraction, sourceText: string | null;
  try {
    ({ extraction, sourceText } = await extractFromInput(input));
  } catch (e) {
    const detail = String(e instanceof Error ? e.message : e);
    // The technical reason can name accounts and services, so it goes to the owner's log only.
    await audit("extract_failed", "agent", { source, error: detail.slice(0, 1_000) });
    result.error = readProblem(detail);
    await tell(`⚠️ ${result.error}`);
    return result;
  }
  await audit("extracted", "agent", { source, supplier: extraction.supplier, items: extraction.items.length });

  if (extraction.items.length === 0) {
    if (part.quiet) return result;
    await tell(
      sourceText === null
        ? "ℹ️ I could not find a product with a clear unit price in this picture. Nothing was changed.\nPlease send a sharp, straight photo that shows the product names and unit prices."
        : `ℹ️ Read a ${escapeHtml(source)} message but found no price changes.`,
    );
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
    if (newCost !== null && extraction.supplier) await audit("supplier_price", "agent", { supplier: extraction.supplier, cost: newCost }, product.sku);
    if (newCost === null || Math.abs(newCost - product.cost) < 0.005) {
      result.unchanged.push(product.sku);
      continue;
    }
    const key = `${product.sku}:${newCost.toFixed(2)}`;
    if (seen.has(key)) continue;
    seen.add(key);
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

  // Code lists the safe prices (profitable, not above the market); the AI picks the best of them.
  const best = await chooseBestPrices(
    work.map(({ product, newCost }) => ({
      sku: product.sku,
      name: product.name,
      oldPrice: product.price,
      oldCost: product.cost,
      newCost,
      minMarginPct: product.minMarginPct,
      unitsPerMonth: product.unitsPerMonth,
      vatPct,
      ending,
      lowestMarket: markets.get(product.sku)!.lowest,
      typicalMarket: markets.get(product.sku)!.typical,
    })),
  );

  for (const { line, product, newCost } of work) {
    const market = markets.get(product.sku)!;
    const choice = best.get(product.sku)!;
    // Every option goes through the price guard: never below the minimum margin,
    // and under the lowest competitor whenever that margin allows it.
    const options = priceOptions({
      oldPrice: product.price,
      proposedPrice: choice.price,
      newCost,
      vatPct,
      minMarginPct: product.minMarginPct,
      ending,
      lowestMarket: market.lowest,
      typicalMarket: market.typical,
    });
    options.pass.reason = choice.reason;
    options.pass.byAi = choice.by === "ai";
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
      const card = cardText(pending, product.name, market, undefined, product.minMarginPct, sourceText === null);
      const msg = await sendOwner(card, { reply_markup: buttons });
      if (msg) await setTelegramMessage(pending.id, msg.message_id);
      // Demo judges get the same card, so they can approve from their own Telegram.
      for (const j of await listJudges()) {
        try {
          const copy = await sendOwner(card, { reply_markup: buttons }, j.chatId);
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

/** Turns the Telegram card and every judge copy into a short receipt, then says that the shop price changed. Run it after replying. */
export async function refreshDecidedCard(res: DecisionResult, action: Action, actor: string): Promise<void> {
  if (res.ok) {
    const row = res.row;
    let name = row.productName;
    if (!name) {
      const [p] = await db().select({ name: schema.products.name }).from(schema.products).where(eqSku(row.sku));
      name = p?.name ?? row.sku;
    }
    const copies = await copiesFor(row.id);
    if (row.telegramMessageId) {
      const status =
        action === "reject"
          ? `✕ <b>Declined</b> · price and cost unchanged\n<i>${escapeHtml(actor)}</i>`
          : `✓ <b>${({ pass: "Approved", market: "Market price approved", split: "Split approved", absorb: "Kept price" } as const)[action]}</b> · ` +
            (row.finalPrice != null && Math.abs(row.finalPrice - row.oldPrice) >= 0.005
              ? `live price <b>${money(row.finalPrice)}</b> <i>(was ${money(row.oldPrice)})</i>`
              : `live price stays <b>${money(row.oldPrice)}</b>, cost updated`) +
            `\n<i>${escapeHtml(actor)}</i>`;
      const text = cardText(row, name, (row.market as MarketResult) ?? null, status);
      await editCard(row.telegramMessageId, text);
      for (const c of copies) await editCard(c.messageId, text, c.chatId);
    }
    if (action !== "reject" && row.finalPrice != null) {
      await notifyPriceChanged(name, row.oldPrice, row.finalPrice, [undefined, ...copies.map((c) => c.chatId)]);
    }
  }
}

const eqSku = (sku: string) => eq(schema.products.sku, sku);
