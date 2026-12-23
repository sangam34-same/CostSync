import { panelRole, unauthorized } from "@/lib/auth";
import { judgeHistory } from "@/lib/judge-view";
import { loadDashboard } from "@/lib/owner-insights";
import { money } from "@/lib/telegram";

export const dynamic = "force-dynamic";

/** Everything the owner dashboard shows: profit, products, history, agent stats and insights. */
export async function GET(req: Request) {
  const role = await panelRole(req);
  if (!role) return unauthorized();
  const d = await loadDashboard((n) => money(n));
  return Response.json(role === "judge" ? { ...d, history: d.history.map(judgeHistory) } : d);
}
