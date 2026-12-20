/**
 * Demo judges. The owner shares a join code (JUDGE_JOIN_CODE); a judge sends "/join CODE" to the
 * Telegram bot and from then on gets every approval card and may tap Approve / Split / Keep /
 * Decline, or send a supplier text of their own. The owner can remove all judges at any time.
 */
import { eq, sql } from "drizzle-orm";
import { timingSafeEqual } from "node:crypto";
import { db, schema } from "./db";
import { env } from "./env";
import { editCard } from "./telegram";

export const MAX_JUDGES = 25;

export const joinCode = () => env("JUDGE_JOIN_CODE")?.trim() || null;

export function codeMatches(given: string): boolean {
  const code = joinCode();
  if (!code) return false;
  const a = Buffer.from(given.trim().toUpperCase());
  const b = Buffer.from(code.toUpperCase());
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function listJudges() {
  return db().select().from(schema.demoJudges).orderBy(schema.demoJudges.joinedAt);
}

export async function isJudgeChat(chatId: number | undefined): Promise<boolean> {
  if (chatId === undefined) return false;
  const rows = await db().select({ c: schema.demoJudges.chatId }).from(schema.demoJudges).where(eq(schema.demoJudges.chatId, chatId));
  return rows.length > 0;
}

/** Adds a judge. Returns "full" when the cap is reached. */
export async function addJudge(chatId: number, name: string): Promise<"added" | "already" | "full"> {
  if (await isJudgeChat(chatId)) return "already";
  const n = (await listJudges()).length;
  if (n >= MAX_JUDGES) return "full";
  await db().insert(schema.demoJudges).values({ chatId, name: name.slice(0, 80) }).onConflictDoNothing();
  return "added";
}

export async function removeJudge(chatId: number) {
  await db().delete(schema.demoJudges).where(eq(schema.demoJudges.chatId, chatId));
}

export async function clearJudges(): Promise<number> {
  const n = (await listJudges()).length;
  await db().execute(sql`TRUNCATE demo_judges, card_copies`);
  return n;
}

export async function saveCopy(pendingId: string, chatId: number, messageId: number) {
  await db().insert(schema.cardCopies).values({ pendingId, chatId, messageId }).onConflictDoNothing();
}

export async function copiesFor(pendingId: string) {
  return db().select().from(schema.cardCopies).where(eq(schema.cardCopies.pendingId, pendingId));
}

/** Edits the judges' copies of a card to plain text (replaced / expired). Never throws. */
export async function editCopies(pendingId: string, text: string) {
  try {
    for (const c of await copiesFor(pendingId)) await editCard(c.messageId, text, c.chatId);
  } catch (e) {
    console.warn("editCopies", e);
  }
}
