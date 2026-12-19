import { isOwnerRequest, unauthorized } from "@/lib/auth";
import { resetDemoData } from "@/lib/reset";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Owner only: wipe demo data and reload the sample catalogue. The audit log is kept. */
export async function POST(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const n = await resetDemoData();
  await audit("demo_reset", "owner", { products: n });
  return Response.json({ ok: true, products: n });
}
