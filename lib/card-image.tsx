/**
 * Renders the Telegram approval card as a PNG (dark, card-based design), so the owner sees a
 * clean visual summary instead of a wall of text. Drawn with next/og (Satori + Resvg), no browser.
 * Icons are inline SVG and fonts are bundled, so rendering needs no network access.
 */
import { readFile } from "node:fs/promises";
import { ImageResponse } from "next/og";
import type { MarketResult } from "./market";
import type { PriceOptions } from "./decisions";
import { priceGuard } from "./decisions";
import { settings } from "./env";
import { change, money, moneyShort, recommendationWhy, unitProfit } from "./telegram";

export type CardInput = {
  sku: string;
  productName: string;
  supplier?: string | null;
  oldCost: number;
  newCost: number;
  oldPrice: number;
  options: PriceOptions;
  market: MarketResult | null;
  minMarginPct: number;
  unitsPerMonth?: number | null;
  quoteVerified?: boolean;
};

/** After a decision the card gets a banner: approved (green) or declined (red). */
export type CardStatus = { kind: "approved" | "declined"; title: string; detail: string };

const C = {
  bg: "#0b1220",
  panel: "#121b2e",
  panel2: "#0f1729",
  line: "#22304a",
  text: "#e8eefc",
  muted: "#8fa1c2",
  blue: "#5b8cff",
  blueSoft: "#1b2a4d",
  green: "#3ecf8e",
  greenSoft: "#123526",
  amber: "#f5b544",
  amberSoft: "#3a2c12",
  red: "#ff6b6b",
  redSoft: "#3a1717",
};

let fontsPromise: Promise<{ name: string; data: ArrayBuffer; weight: 400 | 500 | 600 | 700; style: "normal" }[]> | null = null;
function fonts() {
  fontsPromise ??= Promise.all(
    ([
      ["Regular", 400],
      ["Medium", 500],
      ["SemiBold", 600],
      ["Bold", 700],
    ] as const).map(async ([file, weight]) => {
      const buf = await readFile(new URL(`./fonts/Geist-${file}.ttf`, import.meta.url));
      return { name: "Geist", data: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, weight, style: "normal" as const };
    }),
  );
  return fontsPromise;
}

/* ---------- small icons (inline SVG) ---------- */
const Icon = {
  trend: (c: string) => (
    <svg width="58" height="58" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 20h16" />
      <path d="M6 16v-3M11 16V9M16 16v-6" />
      <path d="M5 9l5-4 4 3 6-5" />
    </svg>
  ),
  tag: (c: string) => (
    <svg width="34" height="34" viewBox="0 0 24 24" fill={c}>
      <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9zm5-5.5A1.5 1.5 0 1 0 8 9.5a1.5 1.5 0 0 0 0-3z" />
    </svg>
  ),
  star: (c: string, s = 30) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill={c}>
      <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" />
    </svg>
  ),
  check: (c: string, s = 26) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  ),
  cross: (c: string, s = 26) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3" strokeLinecap="round">
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  ),
  split: (c: string) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4" />
    </svg>
  ),
  shield: (c: string) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill={c}>
      <path d="M12 2l8 3v6c0 5-3.4 9.3-8 11-4.6-1.7-8-6-8-11V5l8-3z" />
    </svg>
  ),
  bars: (c: string) => (
    <svg width="34" height="34" viewBox="0 0 24 24" fill={c}>
      <rect x="3" y="12" width="4.5" height="9" rx="1" />
      <rect x="9.75" y="7" width="4.5" height="14" rx="1" />
      <rect x="16.5" y="3" width="4.5" height="18" rx="1" />
    </svg>
  ),
  store: (c: string) => (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinejoin="round">
      <path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6" />
    </svg>
  ),
  alert: (c: string, s = 26) => (
    <svg width={s} height={s} viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="3.2" strokeLinecap="round">
      <path d="M12 5v9" />
      <path d="M12 19h.01" />
    </svg>
  ),
  info: (c: string) => (
    <svg width="28" height="28" viewBox="0 0 24 24" fill={c}>
      <circle cx="12" cy="12" r="10" />
      <rect x="11" y="10" width="2" height="7" rx="1" fill="#0b1220" />
      <circle cx="12" cy="7" r="1.3" fill="#0b1220" />
    </svg>
  ),
};

function Pill({ children, color, bg }: { children: React.ReactNode; color: string; bg: string }) {
  return <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 18px", borderRadius: 999, background: bg, color, fontSize: 30, fontWeight: 700 }}>{children}</div>;
}

function Panel({ children, style }: { children: React.ReactNode; style?: React.CSSProperties }) {
  return <div style={{ display: "flex", background: C.panel, border: `2px solid ${C.line}`, borderRadius: 26, padding: 28, ...style }}>{children}</div>;
}

