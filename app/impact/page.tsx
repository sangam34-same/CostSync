import type { Metadata } from "next";
import { loadImpact, type Impact } from "@/lib/impact";
import { formatDuration } from "@/lib/impact-math";
import AutoRefresh from "./AutoRefresh";
import BackButton from "../components/BackButton";
import "./impact.css";

export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "CostSync · Impact",
  description: "An AI pricing agent that keeps a small shop's prices in step with supplier costs, with the owner in control.",
};

const DECISION_NAME: Record<string, string> = { pass: "Approved", market: "Market price", split: "Split", absorb: "Kept price", reject: "Declined" };

function money(n: number, currency: string) {
  return new Intl.NumberFormat("en", { style: "currency", currency, maximumFractionDigits: n >= 1000 ? 0 : 2 }).format(n);
}

function Bars({ items, unit }: { items: { label: string; value: number; note?: string }[]; unit: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="im-bars">
      {items.map((i) => (
        <li key={i.label} title={`${i.label}: ${i.value} ${unit}`}>
          <span className="im-bar-label">{i.label}</span>
          <span className="im-bar-track">
            <span className="im-bar" style={{ width: i.value ? `max(4px, ${(i.value / max) * 100}%)` : 0 }} />
          </span>
          <span className="im-bar-value">{i.value}</span>
          {i.note && <span className="im-bar-note">{i.note}</span>}
        </li>
      ))}
    </ul>
  );
}

