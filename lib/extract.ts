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
- One item per product whose cost changes. Skip lines with no price change information.
- "new_cost" is the new unit cost as written. "pct_change" is a percent like 7.5 or -3 when only a change is given.
- "quote" is the exact line (or table row) from the document the price was read from, copied character for character.
- "currency" is the ISO code of the prices, e.g. AED, EUR, USD.
- Copy product names and codes exactly as written. Do not invent products, codes or numbers.
- Do not calculate anything. If nothing is a price change, return "items": [].`;

const USER_PROMPT = "Extract the supplier price changes from this document.";

export function validateExtraction(raw: unknown): Extraction {
  const parsed = Extraction.safeParse(raw);
  if (!parsed.success) {
    throw new Error("AI output failed validation: " + parsed.error.issues.map((i) => i.message).join("; "));
  }
  return parsed.data;
}

export type SupplierInput =
  | { kind: "text"; text: string }
  | { kind: "image"; base64: string; mime: string }
  | { kind: "pdf"; base64: string };

async function pdfText(base64: string): Promise<string> {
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
      return { extraction: validateExtraction(await jsonFromText(SYSTEM_PROMPT, text)), sourceText: text };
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
        return { extraction: validateExtraction(await jsonFromText(SYSTEM_PROMPT, t)), sourceText: t };
      }
      return { extraction: validateExtraction(await jsonFromPdf(SYSTEM_PROMPT, USER_PROMPT, input.base64)), sourceText: null };
    }
  }
}
