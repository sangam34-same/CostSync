/**
 * Reads supplier emails from Gmail over IMAP with a Google App Password
 * (GMAIL_USER + GMAIL_APP_PASSWORD). No Google Cloud project or sign-in screen needed.
 *
 * Read-only by construction: the inbox is opened with EXAMINE (readOnly), so nothing is
 * marked as read, moved or deleted. The same rules as the API reader apply: allow-list or
 * demo mode (*), price words in the subject, and per-check limits.
 */
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { env, settings } from "./env";
import type { SupplierInput } from "./extract";
import {
  ANY_SENDER,
  DEMO_MAX_PER_CHECK,
  DEMO_MAX_PER_SENDER,
  isAllowedSender,
  supplierQuery,
  type SupplierEmail,
} from "./gmail";

const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024;

export const imapReady = () => !!env("GMAIL_USER") && !!env("GMAIL_APP_PASSWORD");

function client() {
  return new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    // App passwords are shown with spaces ("abcd efgh ijkl mnop"); IMAP wants them without.
    auth: { user: env("GMAIL_USER")!, pass: env("GMAIL_APP_PASSWORD")!.replace(/\s+/g, "") },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 10_000,
    socketTimeout: 30_000,
  });
}

/** Turns IMAP login failures into a message the owner can act on. */
function explain(e: unknown): Error {
  const err = e as { authenticationFailed?: boolean; responseText?: string; message?: string };
  if (err?.authenticationFailed || /AUTHENTICATIONFAILED|Invalid credentials/i.test(`${err?.responseText} ${err?.message}`)) {
    return new Error("Gmail login failed: check GMAIL_USER and GMAIL_APP_PASSWORD (create one at myaccount.google.com/apppasswords).");
  }
  return new Error(`Gmail IMAP error: ${err?.responseText ?? err?.message ?? String(e)}`);
}

/** Lists recent supplier emails over IMAP, newest first. Same contract as listSupplierEmails. */
export async function listSupplierEmailsImap(
  isNew: (id: string) => Promise<boolean>,
  supplierDomains: string[],
  max = 10,
): Promise<SupplierEmail[]> {
  const allow = settings.supplierAllowlist();
  const domains = [...new Set(supplierDomains.map((d) => d.toLowerCase()))];
  const open = allow.includes(ANY_SENDER);
  const q = supplierQuery(allow, domains);
  if (!q) return [];

  const imap = client();
  try {
    await imap.connect();
  } catch (e) {
    throw explain(e);
  }
  const emails: SupplierEmail[] = [];
  try {
    const lock = await imap.getMailboxLock("INBOX", { readOnly: true });
    try {
      // Gmail's own search syntax (X-GM-RAW), the same query the API reader uses.
      const found = await imap.search({ gmraw: q }, { uid: true });
      const uids = (found || []).sort((a, b) => b - a).slice(0, max);
      const perSender = new Map<string, number>();

      for (const uid of uids) {
        if (open && emails.length >= DEMO_MAX_PER_CHECK) break; // the rest wait for the next check
        // Headers only first: the body is downloaded only for mail that passes every rule.
        const head = await imap.fetchOne(String(uid), { envelope: true, emailId: true }, { uid: true });
        if (!head || !head.envelope) continue;
        const fromAddr = head.envelope.from?.[0];
        const sender = (fromAddr?.address ?? "").toLowerCase();
        const from = fromAddr?.name ? `${fromAddr.name} <${sender}>` : sender;
        const subject = head.envelope.subject ?? "";

        if (!isAllowedSender(sender, allow, domains)) continue;
        if (open && (perSender.get(sender) ?? 0) >= DEMO_MAX_PER_SENDER) continue;
        const id = head.emailId ?? head.envelope.messageId ?? `uid-${uid}`;
        if (!(await isNew(id))) continue; // claimed only once it will really be processed
        perSender.set(sender, (perSender.get(sender) ?? 0) + 1);

        const full = await imap.fetchOne(String(uid), { source: true }, { uid: true });
        if (!full || !full.source) continue;
        const mail = await simpleParser(full.source);

        const inputs: SupplierInput[] = [];
        const body = (mail.text ?? "").trim();
        if (body) inputs.push({ kind: "text", text: `Subject: ${subject}\nFrom: ${from}\n\n${body}` });
        for (const a of mail.attachments ?? []) {
          if (!a.content || a.size > MAX_ATTACHMENT_BYTES) continue;
          const mime = (a.contentType ?? "").toLowerCase();
          const isPdf = mime === "application/pdf" || (a.filename ?? "").toLowerCase().endsWith(".pdf");
          const isImage = mime.startsWith("image/") && a.contentDisposition !== "inline";
          if (!isPdf && !isImage) continue;
          const base64 = a.content.toString("base64");
          inputs.push(isPdf ? { kind: "pdf", base64 } : { kind: "image", base64, mime });
        }
        emails.push({ id, from, subject, inputs });
      }
    } finally {
      lock.release();
    }
  } finally {
    await imap.logout().catch(() => imap.close());
  }
  return emails;
}

/** Connection test for `npm run gmail:test`: logs in and counts matching emails, reads nothing else. */
export async function imapSelfTest(): Promise<{ inbox: number; matching: number; query: string | null }> {
  const allow = settings.supplierAllowlist();
  const q = supplierQuery(allow, []);
  const imap = client();
  try {
    await imap.connect();
  } catch (e) {
    throw explain(e);
  }
  try {
    const lock = await imap.getMailboxLock("INBOX", { readOnly: true });
    try {
      const inbox = imap.mailbox && typeof imap.mailbox === "object" ? imap.mailbox.exists : 0;
      const found = q ? await imap.search({ gmraw: q }, { uid: true }) : [];
      return { inbox, matching: (found || []).length, query: q };
    } finally {
      lock.release();
    }
  } finally {
    await imap.logout().catch(() => imap.close());
  }
}
