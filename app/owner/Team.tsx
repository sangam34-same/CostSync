"use client";

import { useState } from "react";

export type Seller = { email: string; name: string; business: string; status: "pending" | "approved" | "judge" | "declined"; requestedAt: string; decidedBy: string | null };
type Action = "approve" | "judge" | "decline" | "revoke";
type Decide = (email: string, action: Action, doneText: string) => void;

const STATUS: Record<Seller["status"], { label: string; cls: string }> = {
  pending: { label: "New · limited access", cls: "thin" },
  approved: { label: "Full access", cls: "ok" },
  judge: { label: "Limited access", cls: "split" },
  declined: { label: "No access", cls: "" },
};

export const initials = (text: string) =>
  text.replace(/@.*/, "").split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "?";

const asked = (iso: string) => new Date(iso).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Person({ x, busy, decide }: { x: Seller; busy: boolean; decide: Decide }) {
  const st = STATUS[x.status];
  return (
    <li className="tm-person">
      <span className={`tm-ava is-${x.status}`} aria-hidden="true">{initials(x.name || x.email)}</span>
      <div className="tm-who">
        <b>{x.name || x.email}</b>
        {x.name && <span>{x.email}</span>}
      </div>
      <dl className="tm-meta">
        <div><dt>Business</dt><dd>{x.business || "Not given"}</dd></div>
        <div><dt>Asked</dt><dd>{asked(x.requestedAt)}</dd></div>
      </dl>
      <div className="tm-status">
        <span className={`pill ${st.cls}`}>{st.label}</span>
        {x.decidedBy && <small>by {x.decidedBy}</small>}
      </div>
      <div className="tm-acts">
        {x.status !== "approved" && (
          <button className={x.status === "pending" ? "primary" : ""} disabled={busy} onClick={() => decide(x.email, "approve", `${x.email} can now use the seller portal.`)}>
            {x.status === "declined" ? "Approve" : "Give full access"}
          </button>
        )}
        {x.status !== "judge" && (
          <button disabled={busy} onClick={() => decide(x.email, "judge", `${x.email} now has limited access.`)}>{x.status === "pending" ? "Keep limited" : "Limited access"}</button>
        )}
        {x.status === "pending" && (
          <button className="quiet" disabled={busy} onClick={() => decide(x.email, "decline", `Access removed for ${x.email}.`)}>Remove access</button>
        )}
        {(x.status === "approved" || x.status === "judge") && (
          <button className="quiet" disabled={busy} onClick={() => decide(x.email, "revoke", `Access removed for ${x.email}.`)}>Remove access</button>
        )}
      </div>
    </li>
  );
}

function Group({ title, people, busy, decide }: { title: string; people: Seller[]; busy: boolean; decide: Decide }) {
  if (!people.length) return null;
  return (
    <section className="card tm-group">
      <h2>{title} <span className="tm-count">{people.length}</span></h2>
      <ul className="tm-list">{people.map((x) => <Person key={x.email} x={x} busy={busy} decide={decide} />)}</ul>
    </section>
  );
}

/** Team tab: who asked for access, who has it, and what each kind of access allows. */
export default function Team({ sellers, busy, decide }: { sellers: Seller[]; busy: boolean; decide: Decide }) {
  const [copied, setCopied] = useState(false);
  const waiting = sellers.filter((x) => x.status === "pending");
  const active = sellers.filter((x) => x.status === "approved" || x.status === "judge");
  const declined = sellers.filter((x) => x.status === "declined");

  function copyLink() {
    navigator.clipboard?.writeText(`${window.location.origin}/?signup=seller`).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="tm">
      <div className="tm-main">
        {waiting.length === 0 && (
          <section className="card tm-empty">
            <h2>No new sellers</h2>
            <p className="muted">When someone signs up as a seller, they get limited access at once and appear here.</p>
          </section>
        )}
        <Group title="New sellers" people={waiting} busy={busy} decide={decide} />
        <Group title="People with access" people={active} busy={busy} decide={decide} />
        <Group title="Access removed" people={declined} busy={busy} decide={decide} />
      </div>

      <aside className="tm-side">
        <section className="card">
          <h2>What each access allows</h2>
          <div className="tm-role">
            <span className="pill ok">Full access</span>
            <p>Opens this panel, approves prices and edits products. Give it only to people you trust.</p>
          </div>
          <div className="tm-role">
            <span className="pill split">Limited access</span>
            <p>Everyone who signs up gets this at once. Uses the dashboard and decides on prices. Cannot see names or emails, edit products or manage people.</p>
          </div>
        </section>
        <section className="card">
          <h2>Invite someone</h2>
          <p className="muted">Send this link to a person who needs access. They get limited access as soon as they sign up.</p>
          <button className="tm-copy" onClick={copyLink}>{copied ? "Link copied" : "Copy sign-up link"}</button>
        </section>
      </aside>
    </div>
  );
}
