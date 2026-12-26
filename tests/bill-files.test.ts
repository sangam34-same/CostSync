/** Paper bills and PDFs, from Telegram and from email, follow the same path as a typed message. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({
  products: [] as Record<string, unknown>[],
  sent: [] as { text: string; chat?: number }[],
  /** One result per file or text read, in order. */
  reads: [] as { extraction: { items: unknown[] }; sourceText: string | null }[],
  emails: [] as unknown[],
  reviewed: [] as { attachments: { kind: string; name?: string; text?: string }[] }[],
  pdfText: "",
  created: [] as Record<string, unknown>[],
}));

vi.mock("@/lib/db", () => {
  const rows = () => Object.assign(Promise.resolve(s.products), { where: async () => [] });
  return { db: () => ({ select: () => ({ from: rows }), selectDistinct: () => ({ from: rows }) }), schema: { products: {} } };
});
vi.mock("@/lib/audit", () => ({ audit: async () => {} }));
vi.mock("@/lib/extract", () => ({ extractFromInput: async () => s.reads.shift()!, pdfText: async () => s.pdfText }));
vi.mock("@/lib/market", () => ({ checkMarket: async () => ({ source: "none", offers: [], lowest: null }) }));
vi.mock("@/lib/pending", () => ({
  createPending: async (v: Record<string, unknown>) => (s.created.push(v), { id: "x1234567", ...v }),
  setTelegramMessage: async () => {},
  expireOld: async () => 0,
  approve: vi.fn(),
  reject: vi.fn(),
}));
vi.mock("@/lib/judges", () => ({ listJudges: async () => [], copiesFor: async () => [], saveCopy: async () => {} }));
vi.mock("@/lib/imap", () => ({ imapReady: () => false, listSupplierEmailsImap: vi.fn() }));
vi.mock("@/lib/processed", () => ({ claimMessage: async () => true, releaseMessage: async () => {} }));
vi.mock("@/lib/gmail", async (orig) => ({ ...(await orig<typeof import("@/lib/gmail")>()), listSupplierEmails: async () => s.emails }));
vi.mock("@/lib/classify", async (orig) => ({
  ...(await orig<typeof import("@/lib/classify")>()),
  classifyEmail: async (e: (typeof s.reviewed)[number]) => (s.reviewed.push(e), { isPriceUpdate: true, confidence: 0.9, reason: "", by: "ai" }),
}));
vi.mock("@/lib/telegram", async (orig) => ({
  ...(await orig<typeof import("@/lib/telegram")>()),
  sendOwner: async (text: string, _extra: object, chat?: number) => (s.sent.push({ text, chat }), { message_id: 1 }),
}));

import { MAX_FILE_BYTES, billFile, emailBillFile } from "@/lib/bill-file";
import { reviewText, ruleVerdict } from "@/lib/classify";
import { runEmailCheck } from "@/lib/mailcheck";
import { processSupplierInput } from "@/lib/pipeline";
import { verifyQuote } from "@/lib/verify";

const line = (cost: number) => ({ code: "ELX-1", name: "Widget", new_cost: cost, quote: `ELX-1 Widget 10 ${cost.toFixed(2)}` });
const read = (items: unknown[], sourceText: string | null = null) => ({ extraction: { items }, sourceText });
const photo = { kind: "image" as const, base64: "AA==", mime: "image/jpeg", name: "bill.jpg" };
const pdf = { kind: "pdf" as const, base64: "AA==", name: "bill.pdf" };
const text = { kind: "text" as const, text: "Please see the attached bill." };
const email = (inputs: unknown[]) => ({ id: "1", from: "Al <al@supplier.test>", subject: "Bill", inputs });

beforeEach(() => {
  Object.assign(s, { products: [{ sku: "ELX-1", name: "Widget", cost: 50, price: 99.99, minMarginPct: 20 }], sent: [], reads: [], emails: [], reviewed: [], created: [], pdfText: "" });
});
afterEach(() => vi.unstubAllEnvs());

describe("which files are bills", () => {
  it("accepts PDFs and photos, also when only the name tells", () => {
    expect(billFile("application/pdf", "a")).toEqual({ kind: "pdf" });
    expect(billFile("application/octet-stream", "Bill.PDF")).toEqual({ kind: "pdf" });
    expect(billFile("image/jpeg", undefined)).toEqual({ kind: "image", mime: "image/jpeg" });
    expect(billFile("application/octet-stream", "IMG_1.HEIC")).toEqual({ kind: "image", mime: "image/heic" });
  });
  it("refuses other files", () => {
    expect(billFile("application/zip", "bills.zip")).toBeNull();
    expect(billFile("image/svg+xml", "logo.svg")).toBeNull();
    expect(billFile("text/plain", "photo.jpg")).toBeNull();
  });
  it("skips signature logos and huge files in email, but keeps a small PDF", () => {
    expect(emailBillFile("image/png", "logo.png", 8_000)).toBeNull();
    expect(emailBillFile("image/jpeg", "bill.jpg", 400_000)).not.toBeNull();
    expect(emailBillFile("application/pdf", "bill.pdf", 3_000)).toEqual({ kind: "pdf" });
    expect(emailBillFile("application/pdf", "bill.pdf", MAX_FILE_BYTES + 1)).toBeNull();
  });
});

