import { z } from "zod";
import { panelRole, rateLimited, tooMany, unauthorized } from "@/lib/auth";
import { processSupplierInput } from "@/lib/pipeline";
import { SAMPLE_SUPPLIER_EMAIL } from "@/lib/seed-data";
import { pastedToday } from "@/lib/usage";

/** Anyone can sign up as a seller, so limited accounts share a daily allowance of AI and market searches. */
const LIMITED_PER_DAY = 40;
const LIMITED_CHARS = 2_000;

export const dynamic = "force-dynamic";
export const maxDuration = 300; // a long price list needs several seconds per product

const Body = z.object({ text: z.string().max(20_000).optional(), sample: z.boolean().optional() });

/** Owner or demo judge: run a pasted (or the sample) supplier email through the pipeline. */
export async function POST(req: Request) {
  const role = await panelRole(req);
  if (!role) return unauthorized();
  // Each message uses the AI and market search allowance, and the judge login is shared.
  if (role === "judge" && rateLimited(req, 10, 600_000, "judge-ingest")) return tooMany();
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  const text = parsed.data.sample || !parsed.data.text?.trim() ? SAMPLE_SUPPLIER_EMAIL : parsed.data.text;
  if (role === "judge") {
    if (text.length > LIMITED_CHARS) return Response.json({ error: `Please paste a shorter message (up to ${LIMITED_CHARS} characters).` }, { status: 400 });
    if ((await pastedToday()) >= LIMITED_PER_DAY) return Response.json({ error: "Today's limit for pasted messages is reached. Please try again tomorrow." }, { status: 429 });
  }
  const result = await processSupplierInput({ kind: "text", text }, "pasted email");
  return Response.json(result, { status: result.error ? 502 : 200 });
}
