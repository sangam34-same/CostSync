// Same-origin proxy to Neon Auth: sign-up, sign-in, sign-out, session, email codes.
import { auth, currentUser } from "@/lib/auth-server";
import { judgeAuthAllowed } from "@/lib/judge-view";

const handler = auth.handler();
type Ctx = Parameters<typeof handler.POST>[1];

/** The shared judge login cannot change its password or email, delete the account or list sessions. */
const guarded = (run: typeof handler.POST) => async (req: Request, ctx: Ctx) => {
  const { path } = await ctx.params;
  if (!judgeAuthAllowed(path) && (await currentUser())?.isJudge) {
    return Response.json({ message: "Not available for the judge login." }, { status: 403 });
  }
  return run(req, ctx);
};

export const GET = guarded(handler.GET);
export const POST = guarded(handler.POST);
export const PUT = guarded(handler.PUT);
export const DELETE = guarded(handler.DELETE);
export const PATCH = guarded(handler.PATCH);
