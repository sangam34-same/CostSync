import { currentUser } from "@/lib/auth-server";

export const dynamic = "force-dynamic";

/** Who is signed in (for the shop and owner pages). Never returns secrets. */
export async function GET() {
  const user = await currentUser();
  return Response.json({ user });
}
