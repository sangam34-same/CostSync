/**
 * Seller sign-up. In this Cloudflare copy anyone who signs up as a seller gets in at once, with the
 * limited access that demo judges have: the dashboard and price decisions, without private details,
 * product edits, team, reset or reports (lib/judge-view.ts). Full access still needs the owner, who
 * can also decline someone to close the panel for them. The row stays "pending" until the owner acts.
 */
import { desc, eq } from "drizzle-orm";
import { db, schema } from "./db";
import { env } from "./env";

export type SellerStatus = "pending" | "approved" | "judge" | "declined";

/** Limited access: demo judges, and every new seller the owner has not decided on yet. */
export const hasLimitedAccess = (status: SellerStatus | null) => status === "judge" || status === "pending";

export const ownerEmails = () =>
  (env("OWNER_EMAILS") ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

export const isOwnerEmail = (email: string) => ownerEmails().includes(email.toLowerCase());

export async function sellerStatus(email: string): Promise<SellerStatus | null> {
  const [row] = await db().select({ status: schema.sellerAccess.status }).from(schema.sellerAccess).where(eq(schema.sellerAccess.email, email.toLowerCase()));
  return (row?.status as SellerStatus | undefined) ?? null;
}

/** Records a request. Returns the current status and whether it is new (so the owner is told once). */
export async function applyForSeller(email: string, name: string, business: string): Promise<{ status: SellerStatus; created: boolean }> {
  const e = email.toLowerCase();
  if (isOwnerEmail(e)) return { status: "approved", created: false };
  const inserted = await db()
    .insert(schema.sellerAccess)
    .values({ email: e, name: name.slice(0, 80), business: business.slice(0, 80) })
    .onConflictDoNothing()
    .returning({ status: schema.sellerAccess.status });
  if (inserted.length) return { status: "pending", created: true };
  return { status: (await sellerStatus(e)) ?? "pending", created: false };
}

export async function listSellers() {
  return db().select().from(schema.sellerAccess).orderBy(desc(schema.sellerAccess.requestedAt)).limit(100);
}

export async function decideSeller(email: string, action: "approve" | "judge" | "decline" | "revoke", actor: string) {
  const e = email.toLowerCase();
  if (isOwnerEmail(e)) return { ok: false as const, error: "That is an owner account and cannot be changed here." };
  const status = action === "approve" ? "approved" : action === "judge" ? "judge" : "declined";
  const rows = await db()
    .update(schema.sellerAccess)
    .set({ status, decidedAt: new Date(), decidedBy: actor })
    .where(eq(schema.sellerAccess.email, e))
    .returning({ email: schema.sellerAccess.email });
  return rows.length ? { ok: true as const, status } : { ok: false as const, error: "No such request." };
}
