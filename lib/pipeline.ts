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
import { newCostFrom, priceFromCost } from "./pricing";
import { applyEnding, offerLabel } from "./psychology";
import { checkMarket, type MarketResult } from "./market";
import { convertCost, normaliseCurrency, verifyQuote } from "./verify";
import { DECISION_LABEL, priceOptions, type Decision } from "./decisions";
import { approve, createPending, reject, setTelegramMessage, type DecisionResult } from "./pending";
import { approvalButtons, cardText, editCard, escapeHtml, sendOwner } from "./telegram";

export type PipelineResult = {
  proposals: { pendingId: string; sku: string; oldPrice: number; proposedPrice: number }[];
  unchanged: string[];
  unmatched: string[];
  /** Lines dropped by a trust check (quote or currency), with the reason. */
  skipped: string[];
  error?: string;
};

export async function processSupplierInput(input: SupplierInput, source: string): Promise<PipelineResult> {
  const result: PipelineResult = { proposals: [], unchanged: [], unmatched: [], skipped: [] };

  let extraction, sourceText: string | null;
  try {
    ({ extraction, sourceText } = await extractFromInput(input));
  } catch (e) {
    result.error = String(e instanceof Error ? e.message : e);
    await audit("extract_failed", "agent", { source, error: result.error });
    await sendOwner(`⚠️ Could not read the supplier ${escapeHtml(source)} message. Nothing was changed.\n<i>${escapeHtml(result.error.slice(0, 300))}</i>`);
    return result;
  }
  await audit("extracted", "agent", { source, supplier: extraction.supplier, items: extraction.items.length });

  if (extraction.items.length === 0) {
    await sendOwner(`ℹ️ Read a ${escapeHtml(source)} message but found no price changes.`);
    return result;
  }

  const products = await db().select().from(schema.products);
  const { matched, unmatched } = matchLines(extraction.items, products);
  result.unmatched = unmatched.map((u) => (u.code ? `${u.code} ${u.name}` : u.name));

  const vatPct = settings.vatPct();
  const ending = settings.priceEnding();
  const shopCurrency = settings.currency();
  const rates = settings.fxRates();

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

    const base = priceFromCost({ cost: newCost, minMarginPct: product.minMarginPct, vatPct });
    let market: MarketResult;
    try {
      market = await checkMarket(product);
    } catch (e) {
      market = { source: "none", offers: [], lowest: null, note: `Market check failed: ${String(e).slice(0, 120)}` };
    }
    const proposed = applyEnding(base, ending);
    const label = offerLabel({ oldPrice: product.price, newPrice: proposed, lowestMarket: market.lowest });
    const options = priceOptions({
      oldPrice: product.price,
      proposedPrice: proposed,
      newCost,
      vatPct,
      minMarginPct: product.minMarginPct,
      ending,
      lowestMarket: market.lowest,
    });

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
      const msg = await sendOwner(cardText(pending, product.name, market, undefined, product.minMarginPct), {
        reply_markup: approvalButtons(pending.id, options),
      });
      if (msg) await setTelegramMessage(pending.id, msg.message_id);
    } catch (e) {
      console.error("sending approval card failed", e);
      await audit("card_send_failed", "agent", { pending_id: pending.id, error: String(e) }, product.sku);
    }
    result.proposals.push({ pendingId: pending.id, sku: product.sku, oldPrice: product.price, proposedPrice: proposed });
  }

  if (result.skipped.length) {
    await sendOwner(
      `🛑 ${result.skipped.length} line(s) failed a check and were not used:\n` +
        result.skipped.map((u) => `  • ${escapeHtml(u)}`).join("\n"),
    );
  }
  if (result.unmatched.length) {
    await audit("lines_unmatched", "agent", { source, count: result.unmatched.length });
    await sendOwner(
      `❓ ${result.unmatched.length} supplier line(s) did not match a product and were skipped:\n` +
        result.unmatched.map((u) => `  • ${escapeHtml(u)}`).join("\n"),
    );
  }
  return result;
}

export type Action = Decision | "reject";

/** Shared by the Telegram buttons and the owner panel. Edits the card either way. */
export async function decide(key: string, action: Action, actor: string): Promise<DecisionResult> {
  const res = action === "reject" ? await reject(key, actor) : await approve(key, actor, action);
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
          ? `❌ <b>Rejected</b> by ${escapeHtml(actor)}. Nothing changed.`
          : `✅ <b>${DECISION_LABEL[action]}</b> by ${escapeHtml(actor)}. ` +
            (row.finalPrice != null && Math.abs(row.finalPrice - row.oldPrice) >= 0.005
              ? `Shop price is now ${settings.currency()} ${row.finalPrice.toFixed(2)}.`
              : `Shop price unchanged; cost updated.`);
      await editCard(row.telegramMessageId, cardText(row, name, (row.market as MarketResult) ?? null, status));
    }
  }
  return res;
}

const eqSku = (sku: string) => eq(schema.products.sku, sku);
