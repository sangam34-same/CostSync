/**
 * Turns text, a photo or a PDF into a validated list of supplier price changes.
 * The AI only reads; it never does arithmetic. Malformed output is rejected.
 */
import { z } from "zod";
import { jsonFromImage, jsonFromPdf, jsonFromText } from "./ai";

const num = z.preprocess((v) => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "string") {
    const n = Number(v.replace(/[^0-9.+-]/g, ""));
    return Number.isFinite(n) ? n : v;
  }
  return v;
}, z.number().finite().nullable());

export const ExtractedItem = z
  .object({
    code: z.string().trim().nullish(),
    name: z.string().trim().min(1),
    new_cost: num.optional(),
    pct_change: num.optional(),
    quote: z.string().trim().max(500).nullish(),
  })
  .refine((i) => i.new_cost != null || i.pct_change != null, {
    message: "each item needs new_cost or pct_change",
  });

export const Extraction = z.object({
  supplier: z.string().trim().nullish(),
  currency: z.string().trim().nullish(),
  vat_included: z.boolean().nullish(),
  items: z.array(ExtractedItem).max(200),
});

export type Extraction = z.infer<typeof Extraction>;
export type ExtractedItem = z.infer<typeof ExtractedItem>;

export const SYSTEM_PROMPT = `You read supplier messages, invoices and price lists for an electronics shop.
Return ONLY a JSON object with this shape:
{"supplier": string|null, "currency": string|null, "vat_included": boolean|null,
 "items": [{"code": string|null, "name": string, "new_cost": number|null, "pct_change": number|null, "quote": string}]}
Rules:
- One item per product with a price. In a price update or price list, every product line with a unit price counts, even when the old price is not given (the shop compares it with its own cost). Skip lines with no price at all.
- On a bill or invoice, "new_cost" is the price of ONE unit, never the line total, the quantity, the tax or the invoice total. If a row shows only a total for several units, skip it.
- In a photo or scan, skip a row whose price you cannot read clearly. Never guess a digit.
- "new_cost" is the new unit cost as written. "pct_change" is a percent like 7.5 or -3 when only a change is given.
- A line that gives only a percent change (for example "ABC-1 Widget: +6%" or "down 3%") IS a price change: include it with "pct_change" and "new_cost": null.
- "quote" is the exact line (or table row) from the document the price was read from, copied character for character.
- "currency" is the ISO code of the prices, e.g. AED, EUR, USD.
- Copy product names and codes exactly as written. Do not invent products, codes or numbers.
- Do not calculate anything. If nothing is a price change, return "items": [].`;

const USER_PROMPT = "Extract the supplier price changes from this document.";

/**
 * Safety net for a known AI slip: a line such as "ELX-1004 Pulse Smartwatch: +6%" is sometimes
 * left out. Any source line with a signed percent that no extracted item quotes is added here,
 * read by code (the quote check later still verifies it). Lines saying "no change" are ignored.
 */
export function addMissedPercentLines(extraction: Extraction, sourceText: string | null): Extraction {
  if (!sourceText) return extraction;
  const quoted = extraction.items.map((i) => (i.quote ?? "").trim()).filter(Boolean);
  const added: ExtractedItem[] = [];
  for (const raw of sourceText.split(/\r?\n/)) {
    const line = raw.trim();
    const body = line.replace(/^[-*•\s]+/, ""); // without the list bullet
    const m = body.match(/(?:^|[\s:(])(up|down|\+|-|−)\s*(\d+(?:\.\d+)?)\s*%/i);
    if (!m || /no change|unchanged/i.test(line)) continue;
    if (quoted.some((q) => q.includes(body) || line.includes(q))) continue;
    const sign = /down|-|−/i.test(m[1]) ? -1 : 1;
    const label = body.slice(0, m.index).replace(/[:\s-]+$/, "").trim();
    if (!label) continue;
    const code = label.match(/^([A-Za-z]{2,}[- ]?\d{2,})\b/)?.[1] ?? null;
    const name = (code ? label.slice(code.length) : label).trim() || label;
    added.push({ code, name, pct_change: sign * Number(m[2]), new_cost: undefined, quote: line });
  }
  return added.length ? { ...extraction, items: [...extraction.items, ...added] } : extraction;
}

export function validateExtraction(raw: unknown): Extraction {
  const parsed = Extraction.safeParse(raw);
  if (!parsed.success) {
    throw new Error("AI output failed validation: " + parsed.error.issues.map((i) => i.message).join("; "));
  }
  return parsed.data;
}

export type SupplierInput =
  | { kind: "text"; text: string }
  | { kind: "image"; base64: string; mime: string; name?: string }
  | { kind: "pdf"; base64: string; name?: string };

/** The text layer of a PDF. Empty for a scan. */
export async function pdfText(base64: string): Promise<string> {
  const { extractText, getDocumentProxy } = await import("unpdf");
  const pdf = await getDocumentProxy(new Uint8Array(Buffer.from(base64, "base64")));
  const { text } = await extractText(pdf, { mergePages: true });
  return Array.isArray(text) ? text.join("\n") : text;
}

/**
 * Returns the extraction plus the source text when there is one (text, or a PDF with a text layer),
 * so quoted lines can be checked against what the supplier really wrote.
 */
export async function extractFromInput(input: SupplierInput): Promise<{ extraction: Extraction; sourceText: string | null }> {
  switch (input.kind) {
    case "text": {
      const text = input.text.slice(0, 20_000);
      const extraction = addMissedPercentLines(validateExtraction(await jsonFromText(SYSTEM_PROMPT, text)), text);
      return { extraction, sourceText: text };
    }
    case "image":
      return { extraction: validateExtraction(await jsonFromImage(SYSTEM_PROMPT, USER_PROMPT, input.base64, input.mime)), sourceText: null };
    case "pdf": {
      let text = "";
      try {
        text = await pdfText(input.base64);
      } catch (e) {
        console.warn("pdf text extraction failed, treating as scan", e);
      }
      // A PDF with almost no text layer is a scan: let Gemini read the file itself.
      if (text.replace(/\s+/g, "").length >= 40) {
        const t = text.slice(0, 20_000);
        const extraction = addMissedPercentLines(validateExtraction(await jsonFromText(SYSTEM_PROMPT, t)), t);
        return { extraction, sourceText: t };
      }
      return { extraction: validateExtraction(await jsonFromPdf(SYSTEM_PROMPT, USER_PROMPT, input.base64)), sourceText: null };
    }
  }
}
