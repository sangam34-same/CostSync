"use client";

import { useCallback, useEffect, useState } from "react";
import BackButton from "../components/BackButton";
import type { Dashboard } from "@/lib/owner-insights";
import { offeredChoices, type PriceOptions } from "@/lib/decisions";
import { HistoryTab, Overview, ProductsTab } from "./Dashboard";
import Judges from "./Judges";
import Team, { initials, type Seller } from "./Team";
import "./owner.css";

type PriceOption = { price: number; marginPct: number; belowMin: boolean; label: string | null; belowMarket?: boolean | null; adjusted?: string | null; reason?: string | null; byAi?: boolean };
type Pending = {
  id: string;
  sku: string;
  name: string | null;
  oldCost: number;
  newCost: number;
  oldPrice: number;
  proposedPrice: number;
  offerLabel: string | null;
  source: string;
  status: string;
  createdAt: string;
  market: { source: string; lowest: number | null; typical?: number | null; count?: number; note?: string } | null;
  options: Record<
    "pass" | "split" | "absorb",
    PriceOption
  > & { market?: PriceOption } | null;
  decision: "pass" | "market" | "split" | "absorb" | null;
  finalPrice: number | null;
  quote: string | null;
};

const CHOICES = [
  { action: "pass", label: "Best price", cls: "good" },
  { action: "split", label: "Split", cls: "primary" },
  { action: "absorb", label: "Keep price", cls: "" },
  { action: "market", label: "Market price", cls: "primary" },
] as const;
/** The same choices as the Telegram buttons. Proposals from before the choices existed show the plain three. */
const choicesFor = (p: Pending) => {
  const offered = p.options ? offeredChoices(p.options as PriceOptions) : ["pass", "split", "absorb"];
  return CHOICES.filter((c) => offered.includes(c.action));
};
const TABS: [Tab, string][] = [
  ["overview", "Overview"],
  ["approvals", "Approvals"],
  ["products", "Products"],
  ["history", "History"],
  ["team", "Team"],
  ["tools", "Tools"],
];
const INTRO: Record<Tab, string> = {
  overview: "Your profit, what needs attention and how the agent is doing.",
  approvals: "Price changes the agent suggests. Nothing changes until you decide.",
  products: "Prices, margins and stock for everything you sell.",
  history: "Every decision, with the price before and after.",
  team: "Decide who can open this panel and what they can do.",
  tools: "Judge access on Telegram, daily summary and manual price messages.",
};
const FONTS = "https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@600;700;800&family=DM+Sans:wght@400;500;600;700&display=swap";
type Audit = { id: number; ts: string; event: string; sku: string | null; actor: string; details: unknown };

type Tab = "overview" | "approvals" | "products" | "history" | "team" | "tools";
type Me = { name: string; email: string; isOwner: boolean; isJudge: boolean; emailVerified: boolean } | null;

