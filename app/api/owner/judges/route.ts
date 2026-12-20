import { z } from "zod";
import { isOwnerRequest, unauthorized } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { clearJudges, joinCode, listJudges, removeJudge } from "@/lib/judges";
import { tg } from "@/lib/telegram";

export const dynamic = "force-dynamic";

async function botUsername(): Promise<string | null> {
  try {
    return (await tg<{ username?: string }>("getMe", {})).username ?? null;
  } catch {
    return null;
  }
}

/** Seller only: the demo-judge join code, who has joined, and a way to remove them. */
export async function GET(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const judges = await listJudges();
  return Response.json({
    enabled: !!joinCode(),
    code: joinCode(),
    bot: await botUsername(),
    judges: judges.map((j) => ({ chatId: j.chatId, name: j.name, joinedAt: j.joinedAt })),
  });
}

const Body = z.object({ action: z.enum(["remove", "clear"]), chatId: z.number().optional() });

export async function POST(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return Response.json({ ok: false, error: "Bad request" }, { status: 400 });
  if (body.data.action === "clear") {
    const n = await clearJudges();
    await audit("judges_cleared", "owner", { removed: n });
    return Response.json({ ok: true, removed: n });
  }
  if (body.data.chatId === undefined) return Response.json({ ok: false, error: "chatId needed" }, { status: 400 });
  await removeJudge(body.data.chatId);
  return Response.json({ ok: true, removed: 1 });
}
