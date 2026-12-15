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
  currency: () => env("CURRENCY") ?? "AED",
  vatPct: () => numEnv("VAT_PCT", 5),
  priceEnding: () => env("PRICE_ENDING") ?? ".99",
  pendingExpiryHours: () => numEnv("PENDING_EXPIRY_HOURS", 48),
  marketCountry: () => env("MARKET_COUNTRY") ?? "ae",
  supplierAllowlist: () =>
    (env("SUPPLIER_ALLOWLIST") ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
};
