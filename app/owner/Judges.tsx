"use client";
import { useCallback, useEffect, useState } from "react";

type Info = { enabled: boolean; code: string | null; bot: string | null; judges: { chatId: number; name: string; joinedAt: string }[] };

/** Tools tab card: how demo judges join the Telegram bot, who has joined, and removal. */
export default function Judges() {
  const [info, setInfo] = useState<Info | null>(null);
  const [msg, setMsg] = useState("");
  const load = useCallback(async () => {
    const r = await fetch("/api/owner/judges", { cache: "no-store", credentials: "same-origin" });
    if (r.ok) setInfo(await r.json());
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => { if (!document.hidden) load(); }, 20000);
    return () => clearInterval(t);
  }, [load]);

  async function post(body: object) {
    const r = await fetch("/api/owner/judges", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setMsg(r.ok ? `Removed ${d.removed ?? 0}.` : d.error || "Could not remove.");
    load();
  }

  if (!info) return null;
  const line = info.enabled ? `/join ${info.code}` : "";
  return (
    <section className="card" style={{ marginBottom: 16 }}>
      <h2>Demo judges on Telegram</h2>
      {!info.enabled ? (
        <p className="muted">Judge access is off. Set <code>JUDGE_JOIN_CODE</code> to switch it on.</p>
      ) : (
        <>
          <p className="muted">
            Judges open the bot{info.bot ? <> <b>@{info.bot}</b></> : null} in Telegram and send the line below. They then receive every approval card and can tap Approve, Split, Keep or Decline, or send their own supplier text. Their decisions change the demo shop, so share the code only with judges.
          </p>
          <p>
            <code style={{ fontSize: 16, padding: "6px 10px", background: "#eef1f6", borderRadius: 8 }}>{line}</code>{" "}
            <button type="button" onClick={() => navigator.clipboard?.writeText(line).then(() => setMsg("Copied."))}>Copy</button>
          </p>
          {info.judges.length === 0 ? (
            <p className="muted">Nobody has joined yet.</p>
          ) : (
            <table className="tbl">
              <tbody>
                {info.judges.map((j) => (
                  <tr key={j.chatId}>
                    <td>{j.name || "judge"}</td>
                    <td className="muted">joined {new Date(j.joinedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</td>
                    <td><button type="button" onClick={() => post({ action: "remove", chatId: j.chatId })}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {info.judges.length > 0 && (
            <p><button type="button" className="danger" onClick={() => confirm("Remove every judge? They stop getting cards.") && post({ action: "clear" })}>Remove all judges</button></p>
          )}
          {msg && <p className="muted">{msg}</p>}
        </>
      )}
    </section>
  );
}
