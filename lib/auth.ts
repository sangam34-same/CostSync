import { timingSafeEqual, createHmac } from "node:crypto";
import { env } from "./env";

/** Constant-time string compare; false when either side is missing. */
export function safeEqual(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

/** Owner key from the x-owner-key header, or from the request body when a form sends it. */
export function isOwner(req: Request, bodyKey?: string | null): boolean {
  const ok = safeEqual(req.headers.get("x-owner-key") || bodyKey, env("OWNER_KEY"));
  // Slow down guessing: after 10 wrong keys in 10 minutes from one IP, refuse even the right one.
  if (!ok) rateLimited(req, 10, 600_000, "owner-fail");
  return ok && !isBlocked(req, "owner-fail", 10);
}

export function isCron(req: Request): boolean {
  const secret = env("CRON_SECRET");
  return !!secret && safeEqual(req.headers.get("authorization"), `Bearer ${secret}`);
}

export function isTelegram(req: Request): boolean {
  return safeEqual(
    req.headers.get("x-telegram-bot-api-secret-token"),
    env("TELEGRAM_WEBHOOK_SECRET"),
  );
}

export function isOwnerChat(chatId: number | string | undefined): boolean {
  const owner = env("OWNER_CHAT_ID");
  return !!owner && chatId !== undefined && String(chatId) === owner;
}

/** Meta signs WhatsApp webhook bodies with X-Hub-Signature-256: sha256=<hex>. */
export function isWhatsAppSignature(rawBody: string, header: string | null): boolean {
  const secret = env("WHATSAPP_APP_SECRET");
  if (!secret || !header) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(rawBody).digest("hex");
  return safeEqual(header, expected);
}

export function unauthorized() {
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

// Best-effort in-memory rate limit. Serverless instances do not share memory,
// so this slows down abuse from one client but is not a hard global limit.
const hits = new Map<string, { count: number; reset: number }>();

function clientIp(req: Request): string {
  return req.headers.get("cf-connecting-ip")?.trim() || req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "unknown";
}

function isBlocked(req: Request, bucket: string, limit: number): boolean {
  const entry = hits.get(`${bucket}:${clientIp(req)}`);
  return !!entry && entry.reset > Date.now() && entry.count > limit;
}

export function rateLimited(req: Request, limit = 60, windowMs = 60_000, bucket = "public"): boolean {
  const ip = `${bucket}:${clientIp(req)}`;
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || entry.reset < now) {
    hits.set(ip, { count: 1, reset: now + windowMs });
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    return false;
  }
  entry.count++;
  return entry.count > limit;
}

export function tooMany() {
  return Response.json({ error: "too many requests" }, { status: 429 });
}

/**
 * Owner access: a signed-in owner account (verified email listed in OWNER_EMAILS), or, for
 * scripts and the scheduler, the server-side OWNER_KEY header. The key is never shown in the UI.
 */
export async function isOwnerRequest(req: Request, bodyKey?: string | null): Promise<boolean> {
  if ((req.headers.get("x-owner-key") || bodyKey) && isOwner(req, bodyKey)) return true;
  const { currentUser } = await import("./auth-server");
  return !!(await currentUser())?.isOwner;
}

/**
 * For the few routes a demo judge may use too: the dashboard, price decisions, checking email and
 * pasting a supplier message. Every other seller route uses isOwnerRequest, which refuses judges.
 */
export async function panelRole(req: Request): Promise<"owner" | "judge" | null> {
  if (await isOwnerRequest(req)) return "owner";
  const { currentUser } = await import("./auth-server");
  return (await currentUser())?.isJudge ? "judge" : null;
}
