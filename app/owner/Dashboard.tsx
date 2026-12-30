"use client";

import { Fragment, useMemo, useState } from "react";
import type { Dashboard, HistoryRow, Insight, ProductRow } from "@/lib/owner-insights";

/* ---------- small helpers ---------- */

function useFormat(currency: string) {
  return useMemo(() => {
    const f = new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 2 });
    const whole = new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: 0 });
    return { money: (n: number) => f.format(n), whole: (n: number) => whole.format(n) };
  }, [currency]);
}

const signed = (n: number, fmt: (n: number) => string) => `${n >= 0 ? "+" : "−"}${fmt(Math.abs(n))}`;
const when = (ms: number) => new Date(ms).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const duration = (min: number | null) => (min == null ? "—" : min < 1 ? "under a minute" : min < 90 ? `${Math.round(min)} min` : `${(min / 60).toFixed(1)} h`);

function DecisionPill({ h }: { h: HistoryRow }) {
  if (h.status === "rejected") return <span className="pill no">Declined</span>;
  if (h.decision === "market") return <span className="pill ok">Market price</span>;
  if (h.decision === "split") return <span className="pill split">Split</span>;
  if (h.decision === "absorb") return <span className="pill keep">Kept price</span>;
  return <span className="pill ok">Approved</span>;
}

const ICON: Record<Insight["level"], string> = { alert: "!", watch: "!", info: "i", good: "✓" };

/* ---------- Overview ---------- */