describe("a bill row with a quantity before the price", () => {
  const row = "ELX-1005 Wireless Headphones 4 187.49 749.96";
  it("accepts the unit price", () => {
    expect(verifyQuote({ quote: row, new_cost: 187.49 }, row)).toEqual({ ok: true });
    expect(verifyQuote({ quote: "Laptop 2 1,250.00 2,500.00", new_cost: 1250 }, null)).toEqual({ ok: true });
  });
  it("still accepts a space as thousands separator and refuses a number that is not there", () => {
    expect(verifyQuote({ quote: "Laptop 1 299.00", new_cost: 1299 }, null)).toEqual({ ok: true });
    expect(verifyQuote({ quote: row, new_cost: 178.49 }, row).ok).toBe(false);
  });
});

describe("a bill sent to the Telegram bot", () => {
  it("makes the usual card and asks the owner to check a cost read from a photo", async () => {
    s.reads = [read([line(55)])];
    const r = await processSupplierInput(photo, "Telegram photo");
    expect(r.proposals).toHaveLength(1);
    expect(s.sent[0].text).toContain("Read from a picture");
    expect(s.sent[0].text).not.toContain("unusually big change");
  });
  it("points out an unusually big change in a photo", async () => {
    s.reads = [read([line(85)])];
    await processSupplierInput(photo, "Telegram photo");
    expect(s.sent[0].text).toContain("unusually big change");
  });
  it("needs no such warning for a PDF whose text was checked", async () => {
    s.reads = [read([line(55)], "ELX-1 Widget 10 55.00")];
    await processSupplierInput(pdf, "Telegram PDF");
    expect(s.sent[0].text).not.toContain("Read from a picture");
  });
  it("asks for a better photo when no price can be read, in the chat that sent it", async () => {
    s.reads = [read([])];
    await processSupplierInput(photo, "Telegram photo", 42);
    expect(s.sent).toEqual([{ chat: 42, text: expect.stringContaining("sharp, straight photo") }]);
  });
});

describe("a bill attached to an email", () => {
  it("reads the file and stays quiet about a body that only says 'see attached'", async () => {
    s.emails = [email([text, pdf])];
    s.reads = [read([], text.text), read([line(55)], "ELX-1 Widget 10 55.00")];
    const r = await runEmailCheck();
    expect(r.proposals).toBe(1);
    expect(s.sent).toHaveLength(1);
    expect(s.created[0].source).toBe("email from Al <al@supplier.test> · PDF");
  });
  it("makes one card when the same change is in the body and in the file", async () => {
    s.emails = [email([text, photo])];
    s.reads = [read([line(55)], "ELX-1 Widget 10 55.00"), read([line(55)])];
    expect((await runEmailCheck()).proposals).toBe(1);
    expect(s.sent).toHaveLength(1);
  });
  it("says once when nothing was found in any part", async () => {
    s.emails = [email([text, photo])];
    s.reads = [read([], text.text), read([])];
    await runEmailCheck();
    expect(s.sent).toHaveLength(1);
    expect(s.sent[0].text).toContain("found no price changes");
  });
  it("shows the gatekeeper the PDF text and the file names", async () => {
    s.pdfText = "ELX-1 Widget 55.00";
    s.emails = [email([text, pdf, photo])];
    s.reads = [read([], text.text), read([line(55)], s.pdfText), read([])];
    await runEmailCheck();
    expect(s.reviewed[0].attachments).toEqual([
      { kind: "pdf", name: "bill.pdf", text: "ELX-1 Widget 55.00" },
      { kind: "image", name: "bill.jpg", text: undefined },
    ]);
  });
});

describe("gatekeeper review of files", () => {
  const base = { from: "a@b.com", subject: "Bill", text: "see attached" };
  it("includes PDF text and says when a file cannot be shown", () => {
    const t = reviewText({ ...base, attachments: [{ kind: "pdf", name: "b.pdf", text: "Widget 55" }, { kind: "image", name: "b.jpg" }] });
    expect(t).toContain("Text in the attached PDF:\nWidget 55");
    expect(t).toContain('PHOTO "b.jpg" (content not shown)');
  });
  it("without the AI, a subject 'Bill' passes only with a file", () => {
    expect(ruleVerdict({ ...base, attachments: [{ kind: "image" }] }, []).isPriceUpdate).toBe(true);
    expect(ruleVerdict({ ...base, attachments: [] }, []).isPriceUpdate).toBe(false);
  });
});
