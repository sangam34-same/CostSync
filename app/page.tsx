"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Product = {
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  imageUrl: string | null;
  description: string | null;
  offerLabel: string | null;
};

const POLL_MS = 20_000;

export default function Shop() {
  const [products, setProducts] = useState<Product[]>([]);
  const [currency, setCurrency] = useState("AED");
  const [error, setError] = useState<string | null>(null);
  const [changed, setChanged] = useState<Set<string>>(new Set());
  const [ordering, setOrdering] = useState<Product | null>(null);
  const prev = useRef<Map<string, number>>(new Map());

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/store/products", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const moved = new Set<string>();
      for (const p of data.products as Product[]) {
        const before = prev.current.get(p.sku);
        if (before !== undefined && before !== p.price) moved.add(p.sku);
        prev.current.set(p.sku, p.price);
      }
      setProducts(data.products);
      setCurrency(data.currency);
      setChanged(moved);
      setError(null);
    } catch (e) {
      setError(`Could not load products (${String(e)})`);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    return () => clearInterval(t);
  }, [load]);

  return (
    <div className="wrap">
      <header className="top">
        <div>
          <h1>⚡ Gulf Volt</h1>
          <div className="muted">Electronics in the UAE. Prices include 5% VAT and refresh every 20 seconds.</div>
        </div>
        <a href="/owner" className="muted">Owner</a>
      </header>
      {error && <div className="msg err">{error}</div>}
      <div className="grid">
        {products.map((p) => (
          <div key={p.sku} className={`card ${changed.has(p.sku) ? "flash" : ""}`}>
            {p.imageUrl && <img src={p.imageUrl} alt="" style={{ width: "100%", borderRadius: 8, marginBottom: 8 }} />}
            <div className="muted">{p.category}</div>
            <h3>{p.name}</h3>
            {p.description && <div className="muted">{p.description}</div>}
            <div className="price">
              {currency} {p.price.toFixed(2)}
            </div>
            <div className="row" style={{ justifyContent: "space-between" }}>
              {p.offerLabel ? <span className={`badge ${p.offerLabel === "Price drop" ? "drop" : ""}`}>{p.offerLabel}</span> : <span />}
              <span className="muted">{p.stock > 0 ? `${p.stock} in stock` : "Out of stock"}</span>
            </div>
            <div style={{ marginTop: 10 }}>
              <button className="primary" disabled={p.stock < 1} onClick={() => setOrdering(p)}>
                Order
              </button>
            </div>
          </div>
        ))}
      </div>
      {ordering && <OrderForm product={ordering} currency={currency} onDone={() => { setOrdering(null); load(); }} />}
    </div>
  );
}

function OrderForm({ product, currency, onDone }: { product: Product; currency: string; onDone: () => void }) {
  const [qty, setQty] = useState(1);
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/store/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sku: product.sku, qty, customerName: name, contact }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) setMsg({ ok: true, text: `Order #${data.orderId} placed. Total ${currency} ${data.total.toFixed(2)}.` });
    else setMsg({ ok: false, text: data.error ?? "Order failed" });
  }

  return (
    <section className="card" style={{ maxWidth: 420 }}>
      <h2>Order {product.name}</h2>
      <form onSubmit={submit}>
        <label>Quantity</label>
        <input type="number" min={1} max={Math.min(20, product.stock)} value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        <label>Your name</label>
        <input value={name} onChange={(e) => setName(e.target.value)} required />
        <label>Phone or email</label>
        <input value={contact} onChange={(e) => setContact(e.target.value)} required />
        <div className="row" style={{ marginTop: 12 }}>
          <button className="primary" disabled={busy}>Place order</button>
          <button type="button" onClick={onDone}>Close</button>
        </div>
      </form>
      {msg && <div className={`msg ${msg.ok ? "ok" : "err"}`}>{msg.text}</div>}
    </section>
  );
}
