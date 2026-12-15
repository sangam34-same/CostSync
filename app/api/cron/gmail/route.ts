import { isNotNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { isCron, isOwner, unauthorized } from "@/lib/auth";
import { listSupplierEmails } from "@/lib/gmail";
import { claimMessage } from "@/lib/processed";
import { processSupplierInput } from "@/lib/pipeline";
import { expireOld } from "@/lib/pending";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Checks Gmail for new supplier emails. Called every minute by an external
 * scheduler (Bearer CRON_SECRET) or by the owner's "Check email now" button (owner key).
 * Also expires old pending proposals.
 */
async function run(req: Request) {
  if (!isCron(req) && !isOwner(req)) return unauthorized();
  const expired = await expireOld();

  let emails;
  try {
    const domains = await db()
      .selectDistinct({ d: schema.products.supplierDomain })
      .from(schema.products)
      .where(isNotNull(schema.products.supplierDomain));
    emails = await listSupplierEmails(
      (id) => claimMessage("gmail", id),
      domains.map((r) => r.d!).filter(Boolean),
    );
  } catch (e) {
    await audit("gmail_error", "system", { error: String(e) });
    return Response.json({ ok: false, expired, error: String(e instanceof Error ? e.message : e) }, { status: 502 });
  }

  const results = [];
  for (const email of emails) {
    await audit("gmail_received", "system", { from: email.from, subject: email.subject, parts: email.inputs.length });
    for (const input of email.inputs) {
      results.push(await processSupplierInput(input, `email from ${email.from}`));
    }
  }
  return Response.json({
    ok: true,
    expired,
    emails: emails.length,
    proposals: results.reduce((n, r) => n + r.proposals.length, 0),
  });
}

export const GET = run;
export const POST = run;
