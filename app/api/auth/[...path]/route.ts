// Same-origin proxy to Neon Auth: sign-up, sign-in, sign-out, session, email codes.
import { auth, currentUser } from "@/lib/auth-server";
import { judgeAuthAllowed } from "@/lib/judge-view";
import { rateLimited, tooMany } from "@/lib/auth";

const handler = auth.handler();
type Ctx = Parameters<typeof handler.POST>[1];

const GUESSABLE = /^(sign-in|sign-up|email-otp|forget-password|reset-password)(\/|$)/i;

/** The shared judge login cannot change its password or email, delete the account or list sessions. */
const guarded = (run: typeof handler.POST) => async (req: Request, ctx: Ctx) => {
  const { path } = await ctx.params;
  // Slows down guessing passwords and emailed codes; the account service has limits of its own as well.
  if (req.method === "POST" && GUESSABLE.test(path.join("/")) && rateLimited(req, 30, 300_000, "login")) return tooMany();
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
