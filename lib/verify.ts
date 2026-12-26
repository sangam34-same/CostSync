/**
 * Trust checks on what the AI read. Pure functions.
 *  - verifyQuote: the number must appear in the quoted line, and (when we have the source text)
 *    the quoted line must really be in the supplier's message. Otherwise the line is dropped.
 *  - normaliseCurrency / convertCost: supplier currency -> shop currency with configured rates.
 */

const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** All numbers in a text, with thousands separators removed: "AED 2,050.00" -> [2050]. */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/\d{1,3}(?:[,\s]\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/[,\s]/g, ""));
    if (Number.isFinite(n)) out.push(n);
  }
  return out;
}

export type QuoteCheck = { ok: true } | { ok: false; reason: string };

export function verifyQuote(
  item: { quote?: string | null; new_cost?: number | null; pct_change?: number | null },
  sourceText: string | null,
): QuoteCheck {
  const quote = item.quote?.trim();
  if (!quote) return { ok: false, reason: "no quoted line" };
  const value = item.new_cost ?? (item.pct_change != null ? Math.abs(item.pct_change) : null);
  if (value == null) return { ok: false, reason: "no price in the line" };
  // A space is ambiguous: "4 187.49" can be 4187.49, or a bill's quantity 4 and unit price 187.49.
  // Both readings are allowed.
  const numbers = [...numbersIn(quote), ...quote.split(/\s+/).flatMap(numbersIn)];
  if (!numbers.some((n) => Math.abs(n - value) < 0.005)) {
    return { ok: false, reason: `${value} is not in the quoted line` };
  }
  if (sourceText && !squash(sourceText).includes(squash(quote))) {
    return { ok: false, reason: "quoted line is not in the message" };
  }
  return { ok: true };
}

const CURRENCY_ALIASES: Record<string, string> = {
  "€": "EUR", EURO: "EUR", EUROS: "EUR",
  "$": "USD", US$: "USD", DOLLAR: "USD", DOLLARS: "USD",
  "£": "GBP",
  DHS: "AED", DH: "AED", DIRHAM: "AED", DIRHAMS: "AED", "د.إ": "AED",
  SR: "SAR", RIYAL: "SAR",
};

export function normaliseCurrency(c: string | null | undefined): string | null {
  if (!c) return null;
  const k = c.trim().toUpperCase().replace(/\.$/, "");
  return CURRENCY_ALIASES[k] ?? CURRENCY_ALIASES[c.trim()] ?? (k.length === 3 ? k : null);
}

/**
 * Converts an absolute supplier cost into the shop currency.
 * Returns null when the currency is foreign and no rate is configured: guessing a rate would
 * produce a wrong price, so the line is skipped and the owner is told instead.
 */
export function convertCost(
  cost: number,
  supplierCurrency: string | null,
  shopCurrency: string,
  rates: Map<string, number>,
): number | null {
  const from = normaliseCurrency(supplierCurrency);
  const to = normaliseCurrency(shopCurrency) ?? shopCurrency.toUpperCase();
  if (!from || from === to) return cost;
  const rate = rates.get(from);
  return rate ? cost * rate : null;
}
