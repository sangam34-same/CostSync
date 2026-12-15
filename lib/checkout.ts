/**
 * Order totals. Pure functions, so the shop's promises are tested:
 *  - 5% off 10+ of one item, 10% off 50+ of one item
 *  - free delivery when the discounted subtotal is at least FREE_DELIVERY_OVER, else DELIVERY_FEE
 *  - optional coupons from COUPONS, e.g. "EID10:10,WELCOME5:5" (percent off after volume discount)
 * Prices always come from the database, never from the browser.
 */
import { round2 } from "./pricing";

export type PricedLine = { sku: string; name: string; qty: number; unitPrice: number };

export type Totals = {
  lines: (PricedLine & { discountPct: number; lineTotal: number })[];
  sub: number;
  discount: number;
  coupon: number;
  ship: number;
  total: number;
};

export function volumeDiscountPct(qty: number): number {
  return qty >= 50 ? 10 : qty >= 10 ? 5 : 0;
}

export function parseCoupons(raw: string | undefined): Map<string, number> {
  const map = new Map<string, number>();
  for (const part of (raw ?? "").split(",")) {
    const [code, pct] = part.split(":").map((s) => s?.trim());
    const n = Number(pct);
    if (code && Number.isFinite(n) && n > 0 && n < 100) map.set(code.toUpperCase(), n);
  }
  return map;
}

export function computeTotals(
  lines: PricedLine[],
  opts: { couponPct?: number; freeDeliveryOver: number; deliveryFee: number },
): Totals {
  const priced = lines.map((l) => {
    const discountPct = volumeDiscountPct(l.qty);
    const gross = l.unitPrice * l.qty;
    return { ...l, discountPct, lineTotal: round2(gross * (1 - discountPct / 100)) };
  });
  const sub = round2(priced.reduce((s, l) => s + l.unitPrice * l.qty, 0));
  const afterVolume = round2(priced.reduce((s, l) => s + l.lineTotal, 0));
  const discount = round2(sub - afterVolume);
  const coupon = opts.couponPct ? round2(afterVolume * (opts.couponPct / 100)) : 0;
  const goods = round2(afterVolume - coupon);
  const ship = goods >= opts.freeDeliveryOver || goods === 0 ? 0 : opts.deliveryFee;
  return { lines: priced, sub, discount, coupon, ship, total: round2(goods + ship) };
}

/** Merges repeated SKUs so one product is one line. */
export function mergeLines<T extends { sku: string; qty: number }>(lines: T[]): T[] {
  const map = new Map<string, T>();
  for (const l of lines) {
    const prev = map.get(l.sku);
    map.set(l.sku, prev ? { ...prev, qty: prev.qty + l.qty } : { ...l });
  }
  return [...map.values()];
}
