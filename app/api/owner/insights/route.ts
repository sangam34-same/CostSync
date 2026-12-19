import { isOwnerRequest, unauthorized } from "@/lib/auth";
import { loadDashboard } from "@/lib/owner-insights";
import { money } from "@/lib/telegram";

export const dynamic = "force-dynamic";

/** Everything the owner dashboard shows: profit, products, history, agent stats and insights. */
export async function GET(req: Request) {
  if (!(await isOwnerRequest(req))) return unauthorized();
  return Response.json(await loadDashboard((n) => money(n)));
}
