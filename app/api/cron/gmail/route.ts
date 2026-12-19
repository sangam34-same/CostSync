import { after } from "next/server";
import { and, eq, gte, isNotNull, sql } from "drizzle-orm";
import { classifyEmail, shouldProcess } from "@/lib/classify";
import { escapeHtml, sendOwner } from "@/lib/telegram";
import { db, schema } from "@/lib/db";
import { isCron, isOwnerRequest, unauthorized } from "@/lib/auth";
import { listSupplierEmails } from "@/lib/gmail";
import { imapReady, listSupplierEmailsImap } from "@/lib/imap";
import { claimMessage } from "@/lib/processed";
import { processSupplierInput } from "@/lib/pipeline";
import { expireOld } from "@/lib/pending";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type CheckResult = { ok: boolean; expired: number; emails: number; skipped: number; proposals: number; error?: string };

/**
 * Checks Gmail for new supplier emails. Called every minute by an external scheduler
 * (Bearer CRON_SECRET) or by the owner's "Check email now" button (owner key).
 * With ?repeat=30 it checks again 30 seconds after answering, so a once-a-minute
 * scheduler gives a check every 30 seconds. Also expires old pending proposals.
 */
async function run(req: Request) {
  if (!isCron(req) && !(await isOwnerRequest(req))) return unauthorized();
  const first = await checkOnce();

  const repeat = Number(new URL(req.url).searchParams.get("repeat"));
  if (first.ok && Number.isFinite(repeat) && repeat >= 10 && repeat <= 40) {
    // Runs after the response is sent; the function stays alive up to maxDuration.
    after(async () => {
      await new Promise((r) => setTimeout(r, repeat * 1000));
      await checkOnce();
    });
  }
  return Response.json({ ...first, nextCheckInSeconds: first.ok && repeat >= 10 && repeat <= 40 ? repeat : null }, { status: first.ok ? 200 : 502 });
}

async function checkOnce(): Promise<CheckResult> {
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
  const results = [];
  let skipped = 0;
  for (const email of emails) {
    const text = email.inputs.map((i) => (i.kind === "text" ? i.text : "")).join("\n");
    const attachments = email.inputs.flatMap((i) => (i.kind === "text" ? [] : [{ kind: i.kind }]));
    const verdict = await classifyEmail({ from: email.from, subject: email.subject, text, attachments }, products);
    if (!shouldProcess(verdict)) {
      skipped++;
      await audit("gmail_skipped", "agent", { from: email.from, subject: email.subject, ...verdict });
      continue;
    }
    await audit("gmail_received", "system", { from: email.from, subject: email.subject, parts: email.inputs.length, verdict });
    for (const input of email.inputs) {
      results.push(await processSupplierInput(input, `email from ${email.from}`));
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
        ? "Gmail is not connected. Set GMAIL_USER and GMAIL_APP_PASSWORD (App Password)."
        : "Check the Gmail settings in the environment variables.";
    await sendOwner(`⚠️ Supplier emails are not being read.\n${hint}\n<i>${escapeHtml(error.slice(0, 200))}</i>`);
  } catch (err) {
    console.error("gmail alert failed", err);
  }
}

export const GET = run;
export const POST = run;
