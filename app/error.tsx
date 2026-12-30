"use client";

/** Shown when a page fails while loading, instead of a blank screen. */
export default function PageError({ reset }: { reset: () => void }) {
  return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#0c1a2e", fontFamily: "'DM Sans', system-ui, sans-serif" }}>
        <div style={{ background: "#fff", color: "#0c1a2e", borderRadius: 18, padding: 32, maxWidth: 420 }}>
          <img src="/img/gulfvolt-logo@2x.png" alt="Gulf Volt" style={{ height: 40 }} />
          <h1 style={{ margin: "18px 0 6px", fontSize: 26 }}>Something went wrong</h1>
          <p style={{ margin: "0 0 18px", color: "#5d6877" }}>Nothing was changed. Please try again.</p>
          <button onClick={reset} style={{ display: "inline-block", background: "#0c1a2e", color: "#fff", border: 0, borderRadius: 10, padding: "11px 18px", fontWeight: 700, textDecoration: "none", font: "inherit", cursor: "pointer" }}>Try again</button>
        </div>
      </main>
  );
}
