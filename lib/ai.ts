/**
 * AI calls: Groq first (text and vision), Gemini as backup and for scanned PDFs.
 * Model names come from env vars so a retired model is fixed without a code change.
 * Every function returns parsed JSON (unknown) or throws.
 */
import { env, requireEnv } from "./env";

const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const GEMINI_URL = (model: string) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

const TIMEOUT_MS = 25_000;

/** Pulls the first JSON object out of a model reply (handles ``` fences and chatter). */
export function repairJson(text: string): unknown {
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    const start = t.indexOf("{");
    const end = t.lastIndexOf("}");
    if (start >= 0 && end > start) {
      const slice = t.slice(start, end + 1).replace(/,\s*([}\]])/g, "$1"); // trailing commas
      return JSON.parse(slice);
    }
    throw new Error("model reply was not JSON");
  }
}

async function postJson(url: string, headers: Record<string, string>, body: unknown) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const detail = (await res.text()).slice(0, 300);
    throw new Error(`${new URL(url).host} ${res.status}: ${detail}`);
  }
  return res.json();
}

async function groqText(system: string, user: string, model?: string): Promise<unknown> {
  const data = await postJson(
    GROQ_URL,
    { authorization: `Bearer ${requireEnv("GROQ_API_KEY")}` },
    {
      model: model ?? requireEnv("TEXT_MODEL"),
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    },
  );
  return repairJson(data.choices?.[0]?.message?.content ?? "");
}

async function groqVision(system: string, prompt: string, base64: string, mime: string): Promise<unknown> {
  const data = await postJson(
    GROQ_URL,
    { authorization: `Bearer ${requireEnv("GROQ_API_KEY")}` },
    {
      model: requireEnv("VISION_MODEL"),
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: system },
        {
          role: "user",
          content: [
            { type: "text", text: prompt },
            { type: "image_url", image_url: { url: `data:${mime};base64,${base64}` } },
          ],
        },
      ],
    },
  );
  return repairJson(data.choices?.[0]?.message?.content ?? "");
}

async function gemini(system: string, prompt: string, file?: { base64: string; mime: string }): Promise<unknown> {
  const parts: unknown[] = [{ text: prompt }];
  if (file) parts.push({ inline_data: { mime_type: file.mime, data: file.base64 } });
  const data = await postJson(
    GEMINI_URL(requireEnv("BACKUP_MODEL")),
    { "x-goog-api-key": requireEnv("GEMINI_API_KEY") },
    {
      system_instruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts }],
      generationConfig: { temperature: 0, responseMimeType: "application/json" },
    },
  );
  const text = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p: { text?: string }) => p.text ?? "")
    .join("");
  return repairJson(text);
}

const hasGroq = () => !!env("GROQ_API_KEY");
const hasGemini = () => !!env("GEMINI_API_KEY") && !!env("BACKUP_MODEL");

/** Text in, JSON out. Groq first, Gemini if Groq fails. `model` picks another Groq model (own rate limit). */
export async function jsonFromText(system: string, user: string, opts: { model?: string } = {}): Promise<unknown> {
  const errors: string[] = [];
  if (hasGroq()) {
    try {
      return await groqText(system, user, opts.model);
    } catch (e) {
      errors.push(String(e));
    }
  }
  if (hasGemini()) {
    try {
      return await gemini(system, user);
    } catch (e) {
      errors.push(String(e));
    }
  }
  throw new Error(`all AI providers failed: ${errors.join(" | ") || "no provider configured"}`);
}

/** Image in, JSON out. Groq vision first, Gemini if it fails. */
export async function jsonFromImage(system: string, prompt: string, base64: string, mime: string): Promise<unknown> {
  const errors: string[] = [];
  if (hasGroq() && env("VISION_MODEL")) {
    try {
      return await groqVision(system, prompt, base64, mime);
    } catch (e) {
      errors.push(String(e));
    }
  }
  if (hasGemini()) {
    try {
      return await gemini(system, prompt, { base64, mime });
    } catch (e) {
      errors.push(String(e));
    }
  }
  throw new Error(`all AI providers failed: ${errors.join(" | ") || "no provider configured"}`);
}

/** Scanned PDF in, JSON out (Gemini reads PDFs directly). */
export async function jsonFromPdf(system: string, prompt: string, base64: string): Promise<unknown> {
  if (!hasGemini()) throw new Error("GEMINI_API_KEY and BACKUP_MODEL are needed to read scanned PDFs");
  return gemini(system, prompt, { base64, mime: "application/pdf" });
}
