/**
 * A price change nobody answered keeps costing the shop money, so the owner is reminded once a day
 * until they decide. The fresh card replaces the old one, so there is always one live card per change.
 *
 * A reminder also restarts the card's 48-hour clock (created_at). That keeps the card open, also for
 * the old Vercel site, which shares this database and closes cards older than 48 hours each morning.
 * The real start is kept in the audit log ('pending_created').
 */
import { sql } from "drizzle-orm";
import { db } from "./db";
import { audit } from "./audit";
import type { MarketResult } from "./market";
import type { PendingChange } from "./schema";
import { setTelegramMessage } from "./pending";
import { approvalButtons, cardText, editCard, escapeHtml, money, sendOwner } from "./telegram";

/** A card that arrived shortly before the reminder time waits for the next day. */
const MIN_AGE_HOURS = 12;

export type Waiting = { oldCost: number; newCost: number; unitsPerMonth: number | null; waitingHours: number };

/** The first lines of the reminder: how long it has waited and what that costs, in plain words. */
export function reminderText(w: Waiting, fmt: (n: number) => string = money): string {
  const days = Math.max(1, Math.round(w.waitingHours / 24));
  const lines = [`⏰ <b>Still waiting for your decision</b> · ${days} day${days === 1 ? "" : "s"}`];
  const more = w.newCost - w.oldCost;
  const units = w.unitsPerMonth ?? 0;
  if (more >= 0.005) {
    lines.push(
      units > 0
        ? `📉 <b>You may be losing about ${fmt(more * units)} a month.</b>\nThe supplier charges ${fmt(more)} more for each one, and you sell about ${units} a month.`
        : `📉 <b>You earn ${fmt(more)} less on every sale</b> until you decide.`,
    );
  } else if (more <= -0.005) {
    lines.push(`📈 The supplier now charges ${fmt(-more)} less for each one. You can lower your price or keep the extra profit.`);
  }
  return lines.join("\n");
}

type Row = {
  id: string; sku: string; name: string; units: number | null; min_margin_pct: number; old_message: number | null;
  old_cost: number; new_cost: number; old_price: number; proposed_price: number; source: string; supplier: string | null;
  quote: string | null; options: PendingChange["options"]; market: MarketResult | null; waiting_hours: number;
};

/** Sends one fresh card for every change still waiting. Safe to run twice: each card is claimed in the database first. */
export async function remindWaiting(): Promise<{ reminded: number; failed: number }> {
  // A card whose shop price was changed by hand since is out of date: it is left to expire.
  const res = await db().execute(sql`
    UPDATE pending_changes c
       SET created_at = now()
      FROM products p
     WHERE p.sku = c.sku
       AND c.status = 'pending'
       AND c.created_at < now() - make_interval(hours => ${MIN_AGE_HOURS}::int)
       AND abs(p.price - c.old_price) < 0.005
    RETURNING c.id, c.sku, p.name, p.units_per_month AS units, p.min_margin_pct, c.telegram_message_id AS old_message,
              c.old_cost, c.new_cost, c.old_price, c.proposed_price, c.source, c.supplier, c.quote, c.options, c.market,
              coalesce((SELECT extract(epoch from now() - min(a.ts)) / 3600 FROM audit_log a
                         WHERE a.event = 'pending_created' AND a.details->>'pending_id' = c.id), 24)::float8 AS waiting_hours
  `);
  let reminded = 0;
  let failed = 0;
  for (const r of res.rows as unknown as Row[]) {
    try {
      const change = {
        sku: r.sku, oldCost: Number(r.old_cost), newCost: Number(r.new_cost), oldPrice: Number(r.old_price),
        proposedPrice: Number(r.proposed_price), source: r.source, supplier: r.supplier, quote: r.quote, options: r.options,
      };
      const head = reminderText({ ...change, unitsPerMonth: r.units == null ? null : Number(r.units), waitingHours: Number(r.waiting_hours) });
      const msg = await sendOwner(`${head}\n\n${cardText(change, r.name, r.market, undefined, Number(r.min_margin_pct))}`, {
        reply_markup: approvalButtons(r.id, r.options),
      });
      if (msg) {
        await setTelegramMessage(r.id, msg.message_id);
        if (r.old_message) await editCard(Number(r.old_message), `⏰ ${escapeHtml(r.name)}: still waiting. Please use the newer card below.`);
      }
      await audit("pending_reminded", "system", { pending_id: r.id }, r.sku);
      reminded++;
    } catch (e) {
      failed++;
      console.error("reminder failed", r.sku, e);
      await audit("reminder_failed", "system", { pending_id: r.id, error: String(e) }, r.sku);
    }
  }
  return { reminded, failed };
}