export default function OwnerPanel() {
  // undefined = still checking, null = signed out
  const [me, setMe] = useState<Me | undefined>(undefined);
  const judge = !!me?.isJudge;
  const authed = !!me?.isOwner || judge;
  const [pending, setPending] = useState<Pending[]>([]);
  const [tab, setTab] = useState<Tab>("overview");
  const [dash, setDash] = useState<Dashboard | null>(null);
  const [openSku, setOpenSku] = useState<string | null>(null);
  const [sellers, setSellers] = useState<Seller[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Owner calls ride on the login session cookie; no key in the browser.
  const call = useCallback(async (path: string, init: RequestInit = {}) => {
    const res = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", ...(init.headers ?? {}) },
      cache: "no-store",
      credentials: "same-origin",
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) setMe((m) => (m ? { ...m, isOwner: false, isJudge: false } : m));
    return { ok: res.ok, status: res.status, data };
  }, []);

  const refresh = useCallback(async () => {
    const r = await call("/api/owner/pending");
    if (r.ok) {
      setPending(r.data.pending);
      setAudit(r.data.audit);
    }
    const dr = await call("/api/owner/insights");
    if (dr.ok) setDash(dr.data as Dashboard);
    if (judge) return;
    const sr = await call("/api/owner/sellers");
    if (sr.ok) setSellers(sr.data.sellers);
  }, [call, judge]);

  useEffect(() => {
    fetch("/api/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setMe(d.user ?? null))
      .catch(() => setMe(null));
  }, []);

  useEffect(() => {
    if (!authed) return;
    refresh();
    // A hidden tab stays quiet, so it does not keep the database awake.
    const onShow = () => { if (!document.hidden) refresh(); };
    const t = setInterval(onShow, 10_000);
    document.addEventListener("visibilitychange", onShow);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onShow); };
  }, [refresh, authed]);

  async function act(label: string, fn: () => Promise<{ ok: boolean; data: Record<string, unknown> }>, okText: (d: Record<string, unknown>) => string) {
    setBusy(label);
    setMsg(null);
    try {
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: okText(r.data) } : { ok: false, text: String(r.data.error ?? r.data.reason ?? "Failed") });
    } catch (e) {
      setMsg({ ok: false, text: String(e) });
    }
    setBusy(null);
    refresh();
  }

  function decideSeller(email: string, action: "approve" | "judge" | "decline" | "revoke", doneText: string) {
    return act("seller-" + email, () => call("/api/owner/sellers", { method: "POST", body: JSON.stringify({ email, action }) }), () => doneText);
  }

  /** Sellers get in without approval; an account the owner closed stays closed. */
  async function joinAsSeller() {
    const r = await call("/api/seller/apply", { method: "POST", body: "{}" });
    if (r.ok && r.data.status !== "declined") window.location.reload();
    else setMsg({ ok: false, text: r.ok ? "The shop owner closed seller access for this account." : String(r.data.error ?? "Could not open the panel. Try again.") });
  }

  async function logout() {
    await fetch("/api/auth/sign-out", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => {});
    window.location.href = "/";
  }

  if (!authed) {
    return (
      <div className="op op-gate">
        <link rel="stylesheet" href={FONTS} precedence="default" />
        <div className="op-gate-back"><BackButton /></div>
        <main className="op-gate-card">
        <img src="/img/gulfvolt-logo@2x.png" alt="Gulf Volt" />
        <h1>Owner panel</h1>
        {me === undefined ? (
          <p className="muted">Checking your login…</p>
        ) : me === null ? (
          <>
            <p>The seller portal is for the Gulf Volt shop owner: review AI price proposals, approve changes and manage products.</p>
            <a className="btn primary" href="/?login=seller">Seller login</a>
          </>
        ) : (
          <>
            <p>
              You are logged in as <b>{me.email}</b>, which does not have seller access
              {!me.emailVerified ? " (email not verified yet)" : ""}.
            </p>
            <div className="row">
              {me.emailVerified && <button className="primary" onClick={joinAsSeller}>Open the seller panel</button>}
              <a href="/">Back to the shop</a>
              <button onClick={logout}>Log out</button>
            </div>
          </>
        )}
        {msg && <p className={`msg ${msg.ok ? "ok" : "err"}`} role="alert">{msg.text}</p>}
        </main>
      </div>
    );
  }

  return (
    <div className="op">
      <link rel="stylesheet" href={FONTS} precedence="default" />
      <header className="op-bar">
        <div className="op-in">
          <BackButton />
          <img src="/img/gulfvolt-logo@2x.png" alt="Gulf Volt" />
          <nav className="op-links" aria-label="Other pages">
            <a href="/">Shop</a>
            <a href="/impact">Impact</a>
          </nav>
          <div className="op-me">
            <span className="op-ava" aria-hidden="true">{initials(me?.name || me?.email || "")}</span>
            <span className="op-mail">{me?.email}</span>
            <button onClick={logout}>Log out</button>
          </div>
        </div>
      </header>

      <div className="op-hero">
        <div className="op-in">
          <div className="op-head">
            <div>
              <h1>Owner panel{judge && <span className="pill op-judge">Limited access</span>}</h1>
              <p>{INTRO[tab]}</p>
            </div>
            <div className="op-mailbox">
              <button
                className="gold"
                disabled={!!busy}
                onClick={() => act("gmail", () => call("/api/cron/gmail", { method: "POST" }), (d) => `Checked email: ${d.emails ?? 0} new, ${d.proposals ?? 0} proposal(s), ${d.expired ?? 0} expired.`)}
              >
                {busy === "gmail" ? "Checking…" : "Check email now"}
              </button>
              <span className="op-live">Checked automatically every 10 seconds, day and night</span>
            </div>
          </div>
          <nav className="od-tabs" role="tablist" aria-label="Owner panel sections">
            {TABS.filter(([id]) => !judge || id !== "team").map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} className={`od-tab ${tab === id ? "on" : ""}`} onClick={(e) => { setTab(id); e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" }); }}>
                {label}
                {id === "approvals" && pending.length > 0 && <span className="od-n">{pending.length}</span>}
                {id === "team" && sellers.some((x) => x.status === "pending") && <span className="od-n">{sellers.filter((x) => x.status === "pending").length}</span>}
              </button>
            ))}
          </nav>
        </div>
      </div>

      <main className="op-in op-main">
      {judge && <p className="muted op-note">You can review and approve prices, check email and paste a supplier message. Names and email addresses are hidden, and product edits and settings are for the owner.</p>}
      {msg && (
        <div className={`op-toast ${msg.ok ? "ok" : "err"}`} role="status">
          <span>{msg.text}</span>
          <button aria-label="Close message" onClick={() => setMsg(null)}>×</button>
        </div>
      )}

      {tab === "overview" &&
        (dash ? (
          <Overview d={dash} onApprovals={() => setTab("approvals")} onProduct={(sku) => { setOpenSku(sku); setTab("products"); }} />
        ) : (
          <div className="muted">Loading your numbers…</div>
        ))}

      {tab === "approvals" && (
        <>
      <section className="card">
        <h2>Waiting for approval ({pending.length})</h2>
        {pending.length === 0 ? (
          <p className="muted">Nothing is waiting. New supplier prices appear here and on Telegram.</p>
        ) : (
          <div className="od-wrap"><table className="ap">
            <thead>
              <tr><th>Product</th><th>Cost</th><th>Choices</th><th>Market</th><th>Source</th><th /></tr>
            </thead>
            <tbody>
              {pending.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.name ?? p.sku}</b><div className="muted">{p.sku}</div></td>
                  <td data-l="Cost">{p.oldCost.toFixed(2)} → {p.newCost.toFixed(2)}</td>
                  <td data-l="Choices">
                    <div className="muted">now {p.oldPrice.toFixed(2)}</div>
                    {p.options
                      ? choicesFor(p).map((c) => (
                          <div key={c.action}>
                            {c.label}: <b>{p.options![c.action]!.price.toFixed(2)}</b>{" "}
                            <span className="muted" style={{ color: p.options![c.action]!.belowMin ? "var(--bad)" : undefined }}>
                              ({p.options![c.action]!.marginPct.toFixed(1)}%{p.options![c.action]!.belowMin ? " ⚠️" : ""})
                            </span>
                            {p.options![c.action]!.belowMarket === true && <span className="muted"> · under competitors ✅</span>}
                            {p.options![c.action]!.belowMarket === false && <span className="muted"> · not under competitors</span>}
                            {p.options![c.action]!.reason && <div className="muted" style={{ fontSize: 12 }}>{p.options![c.action]!.byAi ? "🤖 AI: " : "💡 "}{p.options![c.action]!.reason}</div>}
                            {p.options![c.action]!.adjusted && (
                              <div className="muted" style={{ fontSize: 12 }}>{p.options![c.action]!.adjusted}</div>
                            )}
                          </div>
                        ))
                      : <b>{p.proposedPrice.toFixed(2)}</b>}
                    {p.quote && <div className="muted" style={{ fontSize: 12, marginTop: 4 }}>✅ “{p.quote}”</div>}
                  </td>
                  <td data-l="Market price" className="muted">{p.market?.typical != null ? `${p.market.typical.toFixed(2)} (${p.market.count} similar)` : p.market?.lowest != null ? `lowest ${p.market.lowest.toFixed(2)} (${p.market.source})` : p.market?.note ?? "—"}</td>
                  <td data-l="Source" className="muted">{p.source}</td>
                  <td>
                    <div className="row">
                      {choicesFor(p).map((c) => (
                        <button key={c.action} className={c.cls} disabled={!!busy} onClick={() => act(p.id, () => call("/api/owner/pending", { method: "POST", body: JSON.stringify({ id: p.id, action: c.action }) }), (d) => `${c.label} saved.${typeof d.price === "number" ? ` The shop price is ${d.price.toFixed(2)}.` : ""}`)}>
                          {c.label}
                        </button>
                      ))}
                      <button className="bad" disabled={!!busy} onClick={() => act(p.id, () => call("/api/owner/pending", { method: "POST", body: JSON.stringify({ id: p.id, action: "reject" }) }), () => "Declined. Nothing changed.")}>Decline</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>


        </>
      )}

      {tab === "products" && dash && (
        <ProductsTab d={dash} open={openSku} setOpen={setOpenSku}>
          {!judge && <section className="card">
            <h2>Add or update a product</h2>
            <ProductForm onSave={(body) => act("save", () => call("/api/store/product-save", { method: "POST", body: JSON.stringify(body) }), () => "Product saved. It shows in the shop within 20 seconds.")} />
          </section>}
        </ProductsTab>
      )}

      {tab === "history" && dash && (
        <HistoryTab d={dash}>
      <section className="card">
        <h2>Audit log</h2>
        <div className="od-wrap"><table>
          <thead><tr><th>When</th><th>Event</th><th>SKU</th><th>By</th><th>Details</th></tr></thead>
          <tbody>
            {audit.map((a) => (
              <tr key={a.id}>
                <td className="muted">{new Date(a.ts).toLocaleString()}</td>
                <td>{a.event}</td>
                <td>{a.sku ?? ""}</td>
                <td>{a.actor}</td>
                <td className="muted" style={{ fontSize: 12, wordBreak: "break-word" }}>{a.details ? JSON.stringify(a.details) : ""}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

        </HistoryTab>
      )}

      {tab === "team" && !judge && <Team sellers={sellers} busy={!!busy} decide={decideSeller} />}

      {tab === "tools" && !judge && <Judges />}

      {tab === "tools" && !judge && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h2>Daily summary on Telegram</h2>
          <p className="muted">Every evening (about 18:00 UTC) you get one message with today&apos;s profit, orders, proposals waiting, low stock and the best seller.</p>
          <button
            className="primary"
            disabled={!!busy}
            onClick={() => act("summary", () => call("/api/cron/daily-summary?force=1", { method: "POST" }), (d) => (d.sent ? "Summary sent. Check Telegram." : "Nothing was sent."))}
          >
            {busy === "summary" ? "Sending…" : "Send summary now"}
          </button>
        </section>
      )}

      {tab === "tools" && (
        <section className="card">
          <h2>Paste a supplier email</h2>
          <p className="muted">Paste any supplier message to see the agent turn it into price proposals on Telegram. Nothing changes in the shop until you approve.</p>
          <PasteForm onSend={(text) => act("paste", () => call("/api/ingest/email", { method: "POST", body: JSON.stringify({ text }) }), (d) => `${(d.proposals as unknown[])?.length ?? 0} proposal(s) sent to Telegram.`)} busy={!!busy} />
        </section>
      )}
      </main>
    </div>
  );
}

function ProductForm({ onSave }: { onSave: (body: Record<string, unknown>) => void }) {
  const [f, setF] = useState({ sku: "", name: "", category: "", cost: "", price: "", stock: "", minMarginPct: "", imageUrl: "", description: "" });
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSave(Object.fromEntries(Object.entries(f).filter(([, v]) => v.trim() !== ""))); }}>
      <p className="muted">To change a product, enter its SKU and only what changes. Empty fields stay as they are.</p>
      <div className="cols">
        <div><label>SKU</label><input value={f.sku} onChange={set("sku")} required /></div>
        <div><label>Category</label><input value={f.category} onChange={set("category")} /></div>
      </div>
      <label>Name (use the real product name so market search finds it)</label>
      <input value={f.name} onChange={set("name")} />
      <div className="cols">
        <div><label>Cost (excl. VAT)</label><input type="number" step="0.01" value={f.cost} onChange={set("cost")} /></div>
        <div><label>Shelf price (incl. VAT)</label><input type="number" step="0.01" value={f.price} onChange={set("price")} /></div>
        <div><label>Stock</label><input type="number" value={f.stock} onChange={set("stock")} placeholder="How many you have" /></div>
        <div><label>Minimum margin %</label><input type="number" step="0.1" value={f.minMarginPct} onChange={set("minMarginPct")} placeholder="20 for a new product" /></div>
      </div>
      <label>Image URL (optional)</label>
      <input value={f.imageUrl} onChange={set("imageUrl")} />
      <label>Description (optional)</label>
      <input value={f.description} onChange={set("description")} />
      <div style={{ marginTop: 12 }}><button className="primary">Save product</button></div>
    </form>
  );
}

function PasteForm({ onSend, busy }: { onSend: (text: string) => void; busy: boolean }) {
  const [text, setText] = useState("");
  return (
    <form onSubmit={(e) => { e.preventDefault(); onSend(text); }}>
      <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste the supplier's message here, for example: ELX-1010 Mechanical Keyboard: +4%" required />
      <div style={{ marginTop: 12 }}><button className="primary" disabled={busy || text.trim().length < 10}>Read and propose prices</button></div>
    </form>
  );
}
