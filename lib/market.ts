/**
 * Competitor prices: Serper Google Shopping first, stored competitor_prices as fallback.
 * The search asks for the product inside a price range around the shop price, so a $80 speaker is
 * compared with other $80-class speakers and not with a $5 one. Filtering: the title must match the
 * product, used items / cases / bundles are dropped, and prices far outside the range are ignored.
 */
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { env, settings } from "./env";
import { normalise } from "./match";
import { convertCost, normaliseCurrency } from "./verify";

export type Offer = { seller: string; price: number; currency: string; url?: string | null; title?: string | null };
export type MarketResult = {
  source: "live" | "stored" | "none";
  /** The few offers closest to the market price. */
  offers: Offer[];
  lowest: number | null;
  highest?: number | null;
  /** The market price: the middle (median) price of similar products. Null with fewer than 3. */
  typical?: number | null;
  /** How many similar offers the market price is based on. */
  count?: number;
  note?: string;
};

const EXCLUDE = /\b(used|refurbished|renewed|restored|pre[- ]?owned|open box|case|cover|skin|protector|bundle|combo|pack of|replacement)\b/i;
const KEEP = 3;
const MIN_FOR_TYPICAL = 3;
/** Offers outside this share of the shop price are a different class of product. */
export const BAND = { low: 0.6, high: 1.6 };

