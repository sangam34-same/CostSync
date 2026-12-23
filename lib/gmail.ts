/**
 * Read-only Gmail access with a stored OAuth refresh token (scope gmail.readonly).
 * Uses the Gmail REST API with fetch instead of the large googleapis package.
 * Nothing in the mailbox is changed: no mark-as-read, no delete.
 */
import { requireEnv, settings } from "./env";
import type { SupplierInput } from "./extract";

const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";

// One token works for an hour. Keeping it saves a round trip on every check.
let cached: { token: string; until: number; key: string } | null = null;

async function accessToken(): Promise<string> {
  const key = requireEnv("GOOGLE_REFRESH_TOKEN");
  if (cached && cached.key === key && cached.until > Date.now()) return cached.token;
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
  cached = { token: data.access_token, key, until: Date.now() + (Number(data.expires_in ?? 0) - 300) * 1000 };
  return data.access_token;
}

async function gget<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`${GMAIL}${path}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (res.status === 401) cached = null;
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

/** SUPPLIER_ALLOWLIST=* : open demo mode, anyone may send a supplier email. */
export const ANY_SENDER = "*";

/** Words one of which must be in the subject in open demo mode, so personal mail is never read. */
export const DEMO_SUBJECT_WORDS = ["price", "prices", "pricing", "pricelist", "quote", "quotation", "invoice", "cost", "costs", "rate", "rates", "tariff"];

/** In open demo mode: at most this many emails per check, and per sender. */
export const DEMO_MAX_PER_CHECK = 5;
export const DEMO_MAX_PER_SENDER = 2;

/** True when the sender is an allow-listed address, comes from an allowed supplier domain, or the list is "*". */
export function isAllowedSender(address: string, allowAddresses: string[], allowDomains: string[]): boolean {
  const a = address.toLowerCase();
  if (allowAddresses.includes(ANY_SENDER)) return a.includes("@");
  if (allowAddresses.includes(a)) return true;
  const domain = a.split("@")[1] ?? "";
  return !!domain && allowDomains.includes(domain);
}

/** True when a subject contains one of the demo words as a whole word. */
export function isPriceSubject(subject: string): boolean {
  const words = new Set(subject.toLowerCase().split(/[^a-z]+/));
  return DEMO_SUBJECT_WORDS.some((w) => words.has(w));
}

/** The Gmail search for supplier emails. Null when nothing is allowed. */
export function supplierQuery(allow: string[], domains: string[]): string | null {
  if (allow.includes(ANY_SENDER)) {
    // Anyone may send. Gmail narrows to mail that mentions prices anywhere (or carries a file),
    // never our own sent mail or bulk mail; the AI then decides which are real price updates.
    return `{${DEMO_SUBJECT_WORDS.join(" ")} has:attachment} newer_than:2d -from:me -category:promotions -category:social -category:forums`;
  }
  const senders = [...allow, ...domains];
  return senders.length ? `from:(${senders.join(" OR ")}) newer_than:2d` : null;
}

/** How far back the quick look goes. Several checks overlap, so a missed run or late mail is still seen. */
export const PEEK_WINDOW_MINUTES = 10;

/**
 * The Gmail search for the quick look: the same mail as supplierQuery, but only the last minutes.
 * Supplier domains live in the database, so with a fixed allowlist any new mail counts.
 */
export function peekQuery(allow: string[], now = Date.now()): string {
  const after = `after:${Math.floor(now / 1000) - PEEK_WINDOW_MINUTES * 60}`;
  return allow.includes(ANY_SENDER) ? `${supplierQuery(allow, [])} ${after}` : `-from:me ${after}`;
}

/** Asks Gmail (never the database) whether any mail worth a real check arrived in the last minutes. */
export async function hasRecentMail(): Promise<boolean> {
  const q = peekQuery(settings.supplierAllowlist());
  const list = await gget<{ messages?: { id: string }[] }>(await accessToken(), `/messages?maxResults=1&q=${encodeURIComponent(q)}`);
  return !!list.messages?.length;
}

/**
 * Lists recent supplier emails: from SUPPLIER_ALLOWLIST addresses or product supplier domains,
 * or, with SUPPLIER_ALLOWLIST=*, from anyone when the subject is about prices (demo mode, capped).
 */
export async function listSupplierEmails(
  isNew: (id: string) => Promise<boolean>,
  supplierDomains: string[],
  max = 10,
  release: (id: string) => Promise<void> = async () => {},
): Promise<SupplierEmail[]> {
  const allow = settings.supplierAllowlist();
  const domains = [...new Set(supplierDomains.map((d) => d.toLowerCase()))];
  const open = allow.includes(ANY_SENDER);
  const q = supplierQuery(allow, domains);
  if (!q) return [];
  const token = await accessToken();
  const list = await gget<{ messages?: { id: string }[] }>(token, `/messages?maxResults=${max}&q=${encodeURIComponent(q)}`);
  const emails: SupplierEmail[] = [];
  const perSender = new Map<string, number>();

  for (const { id } of list.messages ?? []) {
    if (open && emails.length >= DEMO_MAX_PER_CHECK) break; // the rest wait for the next check
    // Headers only first: the body is fetched only for mail that passes every rule.
    const meta = await gget<{ payload: Part }>(token, `/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject`);
    const headers = meta.payload.headers ?? [];
    const from = headers.find((h) => h.name.toLowerCase() === "from")?.value ?? "";
    const subject = headers.find((h) => h.name.toLowerCase() === "subject")?.value ?? "";
    // Double-check the sender and subject: Gmail search is fuzzy, these rules are not.
    const sender = senderAddress(from);
    if (!isAllowedSender(sender, allow, domains)) continue;
    if (open && (perSender.get(sender) ?? 0) >= DEMO_MAX_PER_SENDER) continue;
    if (!(await isNew(id))) continue; // claimed only once it will really be processed
    perSender.set(sender, (perSender.get(sender) ?? 0) + 1);
    try {
      emails.push({ id, from, subject, inputs: await readInputs(token, id, from, subject) });
    } catch (e) {
      // Not read after all: let the next check try it again, and still handle the ones already read.
      console.error("gmail message could not be fetched", id, e);
      await release(id);
    }
  }
  return emails;
}

/** The body text and the PDF or image attachments of one email. */
async function readInputs(token: string, id: string, from: string, subject: string): Promise<SupplierInput[]> {
  const msg = await gget<{ payload: Part }>(token, `/messages/${id}?format=full`);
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
  return inputs;
}
