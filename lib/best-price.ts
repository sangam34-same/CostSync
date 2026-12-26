/**
 * The best price for a product after a cost change.
 *
 * Code works out the safe prices: each earns the minimum margin on the new cost, and none is above
 * the market price (unless even the lowest profitable price is above it). The AI then picks the one
 * that is best for the shop and its customers and says why. It can only choose from the list, so it
 * can never invent a price; if it fails or answers anything else, code picks.
 */
import { z } from "zod";
import { jsonFromText } from "./ai";
import { priceGuard } from "./decisions";
import { passOnPrice } from "./pricing";
import { applyEnding, endingBelow } from "./psychology";

export type BestPriceInput = {
  sku: string;
  name: string;
  oldPrice: number;
  oldCost: number;
  newCost: number;
  minMarginPct: number;
  unitsPerMonth?: number | null;
  vatPct: number;
  ending: string;
  lowestMarket?: number | null;
  typicalMarket?: number | null;
};

export type SafePrices = {
  /** Allowed prices, lowest first. */
  prices: number[];
  /** The choice made by code: keep today's margin, but never above the market. */
  fallback: number;
};

export type BestPrice = { price: number; reason: string; by: "ai" | "rules" };

export function safePrices(p: BestPriceInput): SafePrices {
  const { vatPct, minMarginPct, ending } = p;
  const guard = priceGuard({ cost: p.newCost, vatPct, minMarginPct, ending, lowestMarket: p.lowestMarket });
  const keepMargin = applyEnding(passOnPrice({ oldPrice: p.oldPrice, oldCost: p.oldCost, newCost: p.newCost, minMarginPct, vatPct }), ending);
  // Customers never pay for more than the supplier's change, and never more than the market price.
  const limits = [Math.max(keepMargin, p.oldPrice)];
  if (guard.canBeatMarket && guard.cap != null) limits.push(guard.cap);
  if (p.typicalMarket) limits.push(endingBelow(p.typicalMarket + 0.01, ending) ?? 0);
  const top = Math.max(guard.floor, Math.min(...limits));
  // When the supplier gets cheaper, customers get the saving but the shop earns no less per sale than today.
  const bottom = p.newCost < p.oldCost ? Math.max(guard.floor, Math.min(keepMargin, top)) : guard.floor;
  const inRange = (n: number) => n >= bottom - 0.001 && n <= top + 0.001;
  const prices = [...new Set([bottom, p.oldPrice, keepMargin, applyEnding((bottom + top) / 2, ending), top].filter(inRange))].sort((a, b) => a - b);
  return { prices, fallback: Math.min(Math.max(keepMargin, bottom), top) };
}

/** The reason when code chose, or when the AI's own words cannot be used. Always true for the price. */
export function plainReason(p: BestPriceInput, price: number): string {
  if (p.typicalMarket && price > p.typicalMarket) return `Similar products sell for less, so this is the lowest price that keeps your ${p.minMarginPct}% margin.`;
  const market = p.typicalMarket ? " and is not above the market price" : "";
  if (Math.abs(price - p.oldPrice) < 0.005) return `Customers pay the same as today, it still earns a profit${market}.`;
  return `It keeps a healthy profit${market}.`;
}

const Reply = z.object({ choices: z.array(z.object({ sku: z.string(), price: z.coerce.number(), reason: z.string().nullish() })) });

export const BEST_PRICE_PROMPT = `You are the pricing adviser of a small shop. A supplier changed its cost. For each product,
choose the BEST selling price from "allowed_prices" only. Good for the shop: healthy profit, close to today's
margin. Good for customers: fair next to the market price and no needless jump from today's price.
How to choose:
- Normally take the highest allowed price that customers will still find fair next to the market price.
- If that price is close to or above the market price, or is a jump of more than about 12%, take a lower allowed price.
- If the supplier's cost went down, share the saving with customers.
Return ONLY JSON: {"choices": [{"sku": string, "price": number, "reason": string}]}
"price" must be copied exactly from that product's "allowed_prices". "reason" is one short, simple sentence
for the shop owner (max 16 words) about profit and customers. No numbers in the reason.`;

/** How many products go into one AI question. */
const BATCH = 10;

/** Best price for every product of a bill. Never throws. */
export async function chooseBestPrices(items: BestPriceInput[]): Promise<Map<string, BestPrice>> {
  const safe = new Map(items.map((i) => [i.sku, safePrices(i)]));
  const best = new Map<string, BestPrice>(items.map((i) => [i.sku, { price: safe.get(i.sku)!.fallback, reason: plainReason(i, safe.get(i.sku)!.fallback), by: "rules" }]));

  // With a single safe price there is nothing to choose.
  const ask = items.filter((i) => safe.get(i.sku)!.prices.length > 1);
  const batches = Array.from({ length: Math.ceil(ask.length / BATCH) }, (_, n) => ask.slice(n * BATCH, (n + 1) * BATCH));
  await Promise.all(
    batches.map(async (batch) => {
      try {
        const question = batch.map((i) => ({
          sku: i.sku,
          product: i.name,
          old_cost: i.oldCost,
          new_cost: i.newCost,
          price_today: i.oldPrice,
          market_price: i.typicalMarket ?? null,
          cheapest_competitor: i.lowestMarket ?? null,
          sold_per_month: i.unitsPerMonth ?? null,
          allowed_prices: safe.get(i.sku)!.prices,
        }));
        const reply = Reply.parse(await jsonFromText(BEST_PRICE_PROMPT, JSON.stringify(question)));
        for (const c of reply.choices) {
          const item = batch.find((i) => i.sku === c.sku);
          const price = item && safe.get(item.sku)!.prices.find((x) => Math.abs(x - c.price) < 0.005);
          if (!item || price === undefined) continue; // not from the list: keep the code's choice
          const words = (c.reason ?? "").replace(/\s+/g, " ").trim();
          // Numbers belong to code. A reason with digits, or a long one, is replaced by the plain one.
          const usable = words.length >= 10 && words.length <= 140 && !/\d/.test(words) && !(item.typicalMarket && price > item.typicalMarket);
          best.set(item.sku, { price, reason: usable ? words : plainReason(item, price), by: "ai" });
        }
      } catch (e) {
        console.warn("best price: AI not available, using the rules", e);
      }
    }),
  );
  return best;
}
