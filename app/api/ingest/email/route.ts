import { z } from "zod";
import { panelRole, rateLimited, tooMany, unauthorized } from "@/lib/auth";
import { processSupplierInput } from "@/lib/pipeline";
import { SAMPLE_SUPPLIER_EMAIL } from "@/lib/seed-data";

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
  const result = await processSupplierInput({ kind: "text", text }, "pasted email");
  return Response.json(result, { status: result.error ? 502 : 200 });
}