/** Same spelling for sizes: 55", 55 inch and 55 in -> 55in; 2 TB -> 2tb. */
const sizes = (s: string) =>
  normalise(s.replace(/(\d)\s*(?:["″”]|''|′′)/g, "$1 in "))
    .replace(/\b(\d+) ?(?:inches|inch|in)\b/g, "$1in")
    .replace(/\b(\d+) (tb|gb|mah|mp|hz|w)\b/g, "$1$2");

export function titleMatches(productName: string, title: string, threshold = 0.7): boolean {
  const want = sizes(productName).split(" ").filter(Boolean);
  if (want.length === 0) return false;
  const have = new Set(sizes(title).split(" "));
  // A size or model number must match exactly: 55 in is not 65 in.
  if (want.some((w) => /\d/.test(w) && !have.has(w))) return false;
  const hit = want.filter((w) => have.has(w)).length;
  return hit / want.length >= threshold;
}

export function parsePrice(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const m = raw.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

export type SerperItem = { title?: string; source?: string; link?: string; price?: string | number };

/** The currency written in a price string: "AED 79.00" -> AED, "€12" -> EUR. Null when none is written. */
export function priceCurrency(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const label = raw.replace(/[\d.,]+/g, " ").trim().split(/\s+/)[0];
  return label ? normaliseCurrency(label) : null;
}

/**
 * Pure: turns raw Serper shopping results into matching offers (cheapest per seller, cheapest first),
 * in the shop currency. With `refPrice` (the shop price), only offers in the same price class count.
 * Results come in the market country's currency (AED for "ae"). An offer in a currency with no
 * rate in FX_RATES is dropped, so it is never compared with the shop price at the wrong scale.
 */
export function filterOffers(
  productName: string,
  items: SerperItem[],
  shopCurrency: string,
  rates: Map<string, number> = new Map(),
  refPrice?: number,
): Offer[] {
  const seen = new Set<string>();
  return items
    .filter((i) => i.title && titleMatches(productName, i.title) && !EXCLUDE.test(i.title))
    .map((i) => {
      const raw = parsePrice(i.price);
      const converted = raw == null ? null : convertCost(raw, priceCurrency(i.price) ?? shopCurrency, shopCurrency, rates);
      return {
        seller: i.source?.trim() || "Unknown seller",
        price: converted == null ? NaN : Math.round(converted * 100) / 100,
        currency: shopCurrency,
        url: i.link ?? null,
        title: i.title!.slice(0, 80),
      };
    })
    .filter((o) => Number.isFinite(o.price) && o.price > 0 && inBand(o.price, refPrice))
    .sort((a, b) => a.price - b.price)
    .filter((o) => (seen.has(o.seller) ? false : (seen.add(o.seller), true)));
}

const inBand = (price: number, ref?: number) => !ref || (price >= ref * BAND.low && price <= ref * BAND.high);

/** Pure: the market price (median), the range, and the few offers closest to the market price. */
export function summariseOffers(offers: Offer[]): Pick<MarketResult, "offers" | "lowest" | "highest" | "typical" | "count"> {
  if (!offers.length) return { offers: [], lowest: null, highest: null, typical: null, count: 0 };
  const prices = offers.map((o) => o.price).sort((a, b) => a - b);
  const mid = Math.floor(prices.length / 2);
  const median = Math.round((prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2) * 100) / 100;
  return {
    offers: [...offers].sort((a, b) => Math.abs(a.price - median) - Math.abs(b.price - median)).slice(0, KEEP),
    lowest: prices[0],
    highest: prices[prices.length - 1],
    typical: prices.length >= MIN_FOR_TYPICAL ? median : null,
    count: prices.length,
  };
}

async function serper(query: string): Promise<SerperItem[]> {
  const key = env("SERPER_API_KEY");
  if (!key) throw new Error("SERPER_API_KEY not set");
  const res = await fetch("https://google.serper.dev/shopping", {
    method: "POST",
    headers: { "X-API-KEY": key, "content-type": "application/json" },
    body: JSON.stringify({ q: query, gl: settings.marketCountry(), num: 40 }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`serper ${res.status}`);
  const data = await res.json();
  return Array.isArray(data.shopping) ? data.shopping : [];
}

async function storedOffers(sku: string, refPrice?: number): Promise<Offer[]> {
  const rows = await db()
    .select()
    .from(schema.competitorPrices)
    .where(eq(schema.competitorPrices.sku, sku))
    .orderBy(desc(schema.competitorPrices.fetchedAt))
    .limit(20);
  // keep the latest price per seller, then the lowest few
  const latest = new Map<string, Offer>();
  for (const r of rows) if (!latest.has(r.seller)) latest.set(r.seller, { seller: r.seller, price: r.price, currency: r.currency, url: r.url });
  return [...latest.values()].filter((o) => inBand(o.price, refPrice)).sort((a, b) => a.price - b.price);
}

/** Lowest stored competitor price for a product (latest price per seller), or null. */
export async function lowestStoredPrice(sku: string, refPrice?: number): Promise<number | null> {
  const offers = await storedOffers(sku, refPrice);
  return offers.length ? offers[0].price : null;
}

export async function checkMarket(product: { sku: string; name: string; price: number; description?: string | null }): Promise<MarketResult> {
  const currency = settings.currency();
  try {
    const find = async (query: string) => filterOffers(product.name, await serper(query), currency, settings.fxRates(), product.price);
    // Google Shopping understands a price range in the search text.
    const range = currency === "USD" ? ` $${Math.round(product.price * 0.75)} to $${Math.round(product.price * 1.3)}` : "";
    let offers = await find(product.name + range);
    if (offers.length < MIN_FOR_TYPICAL && product.description) {
      const seen = new Set(offers.map((o) => o.seller));
      offers = [...offers, ...(await find(`${product.name} ${product.description}`)).filter((o) => !seen.has(o.seller))].sort((a, b) => a.price - b.price);
    }
    if (offers.length > 0) {
      const summary = summariseOffers(offers);
      const keep = [...new Set([offers[0], ...summary.offers])];
      await db()
        .insert(schema.competitorPrices)
        .values(keep.map((o) => ({ sku: product.sku, seller: o.seller, price: o.price, currency: o.currency, url: o.url })));
      return { source: "live", ...summary };
    }
  } catch (e) {
    console.warn("live market search failed", product.sku, e);
  }
  const offers = await storedOffers(product.sku, product.price);
  if (offers.length > 0) {
    return { source: "stored", ...summariseOffers(offers), note: "Live search found nothing, used saved competitor prices" };
  }
  return { source: "none", offers: [], lowest: null, note: "No similar products found" };
}
