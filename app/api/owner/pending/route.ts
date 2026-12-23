import { desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema } from "@/lib/db";
import { isOwnerRequest, unauthorized } from "@/lib/auth";
import { decide } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

/** Owner only: pending proposals, recent decisions and the audit log for the owner panel. */
export async function GET(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const pc = schema.pendingChanges;
  const [pending, recent, auditRows] = await Promise.all([
    db()
      .select({ change: pc, name: schema.products.name })
      .from(pc)
      .leftJoin(schema.products, eq(schema.products.sku, pc.sku))
      .where(eq(pc.status, "pending"))
      .orderBy(desc(pc.createdAt)),
    db().select().from(pc).orderBy(desc(pc.createdAt)).limit(20),
    db().select().from(schema.auditLog).orderBy(desc(schema.auditLog.ts)).limit(30),
  ]);
  return Response.json({
    pending: pending.map((r) => ({ ...r.change, name: r.name })),
    recent,
    audit: auditRows,
  });
}

const Decision = z.object({ id: z.string().min(4).max(32), action: z.enum(["pass", "market", "split", "absorb", "reject"]) });

/** Owner only: pass on, split, absorb or reject from the website (same transaction as Telegram). */
export async function POST(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const parsed = Decision.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid body" }, { status: 400 });
  const res = await decide(parsed.data.id, parsed.data.action, "owner panel");
  return Response.json(res, { status: res.ok ? 200 : 409 });
}
