/**
 * The evening summary the owner gets on Telegram: profit today (against yesterday), orders,
 * proposals waiting, decisions made today, low stock and the best seller. The message is built by
 * a plain function so it can be tested; loadSummaryData() gathers the numbers.
 */
import { sql } from "drizzle-orm";
import { db } from "./db";
import { SHOP_TZ, daysOfCover, loadDashboard, type Totals } from "./owner-insights";

export type SummaryData = {
  dateLabel: string;
  today: Totals;
  yesterdayProfit: number;
  week: Totals;
  waiting: number;
  oldestWaitingHours: number | null;
  decidedToday: { approved: number; declined: number };
  low: { name: string; stock: number; days: number | null }[];
  best: { name: string; qty: number } | null;
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;

export function buildSummary(d: SummaryData, fmt: (n: number) => string): string {
  const lines: string[] = [`🌙 <b>Gulf Volt · evening summary</b>`, `<i>${esc(d.dateLabel)}</i>`, ""];

  const diff = d.today.profit - d.yesterdayProfit;
  const vs = d.yesterdayProfit === 0 && d.today.profit === 0 ? "" : `  ${diff >= 0 ? "▲" : "▼"} ${fmt(Math.abs(diff))} vs yesterday`;
  lines.push(`💰 Profit today  <b>${fmt(d.today.profit)}</b>${vs}`);
  lines.push(
    d.today.orders > 0
      ? `🛒 ${plural(d.today.orders, "order")} · ${fmt(d.today.sales)} sales (excl. VAT)`
      : `🛒 No orders today`,
  );
  lines.push(`📅 Last 7 days  ${fmt(d.week.profit)} profit · ${plural(d.week.orders, "order")}`);
  if (d.best) lines.push(`⭐ Best seller today: ${esc(d.best.name)} (${d.best.qty} sold)`);

  lines.push("");
  if (d.waiting > 0) {
    const age = d.oldestWaitingHours != null && d.oldestWaitingHours >= 1 ? ` (oldest ${Math.round(d.oldestWaitingHours)} h)` : "";
    lines.push(`⏳ <b>${plural(d.waiting, "price proposal")} waiting</b> for you${age}`);
  } else {
    lines.push(`✅ No proposals waiting`);
  }
  const { approved, declined } = d.decidedToday;
  if (approved + declined > 0) lines.push(`🗂 Decided today: ${approved} approved · ${declined} declined`);

  if (d.low.length) {
    lines.push("", `📦 <b>Low stock</b>`);
    for (const p of d.low) lines.push(`• ${esc(p.name)}: ${p.stock} left${p.days != null && p.days < 30 ? ` (about ${Math.max(1, Math.round(p.days))} days)` : ""}`);
  }

  if (d.today.orders === 0 && d.waiting === 0 && d.low.length === 0) lines.push("", "A quiet day. Nothing needs your attention.");
  return lines.join("\n");
}

export async function loadSummaryData(): Promise<SummaryData> {
  const d = await loadDashboard();
  const today = d.daily[d.daily.length - 1].day;
  const yesterday = d.daily[d.daily.length - 2];
  const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-CA", { timeZone: SHOP_TZ });

  const topRes = await db().execute(sql`
    SELECT l.name, sum(l.qty)::int AS qty
      FROM order_lines l JOIN orders o ON o.id = l.order_id
     WHERE (o.created_at AT TIME ZONE ${SHOP_TZ})::date = ${today}::date
     GROUP BY l.name ORDER BY qty DESC, l.name LIMIT 1`);
  const top = (topRes as unknown as { rows: { name: string; qty: number }[] }).rows[0];

  const decided = d.history.filter((h) => dayOf(h.decidedMs) === today);
  const low = d.products
    .map((p) => ({ name: p.name, stock: p.stock, days: daysOfCover(p.stock, p.unitsPerMonth) }))
    .filter((p) => p.stock <= 10 || (p.days != null && p.days <= 14))
    .sort((a, b) => (a.days ?? 999) - (b.days ?? 999))
    .slice(0, 5);

  return {
    dateLabel: new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: SHOP_TZ }),
    today: d.today,
    yesterdayProfit: yesterday?.profit ?? 0,
    week: d.week,
    waiting: d.agent.waiting,
    oldestWaitingHours: d.agent.oldestWaitingHours,
    decidedToday: { approved: decided.filter((h) => h.status === "approved").length, declined: decided.filter((h) => h.status === "rejected").length },
    low,
    best: top ? { name: String(top.name), qty: Number(top.qty) } : null,
  };
}
