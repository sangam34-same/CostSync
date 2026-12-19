import { z } from "zod";
import { currentUser } from "@/lib/auth-server";
import { rateLimited, tooMany } from "@/lib/auth";
import { applyForSeller } from "@/lib/sellers";
import { audit } from "@/lib/audit";
import { escapeHtml, sendOwner } from "@/lib/telegram";

export const dynamic = "force-dynamic";

const Body = z.object({ business: z.string().trim().max(80).optional().default("") });

/** A signed-in, email-verified user asks for seller access. The owner decides in the owner panel. */
export async function POST(req: Request) {
  if (rateLimited(req, 10, 3_600_000, "seller-apply")) return tooMany();
  const user = await currentUser();
  if (!user || !user.emailVerified) return Response.json({ ok: false, error: "Please log in first." }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => ({})));
  const business = parsed.success ? parsed.data.business : "";

  const { status, created } = await applyForSeller(user.email, user.name, business);
  if (created) {
    await audit("seller_requested", user.email, { business });
    await sendOwner(
      `🧑‍💼 <b>New seller request</b>\n${escapeHtml(user.name || user.email)} · ${escapeHtml(user.email)}${business ? `\nBusiness: ${escapeHtml(business)}` : ""}\n<i>Approve or decline it in the owner panel → Seller requests.</i>`,
    ).catch((e) => console.error("seller request notice failed", e));
  }
  return Response.json({ ok: true, status });
}
