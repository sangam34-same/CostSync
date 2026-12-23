import { z } from "zod";
import { currentUser } from "@/lib/auth-server";
import { isOwnerRequest, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { decideSeller, listSellers } from "@/lib/sellers";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const rows = await listSellers();
  return Response.json({ sellers: rows.map((r) => ({ ...r, requestedAt: r.requestedAt.toISOString(), decidedAt: r.decidedAt?.toISOString() ?? null })) });
}

const Body = z.object({ email: z.string().trim().email(), action: z.enum(["approve", "judge", "decline", "revoke"]) });

export async function POST(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const actor = (await currentUser())?.email ?? "owner";
  const res = await decideSeller(parsed.data.email, parsed.data.action, actor);
  if (!res.ok) return Response.json(res, { status: 400 });
  await audit(`seller_${parsed.data.action}`, actor, { email: parsed.data.email });
  return Response.json({ ok: true, status: res.status });
}
