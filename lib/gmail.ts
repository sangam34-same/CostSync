/**
 * Read-only Gmail access with a stored OAuth refresh token (scope gmail.readonly).
 * Uses the Gmail REST API with fetch instead of the large googleapis package.
 * Nothing in the mailbox is changed: no mark-as-read, no delete.
 */
import { requireEnv, settings } from "./env";
import type { SupplierInput } from "./extract";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

async function accessToken(): Promise<string> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: requireEnv("GOOGLE_CLIENT_ID"),
      client_secret: requireEnv("GOOGLE_CLIENT_SECRET"),
      refresh_token: requireEnv("GOOGLE_REFRESH_TOKEN"),
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) {
    // invalid_grant usually means the refresh token expired (consent screen left in Testing)
    throw new Error(`Google token refresh failed: ${data.error ?? res.status} ${data.error_description ?? ""}`);
  }
  return data.access_token;
}

async function gget<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${GMAIL}${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`gmail ${path} ${res.status}`);
  return res.json();
}

type Part = {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: { name: string; value: string }[];
  body?: { data?: string; attachmentId?: string; size?: number };
  parts?: Part[];
};

export type SupplierEmail = {
  id: string;
  from: string;
  subject: string;
  inputs: SupplierInput[];
};

const b64url = (s: string) => Buffer.from(s, "base64url");

export function senderAddress(fromHeader: string): string {
  const m = fromHeader.match(/<([^>]+)>/);
  return (m ? m[1] : fromHeader).trim().toLowerCase();
}

function stripHtml(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function walk(part: Part, out: Part[] = []): Part[] {
  out.push(part);
  for (const p of part.parts ?? []) walk(p, out);
  return out;
}

/** True when the sender is an allow-listed address or comes from an allowed supplier domain. */
export function isAllowedSender(address: string, allowAddresses: string[], allowDomains: string[]): boolean {
  const a = address.toLowerCase();
  if (allowAddresses.includes(a)) return true;
  const domain = a.split("@")[1] ?? "";
  return !!domain && allowDomains.includes(domain);
}

/**
 * Lists emails from the last 2 days sent by SUPPLIER_ALLOWLIST addresses or by any
 * supplier email domain set on a product.
 */
export async function listSupplierEmails(
  isNew: (id: string) => Promise<boolean>,
  supplierDomains: string[],
  max = 10,
): Promise<SupplierEmail[]> {
  const allow = settings.supplierAllowlist();
  const domains = [...new Set(supplierDomains.map((d) => d.toLowerCase()))];
  if (allow.length === 0 && domains.length === 0) return [];
  const token = await accessToken();
  const q = `from:(${[...allow, ...domains].join(" OR ")}) newer_than:2d`;
  const list = await gget<{ messages?: { id: string }[] }>(token, `/messages?maxResults=${max}&q=${encodeURIComponent(q)}`);
  const emails: SupplierEmail[] = [];

  for (const { id } of list.messages ?? []) {
    if (!(await isNew(id))) continue;
    const msg = await gget<{ payload: Part }>(token, `/messages/${id}?format=full`);
    const headers = msg.payload.headers ?? [];
    const from = headers.find((h) => h.name.toLowerCase() === "from")?.value ?? "";
    const subject = headers.find((h) => h.name.toLowerCase() === "subject")?.value ?? "";
    // Double-check the sender: Gmail search is fuzzy, the allow-list is not.
    if (!isAllowedSender(senderAddress(from), allow, domains)) continue;

    const parts = walk(msg.payload);
    const inputs: SupplierInput[] = [];
    const plain = parts.find((p) => p.mimeType === "text/plain" && p.body?.data && !p.filename);
    const html = parts.find((p) => p.mimeType === "text/html" && p.body?.data && !p.filename);
    const body = plain ? b64url(plain.body!.data!).toString("utf8") : html ? stripHtml(b64url(html.body!.data!).toString("utf8")) : "";
    if (body.trim()) inputs.push({ kind: "text", text: `Subject: ${subject}\nFrom: ${from}\n\n${body}` });

    for (const p of parts) {
      if (!p.filename || !p.body?.attachmentId) continue;
      if ((p.body.size ?? 0) > 15 * 1024 * 1024) continue;
      const mime = (p.mimeType ?? "").toLowerCase();
      const isPdf = mime === "application/pdf" || p.filename.toLowerCase().endsWith(".pdf");
      const isImage = mime.startsWith("image/");
      if (!isPdf && !isImage) continue;
      const att = await gget<{ data: string }>(token, `/messages/${id}/attachments/${p.body.attachmentId}`);
      const base64 = b64url(att.data).toString("base64");
      inputs.push(isPdf ? { kind: "pdf", base64 } : { kind: "image", base64, mime });
    }
    emails.push({ id, from, subject, inputs });
  }
  return emails;
}
