/**
 * What the limited website judge login may see. Pure functions, no database.
 * Judges get the real dashboard, but no email addresses, sender names, mail subjects or account names.
 */
import { channelLabel } from "./impact-math";

const EMAIL = /[^\s<>"'(),;:]+@[^\s<>"'(),;:]+\.[a-z]{2,}/gi;

/** Copies a JSON value with every email address replaced. */
export function maskEmails<T>(value: T): T {
  if (typeof value === "string") return value.replace(EMAIL, "(hidden)") as T;
  if (value instanceof Date || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(maskEmails) as T;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskEmails(v)])) as T;
}

const ROLES = ["system", "agent", "customer", "owner", "owner panel", "owner request", "judge login"];

/** "judge @name" -> "judge"; a person's name or address -> "team member". */
export function roleOnly(actor: string): string {
  if (ROLES.includes(actor)) return actor;
  return actor.startsWith("judge") ? "judge" : "team member";
}

/** The source holds the sender's name and address: keep only the channel, such as "Email". */
export const judgeRow = <T extends { source: string }>(row: T): T => maskEmails({ ...row, source: channelLabel(row.source) });

export const judgeHistory = <T extends { source: string; by: string | null }>(row: T): T => ({
  ...judgeRow(row),
  by: row.by == null ? null : roleOnly(row.by),
});

/** Audit rows keep the time, event and product. Details can hold mail subjects and names, so they are dropped. */
export const judgeAudit = <T extends { actor: string; details: unknown }>(row: T): T => ({ ...row, actor: roleOnly(row.actor), details: null });

/**
 * A judge login is shared, so it must not be able to change its own password or email, delete the
 * account, or list the other sessions. Only what the shop's login form uses is allowed.
 */
const AUTH_ALLOWED = ["get-session", "sign-in/email", "sign-up/email", "sign-out", "email-otp/verify-email", "email-otp/send-verification-otp"];
export const judgeAuthAllowed = (path: string[]): boolean => AUTH_ALLOWED.includes(path.join("/").toLowerCase());
