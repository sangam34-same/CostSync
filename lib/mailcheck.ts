/**
 * One email check: read new supplier emails, let the AI gatekeeper pick the real price updates,
 * turn them into Telegram approval cards. Shared by the scheduler route, the owner button and the
 * self-driving trigger used by open pages.
 */
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { classifyEmail, shouldProcess } from "./classify";
import { escapeHtml, sendOwner } from "./telegram";
import { db, schema } from "./db";
import { hasRecentMail, listSupplierEmails } from "./gmail";
import { imapReady, listSupplierEmailsImap } from "./imap";
import { claimMessage, releaseMessage } from "./processed";
import { foundNothing, processSupplierInput, type PipelineResult } from "./pipeline";
import { pdfText, type SupplierInput } from "./extract";
import { expireOld } from "./pending";
import { audit } from "./audit";
import { env } from "./env";

/** True when some Gmail connection (App Password or Google sign-in) is configured. */
export const mailConfigured = () => imapReady() || (!!env("GOOGLE_REFRESH_TOKEN") && !!env("GOOGLE_CLIENT_ID"));

export type CheckResult = { ok: boolean; expired: number; emails: number; skipped: number; proposals: number; error?: string };

/** Asks Gmail, never the database. Also true when it cannot tell, so the full check runs and reports the problem. */
export async function recentMailOrUnknown(): Promise<boolean> {
  if (imapReady()) return true;
  try {
    return await hasRecentMail();
  } catch (e) {
    console.error("gmail quick look failed", e);
    return true;
  }
}

/**
 * The every-minute check. It asks Gmail first and touches the database only when recent mail
 * matches, so the free database can sleep in between. In the first minute of each hour it always
 * runs the full check, which also expires old proposals and picks up anything missed.
 */
export async function runQuickCheck(now = new Date()): Promise<CheckResult & { idle?: boolean }> {
  if (now.getUTCMinutes() !== 0 && !(await recentMailOrUnknown())) {
    return { ok: true, idle: true, expired: 0, emails: 0, skipped: 0, proposals: 0 };
  }
  return runEmailCheck();
}

/** What the gatekeeper may know about a file: its name and, for a PDF with text, how it starts. */
async function describeFile(i: Exclude<SupplierInput, { kind: "text" }>) {
  const text = i.kind === "pdf" ? (await pdfText(i.base64).catch(() => "")).trim() : "";
  return { kind: i.kind, name: i.name, text: text || undefined };
}

export async function runEmailCheck(): Promise<CheckResult> {
  const expired = await expireOld();

  let emails;
  try {
    const domains = await db()
      .selectDistinct({ d: schema.products.supplierDomain })
      .from(schema.products)
      .where(isNotNull(schema.products.supplierDomain));
    // App Password (IMAP) when set, otherwise the Google sign-in (Gmail API) reader.
    const read = imapReady() ? listSupplierEmailsImap : listSupplierEmails;
    emails = await read(
      (id) => claimMessage("gmail", id),
      domains.map((r) => r.d!).filter(Boolean),
      undefined,
      (id) => releaseMessage("gmail", id),
    );
  } catch (e) {
    const error = String(e instanceof Error ? e.message : e);
    await alertOwnerOnce(error);
    await audit("gmail_error", "system", { error });
    return { ok: false, expired, emails: 0, skipped: 0, proposals: 0, error };
  }

  // The AI gatekeeper decides which emails are real supplier price updates for this shop's
  // products. Everything else is ignored (each email is judged once, then marked as seen).
  const products = emails.length ? await db().select({ sku: schema.products.sku, name: schema.products.name }).from(schema.products) : [];
  const results: PipelineResult[] = [];
  let skipped = 0;
  for (const email of emails) {
    // One bad email must not stop the others: they are already marked as seen.
    try {
      const text = email.inputs.map((i) => (i.kind === "text" ? i.text : "")).join("\n");
      const attachments = await Promise.all(email.inputs.flatMap((i) => (i.kind === "text" ? [] : [describeFile(i)])));
      const verdict = await classifyEmail({ from: email.from, subject: email.subject, text, attachments }, products);
      if (!shouldProcess(verdict)) {
        skipped++;
        await audit("gmail_skipped", "agent", { from: email.from, subject: email.subject, ...verdict });
        continue;
      }
      await audit("gmail_received", "system", { from: email.from, subject: email.subject, parts: email.inputs.length, verdict });
      // The body and each file are read in turn; a change found twice makes one card.
      const seen = new Set<string>();
      const parts: PipelineResult[] = [];
      for (const input of email.inputs) {
        const where = input.kind === "text" ? "" : input.kind === "pdf" ? " · PDF" : " · photo";
        parts.push(await processSupplierInput(input, `email from ${email.from}${where}`, undefined, { quiet: true, seen }));
      }
      results.push(...parts);
      if (parts.every(foundNothing)) {
        const hint = attachments.some((a) => !a.text) ? "\nIf the bill is a photo or scan, send a sharp one to this chat." : "";
        await sendOwner(`ℹ️ Read the email “${escapeHtml(email.subject.slice(0, 120))}” but found no price changes.${hint}`);
      }
    } catch (e) {
      console.error("supplier email failed", e);
      await audit("email_failed", "system", { from: email.from, subject: email.subject, error: String(e) });
      await sendOwner(`⚠️ Could not finish the supplier email “${escapeHtml(email.subject.slice(0, 120))}”. Please check it yourself or send it again.`).catch(() => {});
    }
  }
  const result = { ok: true, expired, emails: emails.length - skipped, skipped, proposals: results.reduce((n, r) => n + r.proposals.length, 0) };
  console.log(`email check: ${result.emails} processed, ${skipped} skipped (not a price update), ${result.proposals} proposal(s)`);
  return result;
}

/**
 * Tells the owner on Telegram that supplier emails are not being read. The check runs every
 * minute, so the same error is sent at most once every 6 hours (looked up in the audit log).
 */
async function alertOwnerOnce(error: string) {
  try {
    const since = new Date(Date.now() - 6 * 60 * 60 * 1000);
    const recent = await db()
      .select({ id: schema.auditLog.id })
      .from(schema.auditLog)
      .where(and(eq(schema.auditLog.event, "gmail_error"), gte(schema.auditLog.ts, since), sql`${schema.auditLog.details}->>'error' = ${error}`))
      .limit(1);
    if (recent.length) return;
    const hint = /login failed/i.test(error)
      ? "The Gmail App Password was refused. Create a new one at myaccount.google.com/apppasswords and update GMAIL_APP_PASSWORD."
      : /GOOGLE_REFRESH_TOKEN|invalid_grant/.test(error)
        ? "The Google sign-in has expired. Run npm run gmail:connect, then update the GOOGLE_REFRESH_TOKEN secret on Cloudflare."
        : "Check the Gmail settings in the environment variables.";
    await sendOwner(`⚠️ Supplier emails are not being read.\n${hint}\n<i>${escapeHtml(error.slice(0, 200))}</i>`);
  } catch (err) {
    console.error("gmail alert failed", err);
  }
}
