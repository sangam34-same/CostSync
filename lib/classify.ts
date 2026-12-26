/**
 * AI gatekeeper for the inbox: decides whether an email is a genuine supplier price update
 * for products this shop sells, before any pricing work is done.
 *
 * It reads only the sender, subject, the first part of the body and, for files, their names and the
 * first part of a PDF's text. It returns a yes/no with a confidence and a short reason. If the AI is unavailable, simple
 * rules decide instead (price wording in the subject and a shop product named), so the
 * inbox is never processed blindly.
 */
import { jsonFromText } from "./ai";
import { env } from "./env";
import { isPriceSubject } from "./gmail";
import { mentionsProduct } from "./match";

export type EmailForReview = {
  from: string;
  subject: string;
  text: string;
  /** `text`: the start of a PDF's text; missing for photos and scans, which cannot be read here. */
  attachments: { kind: "pdf" | "image"; name?: string; text?: string }[];
};

export type Verdict = { isPriceUpdate: boolean; confidence: number; reason: string; by: "ai" | "rules" };

/** The AI must be at least this sure before an email is processed. */
export const MIN_CONFIDENCE = 0.6;

const MAX_BODY_CHARS = 2500;
const MAX_FILE_CHARS = 1500;

export function classifierPrompt(products: { sku: string; name: string }[]): string {
  const catalogue = products.map((p) => `${p.sku} ${p.name}`).join("; ");
  return `You screen the inbox of an electronics shop. Decide if an email is a SUPPLIER PRICE UPDATE:
a message from a supplier or wholesaler that gives new costs, a price list, a quote or an invoice
with unit prices or percentage changes for products the shop buys.

The shop sells: ${catalogue}

Answer YES only when the email gives prices or price changes AND at least one product is in the
shop's list above (by code or name), or a price list/invoice is attached.
The text of an attached PDF counts as part of the email. A photo or scan cannot be shown to you:
when the message is empty or only points to the file ("see attached", "bill attached"), and nothing
says the file is about something else, answer YES with confidence 0.7.
Answer NO for: newsletters, adverts, promotions or sales to consumers, order or shipping
confirmations, receipts for the shop's own purchases of other things, bank or payment mails,
personal or team messages, spam, and price lists only for products the shop does not sell.

Return ONLY JSON: {"is_price_update": boolean, "confidence": number between 0 and 1, "reason": "max 12 words"}`;
}

export function reviewText(email: EmailForReview): string {
  const files = email.attachments.length
    ? `Attachments: ${email.attachments.map((a) => (a.kind === "pdf" ? "PDF" : "PHOTO") + (a.name ? ` "${a.name.slice(0, 80)}"` : "") + (a.text ? "" : " (content not shown)")).join(", ")}`
    : "Attachments: none";
  const inside = email.attachments.map((a) => a.text ?? "").filter(Boolean).join("\n").slice(0, MAX_FILE_CHARS);
  return `From: ${email.from}\nSubject: ${email.subject}\n${files}\n\n${email.text.slice(0, MAX_BODY_CHARS)}${inside ? `\n\nText in the attached PDF:\n${inside}` : ""}`;
}

/** Turns a model reply into a verdict, or null when it is not usable. */
export function parseVerdict(raw: unknown): Omit<Verdict, "by"> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const yes = r.is_price_update;
  const conf = Number(r.confidence);
  if (typeof yes !== "boolean" || !Number.isFinite(conf)) return null;
  return { isPriceUpdate: yes, confidence: Math.min(Math.max(conf, 0), 1), reason: String(r.reason ?? "").slice(0, 120) };
}

/** Fallback when the AI cannot answer: price wording in the subject plus a shop product or a file. */
export function ruleVerdict(email: EmailForReview, products: { sku: string; name: string }[]): Verdict {
  const hasFile = email.attachments.length > 0;
  const priceSubject = isPriceSubject(email.subject) || (hasFile && /\bbills?\b/i.test(email.subject));
  const product = mentionsProduct([email.subject, email.text, ...email.attachments.map((a) => a.text ?? "")].join("\n"), products);
  const yes = priceSubject && (product || hasFile);
  return {
    isPriceUpdate: yes,
    confidence: yes ? 0.7 : 0.9,
    reason: yes ? "price subject and a shop product" : "no price subject or no shop product",
    by: "rules",
  };
}

export async function classifyEmail(email: EmailForReview, products: { sku: string; name: string }[]): Promise<Verdict> {
  try {
    // Its own Groq model, so screening never uses up the rate limit of the price reader.
    const model = env("CLASSIFY_MODEL") ?? env("VISION_MODEL") ?? undefined;
    const verdict = parseVerdict(await jsonFromText(classifierPrompt(products), reviewText(email), { model }));
    if (verdict) return { ...verdict, by: "ai" };
  } catch (e) {
    console.warn("email classifier failed, using rules", e);
  }
  return ruleVerdict(email, products);
}

export const shouldProcess = (v: Verdict) => v.isPriceUpdate && v.confidence >= MIN_CONFIDENCE;
