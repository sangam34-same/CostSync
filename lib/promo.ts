/**
 * Seasonal offer with one-time codes. The banner asks the server for a code on each visit;
 * every code is unique, gives PROMO_PCT off, works once, and expires after PROMO_CODE_HOURS
 * (or when the sale ends, whichever is first).
 */
import { randomInt } from "node:crypto";
import { env } from "./env";

// No 0/O or 1/I/L, so codes are easy to read and type.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export const promoSettings = () => ({
  prefix: (env("PROMO_PREFIX") ?? "XMAS").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8) || "GV",
  pct: Math.min(Math.max(Number(env("PROMO_PCT") ?? 10), 1), 50),
  ends: env("PROMO_ENDS") ?? "2026-12-27T00:00:00+04:00",
  hours: Math.min(Math.max(Number(env("PROMO_CODE_HOURS") ?? 48), 1), 24 * 14),
});

export function promoActive(now = Date.now()): boolean {
  const end = Date.parse(promoSettings().ends);
  return Number.isFinite(end) && now < end;
}

/** A fresh code like XMAS-7KQ4P. */
export function newPromoCode(prefix = promoSettings().prefix, length = 5): string {
  let s = "";
  for (let i = 0; i < length; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return `${prefix}-${s}`;
}

/** Shape check before any database lookup. */
export const looksLikePromoCode = (code: string) => /^[A-Z0-9]{2,8}-[A-HJ-NP-Z2-9]{5}$/.test(code);

/** When a new code stops working: the earlier of its own lifetime and the end of the sale. */
export function promoExpiry(now = Date.now()): Date {
  const s = promoSettings();
  return new Date(Math.min(now + s.hours * 3600_000, Date.parse(s.ends)));
}