export function Overview({ d, onProduct, onApprovals }: { d: Dashboard; onProduct: (sku: string) => void; onApprovals: () => void }) {
  const { money, whole } = useFormat(d.currency);
  const max = Math.max(1, ...d.daily.map((p) => p.profit));
  const anySales = d.daily.some((p) => p.orders > 0);
  const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString([], { weekday: "narrow", timeZone: "UTC" });
  const profitClass = (n: number) => (n > 0 ? "pos" : n < 0 ? "neg" : "");

  return (
    <>
      {d.agent.waiting > 0 && (
        <div className="od-banner">
          <span>
            {d.agent.waiting} price proposal{d.agent.waiting > 1 ? "s are" : " is"} waiting for your decision.
          </span>
          <button className="primary" onClick={onApprovals}>Review now</button>
        </div>
      )}

      <div className="od-kpis">
        <div className="od-kpi hero">
          <div className="l">Today&apos;s profit</div>
          <div className="v">{money(d.today.profit)}</div>
          <div className="s">{d.today.orders} order{d.today.orders === 1 ? "" : "s"} · {money(d.today.sales)} sales</div>
        </div>
        <div className="od-kpi">
          <div className="l">Last 7 days</div>
          <div className={`v ${profitClass(d.week.profit)}`}>{money(d.week.profit)}</div>
          <div className="s">{d.week.orders} order{d.week.orders === 1 ? "" : "s"} · {money(d.week.sales)} sales</div>
        </div>
        <div className="od-kpi">
          <div className="l">Overall profit</div>
          <div className={`v ${profitClass(d.all.profit)}`}>{money(d.all.profit)}</div>
          <div className="s">{d.all.orders} order{d.all.orders === 1 ? "" : "s"} · {money(d.all.sales)} sales</div>
        </div>
        <div className="od-kpi">
          <div className="l">Projected monthly profit</div>
          <div className="v">{whole(d.projectedMonthlyProfit)}</div>
          <div className="s">at current prices and expected sales</div>
        </div>
        <div className="od-kpi">
          <div className="l">Average margin</div>
          <div className="v">{d.avgMarginPct.toFixed(1)}%</div>
          <div className="s">across {d.products.length} products</div>
        </div>
        <div className="od-kpi">
          <div className="l">Avg. order value</div>
          <div className="v">{d.all.orders ? money(d.all.sales / d.all.orders) : "—"}</div>
          <div className="s">sales excl. VAT</div>
        </div>
      </div>

      <div className="od-grid">
        <div className="od-col">
        <section className="od-card" style={{ marginTop: 0 }}>
          <h2>Profit, last 14 days</h2>
          <p className="sub">Net sales (excl. VAT) minus what the items cost you. Delivery fees are not counted.</p>
          {anySales ? (
            <>
              <div className="od-bars" role="img" aria-label="Daily profit for the last 14 days">
                {d.daily.map((p, i) => (
                  <div key={p.day} className={`od-bar ${i === d.daily.length - 1 ? "today" : ""} ${p.profit <= 0 ? "zero" : ""}`} title={`${p.day}: ${money(p.profit)} profit, ${p.orders} order${p.orders === 1 ? "" : "s"}`}>
                    {p.profit > 0 && <span className="od-val">{whole(p.profit)}</span>}
                    <div className="od-fill" style={{ height: `${Math.max(1, (Math.max(0, p.profit) / max) * 78)}%` }} />
                  </div>
                ))}
              </div>
              <div className="od-xs">{d.daily.map((p) => <span key={p.day}>{dayLabel(p.day)}</span>)}</div>
            </>
          ) : (
            <div className="od-empty">No orders in the last 14 days. The chart fills in as customers check out in the shop.</div>
          )}
        </section>

      <section className="od-card">
        <h2>The agent at work</h2>
        <p className="sub">How the AI pricing agent has performed for your shop.</p>
        <div className="od-stats">
          <div className="od-stat"><b>{d.agent.emailsRead}</b><span>supplier messages read</span></div>
          <div className="od-stat"><b>{d.agent.proposals}</b><span>price proposals made</span></div>
          <div className="od-stat"><b>{d.agent.approved}</b><span>approved</span></div>
          <div className="od-stat"><b>{d.agent.declined}</b><span>declined</span></div>
          <div className="od-stat"><b>{d.agent.expired}</b><span>expired unanswered</span></div>
          <div className="od-stat"><b>{duration(d.agent.avgDecisionMinutes)}</b><span>average decision time</span></div>
        </div>
      </section>
        </div>

        <section className="od-card" style={{ marginTop: 0 }}>
          <h2>Insights</h2>
          <p className="sub">What needs your attention, worked out from your products, orders and decisions.</p>
          <div className="od-insights">
            {d.insights.length === 0 && <div className="od-empty">Nothing needs attention right now.</div>}
            {d.insights.map((i, idx) => (
              <div
                key={idx}
                className={`od-ins lv-${i.level} ${i.sku ? "click" : ""}`}
                role={i.sku ? "button" : undefined}
                tabIndex={i.sku ? 0 : undefined}
                onClick={() => i.sku && onProduct(i.sku)}
                onKeyDown={(e) => { if (i.sku && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onProduct(i.sku); } }}
              >
                <span className="od-ico">{ICON[i.level]}</span>
                <div><b>{i.title}</b><span>{i.detail}</span></div>
              </div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}

/* ---------- Products (with per-product history) ---------- */

type Sort = "profit" | "margin" | "stock" | "name";

export function ProductsTab({ d, open, setOpen, children }: { d: Dashboard; open: string | null; setOpen: (sku: string | null) => void; children?: React.ReactNode }) {
  const { money } = useFormat(d.currency);
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<Sort>("profit");

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = d.products.filter((p) => !needle || p.name.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle) || p.category.toLowerCase().includes(needle));
    const by: Record<Sort, (a: ProductRow, b: ProductRow) => number> = {
      profit: (a, b) => b.profit - a.profit || b.marginPct - a.marginPct,
      margin: (a, b) => a.marginPct - b.marginPct,
      stock: (a, b) => a.stock - b.stock,
      name: (a, b) => a.name.localeCompare(b.name),
    };
    return [...list].sort(by[sort]);
  }, [d.products, q, sort]);

  return (
    <>
      <div className="od-tools">
        <input placeholder="Search products…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search products" />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort products">
          <option value="profit">Sort: most profit</option>
          <option value="margin">Sort: lowest margin first</option>
          <option value="stock">Sort: lowest stock first</option>
          <option value="name">Sort: name A–Z</option>
        </select>
        <span className="muted">{rows.length} of {d.products.length} products · click a row for its history</span>
      </div>
      <div className="od-wrap">
        <table className="od-table">
          <thead>
            <tr><th>Product</th><th className="num">Price</th><th className="num">Cost</th><th className="num">Margin</th><th className="num">Stock</th><th className="num">Sold</th><th className="num">Profit</th><th>Last price change</th></tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const isOpen = open === p.sku;
              const events = d.history.filter((h) => h.sku === p.sku);
              const low = p.stock <= 10;
              const thin = p.marginPct < p.minMarginPct + 2;
              return (
                <Fragment key={p.sku}>
                  <tr className="od-row" onClick={() => setOpen(isOpen ? null : p.sku)} aria-expanded={isOpen}>
                    <td><b>{p.name}</b><div className="muted">{p.sku} · {p.category}</div></td>
                    <td className="num">{money(p.price)}</td>
                    <td className="num">{money(p.cost)}</td>
                    <td className="num">{p.marginPct.toFixed(1)}% {p.marginPct < p.minMarginPct - 0.05 ? <span className="pill low">below floor</span> : thin ? <span className="pill thin">thin</span> : null}</td>
                    <td className="num">{p.stock} {low && <span className="pill low">low</span>}</td>
                    <td className="num">{p.sold}</td>
                    <td className="num">{p.sold ? money(p.profit) : "—"}</td>
                    <td className="muted">{p.lastChangeMs ? when(p.lastChangeMs) : "—"}</td>
                  </tr>
                  {isOpen && (
                    <tr className="od-detail">
                      <td colSpan={8}>
                        <div className="od-detail-grid">
                          <dl className="od-kv">
                            <dt>Profit per unit</dt><dd>{money(p.price / (1 + d.vatPct / 100) - p.cost)}</dd>
                            <dt>Margin vs. floor</dt><dd>{p.marginPct.toFixed(1)}% (minimum {p.minMarginPct}%)</dd>
                            <dt>Stock</dt><dd>{p.stock} units{p.unitsPerMonth ? ` · about ${Math.max(1, Math.round(p.stock / (p.unitsPerMonth / 30)))} days at ~${p.unitsPerMonth}/month` : ""}</dd>
                            <dt>Cheapest rival</dt><dd>{p.lowestRival != null ? `${money(p.lowestRival)} (${p.price > p.lowestRival ? money(p.price - p.lowestRival) + " below you" : "you are cheaper"})` : "no reliable match"}</dd>
                            <dt>Sold so far</dt><dd>{p.sold} units · {money(p.sales)} sales · {money(p.profit)} profit</dd>
                            <dt>Last sale</dt><dd>{p.lastSoldMs ? when(p.lastSoldMs) : "none yet"}</dd>
                          </dl>
                          <div>
                            <b>Price and cost history</b>
                            {events.length === 0 ? (
                              <p className="muted">No supplier changes decided for this product yet.</p>
                            ) : (
                              <ul className="od-time">
                                {events.map((h) => (
                                  <li key={h.id}>
                                    <div className="when">{when(h.decidedMs)}{h.by ? ` · ${h.by}` : ""}</div>
                                    <DecisionPill h={h} /> {h.status === "approved" ? <>price {money(h.oldPrice)} → <b>{money(h.newPrice)}</b></> : <>price stayed {money(h.oldPrice)}</>}
                                    <div className="muted">cost {money(h.oldCost)} → {money(h.newCost)} · margin {h.marginBefore.toFixed(1)}% → {h.marginAfter.toFixed(1)}%{h.source ? ` · ${h.source}` : ""}</div>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      {children}
    </>
  );
}

/* ---------- History ---------- */

export function HistoryTab({ d, children }: { d: Dashboard; children?: React.ReactNode }) {
  const { money } = useFormat(d.currency);
  const [filter, setFilter] = useState<"all" | "approved" | "rejected">("all");
  const rows = d.history.filter((h) => filter === "all" || h.status === filter);
  const net = d.history.reduce((s, h) => s + (h.monthlyProfitChange ?? 0), 0);
  const fromPrices = d.history.reduce((s, h) => s + (h.monthlyPriceEffect ?? 0), 0);
  const approved = d.history.filter((h) => h.status === "approved").length;

  return (
    <>
      <p className="od-sum">
        {d.history.length} decision{d.history.length === 1 ? "" : "s"} · {approved} approved · {d.history.length - approved} declined
      </p>
      {approved > 0 && (
        <p className="od-sum">
          A month, at expected sales: supplier cost changes <b className={net - fromPrices >= 0 ? "pos" : "neg"}>{signed(net - fromPrices, money)}</b> · your price changes{" "}
          <b className={fromPrices >= 0 ? "pos" : "neg"}>{signed(fromPrices, money)}</b> · together <b className={net >= 0 ? "pos" : "neg"}>{signed(net, money)}</b>
        </p>
      )}
      <div className="od-tools">
        <div className="od-chips">
          {(["all", "approved", "rejected"] as const).map((f) => (
            <button key={f} className={`od-chip ${filter === f ? "on" : ""}`} onClick={() => setFilter(f)}>
              {f === "all" ? "All" : f === "approved" ? "Approved" : "Declined"}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <div className="od-empty">{d.history.length ? `No ${filter} changes.`.replace("rejected", "declined") : "No decisions yet. Each approved or declined price change appears here with its before and after."}</div>
      ) : (
        <div className="od-wrap">
          <table className="od-table">
            <thead>
              <tr><th>When</th><th>Product</th><th>Decision</th><th className="num">Price</th><th className="num">Cost</th><th className="num">Margin</th><th className="num">Profit / unit</th><th className="num">Per month</th><th>Source</th></tr>
            </thead>
            <tbody>
              {rows.map((h) => (
                <tr key={h.id}>
                  <td className="muted">{when(h.decidedMs)}{h.decisionMinutes != null && <div>took {duration(h.decisionMinutes)}</div>}</td>
                  <td><b>{h.name}</b><div className="muted">{h.sku}</div></td>
                  <td><DecisionPill h={h} />{h.by && <div className="muted">{h.by}</div>}</td>
                  <td className="num">{h.status === "approved" && Math.abs(h.newPrice - h.oldPrice) >= 0.005 ? <>{money(h.oldPrice)} → <b>{money(h.newPrice)}</b></> : money(h.oldPrice)}</td>
                  <td className="num">{h.status === "approved" ? <>{money(h.oldCost)} → {money(h.newCost)}</> : money(h.oldCost)}</td>
                  <td className="num">{h.marginBefore.toFixed(1)}% → {h.marginAfter.toFixed(1)}%</td>
                  <td className="num">{money(h.profitPerUnitBefore)} → {money(h.profitPerUnitAfter)}</td>
                  <td className={`num ${h.monthlyProfitChange == null ? "" : h.monthlyProfitChange >= 0 ? "pos" : "neg"}`}>{h.monthlyProfitChange == null ? "—" : signed(h.monthlyProfitChange, money)}</td>
                  <td className="muted">{h.source}{h.supplier ? <div>{h.supplier}</div> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {children}
    </>
  );
}