export function cardElement(d: CardInput, status?: CardStatus) {
  const vat = settings.vatPct();
  const rec = d.options.pass;
  const costPct = change(d.oldCost, d.newCost);
  const costDown = d.newCost < d.oldCost;
  const units = d.unitsPerMonth && d.unitsPerMonth > 0 ? d.unitsPerMonth : null;
  const today = units ? unitProfit(d.oldPrice, d.oldCost, vat) * units : null;
  const delta = (price: number) => (units && today != null ? unitProfit(price, d.newCost, vat) * units - today : null);

  // Rival position
  let rival: { color: string; bg: string; text: string; ok?: boolean };
  if (d.market?.lowest != null) {
    const g = priceGuard({ cost: d.newCost, vatPct: vat, minMarginPct: d.minMarginPct, ending: settings.priceEnding(), lowestMarket: d.market.lowest });
    if (rec.price < d.market.lowest) rival = { color: C.green, bg: C.greenSoft, text: `Cheaper than every rival (lowest ${money(d.market.lowest)})`, ok: true };
    else if (g.canBeatMarket) rival = { color: C.amber, bg: C.amberSoft, text: `Rivals from ${money(d.market.lowest)} · room to go to ${money(g.cap!)}` };
    else rival = { color: C.amber, bg: C.amberSoft, text: `Rivals from ${money(d.market.lowest)} · below your ${d.minMarginPct}% floor (${money(g.floor)})` };
  } else {
    rival = { color: C.muted, bg: C.panel2, text: `No rival prices found · every option keeps ≥ ${d.minMarginPct}% margin`, ok: true };
  }

  const rows = [
    { key: "pass" as const, label: "Approve", icon: Icon.star(C.blue, 30) },
    { key: "split" as const, label: "Split", icon: Icon.split(C.blue) },
    { key: "absorb" as const, label: "Keep", icon: Icon.shield(C.blue) },
  ];
  const cols = units ? ["Action", "Price", "Margin", "Δ/mo"] : ["Action", "Price", "Margin"];
  const colW = units ? [330, 230, 200, 180] : [400, 290, 250];
  const offers = (d.market?.offers ?? []).slice(0, 2);

  return (
    <div style={{ display: "flex", flexDirection: "column", width: 1080, background: C.bg, padding: 32, gap: 22, fontFamily: "Geist", color: C.text }}>
      {status && (
        <div style={{ display: "flex", alignItems: "center", gap: 18, padding: "22px 28px", borderRadius: 26, background: status.kind === "approved" ? C.greenSoft : C.redSoft, border: `2px solid ${status.kind === "approved" ? C.green : C.red}` }}>
          {status.kind === "approved" ? Icon.check(C.green, 40) : Icon.cross(C.red, 40)}
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 38, fontWeight: 700, color: status.kind === "approved" ? C.green : C.red }}>{status.title}</div>
            <div style={{ fontSize: 28, color: C.muted }}>{status.detail}</div>
          </div>
        </div>
      )}

      {/* Header */}
      <Panel style={{ alignItems: "center", gap: 26 }}>
        <div style={{ display: "flex", width: 96, height: 96, borderRadius: 22, background: C.blueSoft, alignItems: "center", justifyContent: "center" }}>{Icon.trend(C.blue)}</div>
        <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
          <div style={{ fontSize: 46, fontWeight: 700 }}>{d.productName}</div>
          <div style={{ display: "flex", fontSize: 30, color: C.muted, gap: 14, alignItems: "center" }}>
            <span>{d.sku}</span>
            {d.supplier ? <span>•</span> : null}
            {d.supplier ? <span>{d.supplier}</span> : null}
            {d.quoteVerified ? <span style={{ display: "flex", marginLeft: 6 }}>{Icon.check(C.green, 26)}</span> : null}
          </div>
        </div>
        <Pill color={costDown ? C.blue : C.amber} bg={costDown ? C.blueSoft : C.amberSoft}>{costPct}</Pill>
      </Panel>

      {/* Cost + recommendation */}
      <div style={{ display: "flex", gap: 22 }}>
        <Panel style={{ flex: 1, gap: 22, alignItems: "flex-start" }}>
          <div style={{ display: "flex", paddingTop: 6 }}>{Icon.tag(C.muted)}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 28, color: C.muted }}>Supplier cost</div>
            <div style={{ fontSize: 42, fontWeight: 700 }}>{`${money(d.oldCost)} → ${money(d.newCost)}`}</div>
            <div style={{ fontSize: 30, fontWeight: 600, color: costDown ? C.blue : C.amber }}>{costPct}</div>
          </div>
        </Panel>
        <Panel style={{ flex: 1, gap: 22, alignItems: "flex-start", border: `2px solid ${C.blue}` }}>
          <div style={{ display: "flex", paddingTop: 4 }}>{Icon.star(C.blue, 36)}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ fontSize: 28, color: C.muted }}>Recommended price</div>
            <div style={{ fontSize: 52, fontWeight: 700 }}>{money(rec.price)}</div>
            <div style={{ fontSize: 28, color: C.muted }}>{`now ${money(d.oldPrice)} · ${rec.marginPct.toFixed(1)}% margin`}</div>
          </div>
        </Panel>
      </div>

      {/* Why */}
      <Panel style={{ alignItems: "center", gap: 22, borderLeft: `6px solid ${C.blue}` }}>
        <div style={{ display: "flex", width: 56, height: 56, borderRadius: 999, background: C.blue, alignItems: "center", justifyContent: "center" }}>{Icon.check("#ffffff", 30)}</div>
        <div style={{ display: "flex", flex: 1, fontSize: 32, lineHeight: 1.35 }}>{recommendationWhy(d, rec)}</div>
      </Panel>

      {/* Strategy table */}
      <Panel style={{ flexDirection: "column", gap: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          {Icon.bars(C.blue)}
          <div style={{ fontSize: 36, fontWeight: 700 }}>Price strategy</div>
        </div>
        <div style={{ display: "flex", flexDirection: "column", border: `2px solid ${C.line}`, borderRadius: 18 }}>
          <div style={{ display: "flex", padding: "16px 22px", borderBottom: `2px solid ${C.line}`, color: C.muted, fontSize: 28 }}>
            {cols.map((c, i) => (
              <div key={c} style={{ display: "flex", width: colW[i], justifyContent: i === 0 ? "flex-start" : "center" }}>{c}</div>
            ))}
          </div>
          {rows.map((r, idx) => {
            const o = d.options[r.key];
            const dm = delta(o.price);
            const cells = [
              <div key="a" style={{ display: "flex", alignItems: "center", gap: 16 }}>{r.icon}<span style={{ fontWeight: r.key === "pass" ? 700 : 500 }}>{r.label}</span></div>,
              money(o.price),
              `${o.marginPct.toFixed(1)}%`,
              ...(dm != null ? [`${dm >= 0 ? "+" : ""}${moneyShort(dm)}`] : []),
            ];
            return (
              <div key={r.key} style={{ display: "flex", padding: "16px 22px", fontSize: 32, background: r.key === "pass" ? C.blueSoft : "transparent", borderBottom: idx < rows.length - 1 ? `2px solid ${C.line}` : "none", borderRadius: idx === rows.length - 1 ? "0 0 16px 16px" : 0 }}>
                {cells.map((cell, i) => (
                  <div key={i} style={{ display: "flex", width: colW[i], justifyContent: i === 0 ? "flex-start" : "center", color: i === 3 && dm != null ? (dm >= 0 ? C.green : C.red) : C.text, fontWeight: i === 1 ? 600 : 500 }}>{cell}</div>
                ))}
              </div>
            );
          })}
        </div>
        {units && today != null ? (
          <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 26, color: C.muted }}>
            {Icon.info(C.muted)}
            <span>{`Δ/mo = change in monthly profit vs. today (${moneyShort(today)}/mo at ~${units} sold)`}</span>
          </div>
        ) : null}
        <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "18px 22px", borderRadius: 18, background: rival.bg, border: `2px solid ${rival.color}`, fontSize: 30 }}>
          <div style={{ display: "flex", width: 44, height: 44, borderRadius: 999, background: rival.color, alignItems: "center", justifyContent: "center" }}>{rival.ok ? Icon.check(C.bg, 26) : Icon.alert(C.bg, 26)}</div>
          <span>{rival.text}</span>
        </div>
        {offers.length ? (
          <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "18px 22px", borderRadius: 18, background: C.panel2, border: `2px solid ${C.line}` }}>
            {Icon.store(C.muted)}
            <div style={{ display: "flex", flexDirection: "column", flex: 1, gap: 6 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 28 }}>
                <span>Market</span>
                <span style={{ display: "flex", padding: "2px 14px", borderRadius: 999, background: d.market?.source === "live" ? C.greenSoft : C.panel, color: d.market?.source === "live" ? C.green : C.muted, fontSize: 24 }}>{d.market?.source === "live" ? "live" : "saved"}</span>
              </div>
              <div style={{ display: "flex", gap: 40, fontSize: 30 }}>
                {offers.map((o, i) => (
                  <div key={i} style={{ display: "flex", gap: 18 }}>
                    <span style={{ color: C.muted }}>{o.seller.length > 22 ? `${o.seller.slice(0, 21)}…` : o.seller}</span>
                    <span style={{ fontWeight: 700 }}>{money(o.price, o.currency)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Panel>
    </div>
  );
}

/** PNG bytes of the card. Height adapts to the content. */
export async function renderCardPng(d: CardInput, status?: CardStatus): Promise<Buffer> {
  const hasDelta = !!(d.unitsPerMonth && d.unitsPerMonth > 0);
  const height = 1320 + (status ? 150 : 0) + (hasDelta ? 50 : 0) - ((d.market?.offers?.length ?? 0) ? 0 : 130);
  const res = new ImageResponse(cardElement(d, status), { width: 1080, height, fonts: await fonts() });
  return Buffer.from(await res.arrayBuffer());
}