export default async function ImpactPage() {
  let data: Impact | null = null;
  try {
    data = await loadImpact();
  } catch (e) {
    console.error("impact page: live data unavailable", e);
  }
  const s = data?.summary;
  const cur = data?.currency ?? "EUR";
  const hasActivity = !!s && s.proposals > 0;
  const decided = s ? s.decisions.pass + s.decisions.market + s.decisions.split + s.decisions.absorb + s.decisions.reject : 0;

  return (
    <div className="im">
      <header className="im-top">
        <div className="im-wrap im-top-in">
          <a className="im-brand" href="/">
            <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4 14h6l-1 8 9-12h-6z" fill="var(--im-gold)" /></svg>
            <span>Cost<b>Sync</b></span>
          </a>
          <nav className="im-nav">
            <span className={`im-live ${data ? "ok" : "bad"}`}>
              <span className="im-dot" />
              {data ? <AutoRefresh renderedAt={new Date().toISOString()} /> : "offline"}
            </span>
            <a href="#how">How it works</a>
            <a href="/">Live shop</a>
            <a href="/owner">Owner panel</a>
          </nav>
        </div>
      </header>

      <main>
        <div className="im-wrap back-row">
          <BackButton />
        </div>
        <div className="im-wrap im-hero">
          <p className="im-eyebrow">AI pricing agent for small retailers</p>
          <h1>Supplier costs change every week. Small shops find out too late.</h1>
          <p className="im-lead">
            CostSync reads supplier emails, PDF bills, photos and messages, works out a fair new price, checks the market,
            and asks the owner on Telegram. The shop updates the moment the owner taps. Nothing changes without them.
          </p>
          <div className="im-cta">
            <a className="im-btn primary" href="/">Open the live shop</a>
            <a className="im-btn" href="#how">See how it works</a>
          </div>

          <div className="im-kpis" aria-label="Live impact">
            <div className="im-kpi">
              <span>Margin protected</span>
              <b>{s ? money(s.marginProtectedMonthly, cur) : "–"}</b>
              <small>a month, from cost increases the owner acted on</small>
            </div>
            <div className="im-kpi">
              <span>Cost changes caught</span>
              <b>{s ? s.proposals : "–"}</b>
              <small>{s ? `${s.costIncreases} up · ${s.costDecreases} down` : "from supplier messages"}</small>
            </div>
            <div className="im-kpi">
              <span>Owner decision time</span>
              <b>{s ? formatDuration(s.medianDecisionMinutes) : "–"}</b>
              <small>median, from proposal to tap</small>
            </div>
            <div className="im-kpi">
              <span>Manual work saved</span>
              <b>{s ? `${(s.manualMinutesSaved / 60).toFixed(1).replace(/\.0$/, "")} h` : "–"}</b>
              <small>at {data?.manualMinutesPerChange ?? 10} min per price updated by hand</small>
            </div>
          </div>
          {!data && <p className="im-banner">Live numbers are unavailable right now. Everything below still explains how CostSync works.</p>}
          {data && !hasActivity && (
            <p className="im-banner">
              No supplier changes yet. Open the <a href="/owner">owner panel</a> and paste a supplier message under <b>Tools</b>, then
              choose on the Telegram card: this page fills in within 20 seconds.
            </p>
          )}
        </div>

        <div className="im-band">
          <div className="im-wrap">
            <h2>The problem</h2>
            <div className="im-cards3">
              <div className="im-card">
                <h3>Cost changes arrive everywhere</h3>
                <p>Price lists come by email, as PDF bills, as photos of paper invoices and as chat messages. Nobody reads them all on the day.</p>
              </div>
              <div className="im-card">
                <h3>Updating prices by hand is slow</h3>
                <p>For every line: find the product, work out the new price with VAT and margin, check competitors, then edit the shop.</p>
              </div>
              <div className="im-card">
                <h3>Every day of delay costs margin</h3>
                <p>When a cost goes up and the shelf price stays, each sale earns less, often without the owner noticing until month end.</p>
              </div>
            </div>
          </div>
        </div>

        <div className="im-wrap" id="how">
          <h2>How it works</h2>
          <ol className="im-flow">
            <li><b>Read</b><span>Supplier email, or a message, PDF or photo of a paper bill on Telegram. AI extracts each product and its new cost.</span></li>
            <li><b>Check</b><span>The number must appear in the line it quotes, and that line in the message. Foreign currencies are converted or skipped.</span></li>
            <li><b>Price</b><span>Code does the math: minimum margin, tax and live market prices give a list of safe prices. The AI picks the best one and says why.</span></li>
            <li><b>Ask</b><span>One Telegram card per product: Approve, Market, Split, Keep or Decline, with the profit each price leaves.</span></li>
            <li><b>Update</b><span>One tap updates the shop, the price history and the audit log, in a single database transaction.</span></li>
          </ol>
          <div className="im-cards3" style={{ marginTop: 20 }}>
            <div className="im-card"><h3>Ask it anything about the shop</h3><p>&ldquo;Which products make the least profit?&rdquo; Every number in the answer comes from the shop&apos;s own records, not from the AI.</p></div>
            <div className="im-card"><h3>Find a cheaper supplier</h3><p>Only when the owner asks. It searches wholesalers around the world and lists phone, email, address and any price they publish. Missing details say &ldquo;not listed&rdquo;.</p></div>
            <div className="im-card"><h3>Nothing gets forgotten</h3><p>Email is checked every 10 seconds, day and night. Unanswered cards bring a daily reminder, and each evening ends with a short summary.</p></div>
          </div>
        </div>

        <div className="im-wrap" id="live">
          <h2>Live from this shop{data?.since ? <small> since {data.since.toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}</small> : null}</h2>
          <div className="im-grid2">
            <div className="im-card">
              <h3>What the owner decided</h3>
              {s && decided + s.decisions.waiting + s.decisions.expired > 0 ? (
                <Bars
                  unit="proposals"
                  items={[
                    { label: "Approved", value: s.decisions.pass },
                    { label: "Market price", value: s.decisions.market },
                    { label: "Split", value: s.decisions.split },
                    { label: "Kept price", value: s.decisions.absorb },
                    { label: "Declined", value: s.decisions.reject },
                    { label: "Expired unanswered", value: s.decisions.expired },
                    { label: "Waiting now", value: s.decisions.waiting },
                  ]}
                />
              ) : (
                <p className="im-muted">No decisions yet.</p>
              )}
              <p className="im-muted">The agent proposes; the owner decides. Declined and expired proposals change nothing.</p>
            </div>
            <div className="im-card">
              <h3>Where supplier changes came from</h3>
              {data && data.channels.length ? (
                <Bars unit="messages" items={data.channels.map((c) => ({ label: c.label, value: c.count }))} />
              ) : (
                <p className="im-muted">No supplier messages read yet.</p>
              )}
              <p className="im-muted">{data ? `${data.messagesRead} message${data.messagesRead === 1 ? "" : "s"} read in total.` : ""}</p>
            </div>
          </div>

          <div className="im-trust">
            <div><b>{data ? data.linesDropped : "–"}</b><span>lines dropped by trust checks</span></div>
            <div><b>{data ? data.linesUnmatched : "–"}</b><span>unmatched lines skipped, never guessed</span></div>
            <div><b>{data ? data.readFailures : "–"}</b><span>unreadable messages, nothing changed</span></div>
            <div><b>{data ? `${data.productsBelowMinMargin}/${data.products}` : "–"}</b><span>products below minimum margin now</span></div>
            <div><b>{data ? data.orders : "–"}</b><span>shop orders{data && data.orders ? `, ${money(data.revenue, cur)}` : ""}</span></div>
          </div>

          {data && data.recent.length > 0 && (
            <div className="im-card im-recent">
              <h3>Latest decisions</h3>
              <div className="im-scroll">
                <table>
                  <thead>
                    <tr><th>When</th><th>Product</th><th>Decision</th><th className="num">Old price</th><th className="num">New price</th><th>Channel</th></tr>
                  </thead>
                  <tbody>
                    {data.recent.map((r, i) => (
                      <tr key={i}>
                        <td>{r.at.toLocaleString("en", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                        <td>{r.product}</td>
                        <td><span className={`im-tag ${r.decision}`}>{DECISION_NAME[r.decision] ?? r.decision}</span></td>
                        <td className="num">{money(r.oldPrice, cur)}</td>
                        <td className="num">{r.decision === "reject" ? <s>{money(r.newPrice, cur)}</s> : money(r.newPrice, cur)}</td>
                        <td>{r.channel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="im-band">
          <div className="im-wrap">
            <h2>Built to be trusted</h2>
            <ul className="im-rules">
              <li><b>Owner in control.</b> No price or cost changes without a tap. The owner is reminded every day until they decide, and a newer cost replaces an older proposal.</li>
              <li><b>AI reads and advises, code sets the limits.</b> Tested code works out the safe prices: profitable and, when possible, not above the market. The AI picks the best one from that list and cannot invent a price.</li>
              <li><b>Quoted evidence.</b> Every price must appear in the exact line it came from, shown on the card for a two-second check.</li>
              <li><b>Exactly once.</b> A decision is one database statement; tapping twice changes nothing. Messages are never processed twice.</li>
              <li><b>Private by design.</b> Gmail access is read-only, and only supplier price updates are used. Public pages never show cost or margin per product.</li>
              <li><b>Fully auditable.</b> Every read, proposal, decision and order is in the audit log in the owner panel.</li>
            </ul>
          </div>
        </div>

        <div className="im-wrap">
          <h2>Who benefits</h2>
          <div className="im-cards3">
            <div className="im-card"><h3>Shop owners</h3><p>Keep their margin when suppliers raise prices, and pass on savings when costs drop, in minutes instead of days.</p></div>
            <div className="im-card"><h3>Customers</h3><p>Prices follow real costs, cost drops show up as price drops, and the shop shows what changed and when.</p></div>
            <div className="im-card"><h3>Small retail</h3><p>Tools that large chains build in-house, made simple enough for a single owner with a phone.</p></div>
          </div>
        </div>

        <div className="im-wrap im-method">
          <h2>How these numbers are worked out</h2>
          <ul>
            <li><b>Margin protected</b>: for each cost increase the owner approved in full, at the market price or split, the net price increase (VAT removed) times the product&apos;s monthly sales. Kept and declined changes count as zero.{s && s.changesWithoutVolume > 0 ? ` ${s.changesWithoutVolume} increase(s) are left out because the product has no monthly sales set.` : ""}</li>
            <li><b>Cost changes caught</b>: every price proposal the agent made from a supplier message.</li>
            <li><b>Owner decision time</b>: median time from the card being created to the owner&apos;s choice.</li>
            <li><b>Manual work saved</b>: proposals × {data?.manualMinutesPerChange ?? 10} minutes, an assumption you can change with <code>MANUAL_MINUTES_PER_CHANGE</code>.</li>
            <li>Monthly sales and costs in the demo catalogue are sample values. All counts come straight from the database and refresh every 20 seconds.</li>
          </ul>
          <p className="im-stack">Next.js on Cloudflare Workers · Neon Postgres · Groq and Gemini · Serper market search · Telegram Bot API · Gmail API</p>
        </div>
      </main>
    </div>
  );
}
