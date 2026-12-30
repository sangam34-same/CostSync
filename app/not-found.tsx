import type { Metadata } from "next";

export const metadata: Metadata = { title: "Page not found · Gulf Volt" };

export default function NotFound() {
  return (
      <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#0c1a2e", fontFamily: "'DM Sans', system-ui, sans-serif" }}>
        <div style={{ background: "#fff", color: "#0c1a2e", borderRadius: 18, padding: 32, maxWidth: 420 }}>
          <img src="/img/gulfvolt-logo@2x.png" alt="Gulf Volt" style={{ height: 40 }} />
          <h1 style={{ margin: "18px 0 6px", fontSize: 26 }}>This page does not exist</h1>
          <p style={{ margin: "0 0 18px", color: "#5d6877" }}>The link may be old or mistyped.</p>
          <a href="/" style={{ display: "inline-block", background: "#0c1a2e", color: "#fff", border: 0, borderRadius: 10, padding: "11px 18px", fontWeight: 700, textDecoration: "none", font: "inherit", cursor: "pointer" }}>Go to the shop</a>
        </div>
      </main>
  );
}
