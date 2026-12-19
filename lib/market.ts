/**
 * Competitor prices: Serper Google Shopping first, stored competitor_prices as fallback.
 * Filtering: the title must contain at least 70% of the product's words, used items /
 * cases / bundles are dropped, and the lowest few sellers are kept.
 */
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { env, settings } from "./env";
import { normalise } from "./match";
import { convertCost, normaliseCurrency } from "./verify";

export type Offer = { seller: string; price: number; currency: string; url?: string | null };
export type MarketResult = {
  source: "live" | "stored" | "none";
  offers: Offer[];
  lowest: number | null;
  note?: string;
};

const EXCLUDE = /\b(used|refurbished|renewed|pre[- ]?owned|open box|case|cover|skin|protector|bundle|combo|pack of|replacement)\b/i;
const KEEP = 3;

export function titleMatches(productName: string, title: string, threshold = 0.7): boolean {
  const want = normalise(productName).split(" ").filter(Boolean);
  if (want.length === 0) return false;
  const have = new Set(normalise(title).split(" "));
  const hit = want.filter((w) => have.has(w)).length;
  return hit / want.length >= threshold;
}

export function parsePrice(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== "string") return null;
  const m = raw.replace(/,/g, "").match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

type SerperItem = { title?: string; source?: string; link?: string; price?: string | number };

/** The currency written in a price string: "AED 79.00" -> AED, "€12" -> EUR. Null when none is written. */
export function priceCurrency(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const label = raw.replace(/[\d.,]+/g, " ").trim().split(/\s+/)[0];
  return label ? normaliseCurrency(label) : null;
}

/**
 * Pure: turns raw Serper shopping results into the lowest few matching offers, in the shop currency.
 * Results come in the market country's currency (AED for "ae"). An offer in a currency with no
 * rate in FX_RATES is dropped, so it is never compared with the shop price at the wrong scale.
 */
export function filterOffers(
  productName: string,
  items: SerperItem[],
  shopCurrency: string,
  rates: Map<string, number> = new Map(),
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
      };
    })
    .filter((o) => Number.isFinite(o.price) && o.price > 0)
    .sort((a, b) => a.price - b.price)
    .filter((o) => (seen.has(o.seller) ? false : (seen.add(o.seller), true)))
    .slice(0, KEEP);
}

async function serper(query: string): Promise<SerperItem[]> {
  const key = env("SERPER_API_KEY");
  if (!key) throw new Error("SERPER_API_KEY not set");
  const res = await fetch("https://google.serper.dev/shopping", {
    method: "POST",
    headers: { "X-API-KEY": key, "content-type": "application/json" },
    body: JSON.stringify({ q: query, gl: settings.marketCountry(), num: 10 }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`serper ${res.status}`);
  const data = await res.json();
  return Array.isArray(data.shopping) ? data.shopping : [];
}

async function storedOffers(sku: string): Promise<Offer[]> {
  const rows = await db()
    .select()
    .from(schema.competitorPrices)
    .where(eq(schema.competitorPrices.sku, sku))
    .orderBy(desc(schema.competitorPrices.fetchedAt))
    .limit(20);
  // keep the latest price per seller, then the lowest few
  const latest = new Map<string, Offer>();
  for (const r of rows) if (!latest.has(r.seller)) latest.set(r.seller, { seller: r.seller, price: r.price, currency: r.currency, url: r.url });
  return [...latest.values()].sort((a, b) => a.price - b.price).slice(0, KEEP);
}

/** Lowest stored competitor price for a product (latest price per seller), or null. */
export async function lowestStoredPrice(sku: string): Promise<number | null> {
  const offers = await storedOffers(sku);
  return offers.length ? offers[0].price : null;
}

export async function checkMarket(product: { sku: string; name: string }): Promise<MarketResult> {
  const currency = settings.currency();
  try {
    const offers = filterOffers(product.name, await serper(product.name), currency, settings.fxRates());
    if (offers.length > 0) {
      await db()
        .insert(schema.competitorPrices)
        .values(offers.map((o) => ({ sku: product.sku, seller: o.seller, price: o.price, currency: o.currency, url: o.url })));
      return { source: "live", offers, lowest: offers[0].price };
    }
  } catch (e) {
    console.warn("live market search failed", product.sku, e);
  }
  const offers = await storedOffers(product.sku);
  if (offers.length > 0) {
    return { source: "stored", offers, lowest: offers[0].price, note: "Live search unavailable, used stored competitor prices" };
  }
  return { source: "none", offers: [], lowest: null, note: "No competitor prices found" };
}
