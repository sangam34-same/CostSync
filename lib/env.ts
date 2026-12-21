/** Small helpers so every file reads settings the same way. */
export function env(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : undefined;
}

export function requireEnv(name: string): string {
  const v = env(name);
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export function numEnv(name: string, fallback: number): number {
  const v = env(name);
  const n = v === undefined ? NaN : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export const settings = {
  currency: () => env("CURRENCY") ?? "USD",
  /** IANA time zone for "today" in reports and the dashboard, e.g. "UTC" or "America/New_York". */
  timezone: () => {
    const tz = env("SHOP_TIMEZONE") ?? "UTC";
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return tz;
    } catch {
      return "UTC";
    }
  },
  /** Rates that turn a supplier currency into the shop currency, e.g. "EUR:1.08,GBP:1.27". */
  fxRates: () => {
    const map = new Map<string, number>();
    for (const part of (env("FX_RATES") ?? "").split(",")) {
      const [code, rate] = part.split(":").map((s) => s?.trim());
      const n = Number(rate);
      if (code && Number.isFinite(n) && n > 0) map.set(code.toUpperCase(), n);
    }
    return map;
  },
  freeDeliveryOver: () => numEnv("FREE_DELIVERY_OVER", 75),
  deliveryFee: () => numEnv("DELIVERY_FEE", 10),
  coupons: () => env("COUPONS"),
  /** Shown on /impact: minutes a person would spend updating one price by hand. */
  manualMinutesPerChange: () => numEnv("MANUAL_MINUTES_PER_CHANGE", 10),
  /** Tax already inside the shelf prices, in percent. 0 = prices are final and no tax is assumed. */
  vatPct: () => numEnv("VAT_PCT", 0),
  priceEnding: () => env("PRICE_ENDING") ?? ".99",
  pendingExpiryHours: () => numEnv("PENDING_EXPIRY_HOURS", 48),
  /** Country code for competitor price searches (Google "gl"), e.g. "us", "gb", "in". */
  marketCountry: () => env("MARKET_COUNTRY") ?? "us",
  /** Exact supplier addresses from SUPPLIER_ALLOWLIST. Product supplier domains are added in gmail.ts. */
  supplierAllowlist: () =>
    (env("SUPPLIER_ALLOWLIST") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
};
