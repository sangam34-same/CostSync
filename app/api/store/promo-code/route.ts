import { lt, and, isNull } from "drizzle-orm";
import { db, schema } from "@/lib/db";
import { rateLimited, tooMany } from "@/lib/auth";
import { newPromoCode, promoActive, promoExpiry, promoSettings } from "@/lib/promo";

export const dynamic = "force-dynamic";

/** Gives this visitor a unique one-time code for the running offer. */
export async function POST(req: Request) {
  if (!promoActive()) return Response.json({ active: false });
  if (rateLimited(req, 30, 3_600_000, "promo")) return tooMany();
  const s = promoSettings();
  const expiresAt = promoExpiry();

  // Very unlikely clash with an existing code: just try again.
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = newPromoCode();
    const rows = await db().insert(schema.promoCodes).values({ code, pct: s.pct, expiresAt }).onConflictDoNothing().returning({ code: schema.promoCodes.code });
    if (rows.length) {
      // Housekeeping: drop unused codes that expired more than a day ago.
      await db()
        .delete(schema.promoCodes)
        .where(and(isNull(schema.promoCodes.usedAt), lt(schema.promoCodes.expiresAt, new Date(Date.now() - 86_400_000))))
        .catch(() => {});
      return Response.json({ active: true, code, pct: s.pct, expiresAt: expiresAt.toISOString(), saleEnds: s.ends });
    }
  }
  return Response.json({ active: false, error: "Could not create a code, try again." }, { status: 503 });
}
