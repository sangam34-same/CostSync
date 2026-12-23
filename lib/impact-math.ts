/**
 * Impact numbers for the /impact page. Pure functions over real rows; nothing is estimated
 * except "minutes of manual work saved", whose per-change minutes is a visible setting.
 */
import { round2 } from "./pricing";

export type DecidedChange = {
  status: string; // pending | approved | rejected | expired
  decision: string | null; // pass | market | split | absorb
  oldCost: number;
  newCost: number;
  oldPrice: number;
  finalPrice: number | null;
  unitsPerMonth: number | null;
  createdAt: Date;
  decidedAt: Date | null;
};

const net = (price: number, vatPct: number) => price / (1 + vatPct / 100);

/** Supplier input channel shown to people, from the pipeline's source text. */
export function channelLabel(source: string): string {
  const s = source.toLowerCase();
  if (s.startsWith("email from") || s === "gmail") return "Email";
  if (s.includes("pdf")) return "PDF bill";
  if (s.includes("photo") || s.includes("image")) return "Bill photo";
  if (s.includes("whatsapp")) return "WhatsApp";
  if (s.includes("telegram")) return "Telegram text";
  if (s.includes("pasted")) return "Pasted email";
  return "Other";
}

export function median(values: number[]): number | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export type ImpactSummary = {
  proposals: number;
  costIncreases: number;
  costDecreases: number;
  decisions: { pass: number; market: number; split: number; absorb: number; reject: number; expired: number; waiting: number };
  /** Net margin per month kept by updating prices on cost increases, vs leaving the old price. */
  marginProtectedMonthly: number;
  /** Extra cost per month the shop learned about from supplier increases. */
  costExposureMonthly: number;
  /** Cost increases whose product has no monthly sales set, so they are left out of the € figures. */
  changesWithoutVolume: number;
  medianDecisionMinutes: number | null;
  manualMinutesSaved: number;
};

export function summarise(changes: DecidedChange[], opts: { vatPct: number; manualMinutesPerChange: number }): ImpactSummary {
  const d = { pass: 0, market: 0, split: 0, absorb: 0, reject: 0, expired: 0, waiting: 0 };
  let marginProtectedMonthly = 0;
  let costExposureMonthly = 0;
  let changesWithoutVolume = 0;
  const decisionMinutes: number[] = [];

  for (const c of changes) {
    if (c.status === "pending") d.waiting++;
    else if (c.status === "expired") d.expired++;
    else if (c.status === "rejected") d.reject++;
    else if (c.status === "approved" && (c.decision === "pass" || c.decision === "market" || c.decision === "split" || c.decision === "absorb")) d[c.decision]++;
    else if (c.status === "approved") d.pass++; // approvals from before the four choices existed

    if (c.decidedAt && (c.status === "approved" || c.status === "rejected")) {
      decisionMinutes.push((c.decidedAt.getTime() - c.createdAt.getTime()) / 60_000);
    }

    if (c.newCost > c.oldCost) {
      if (c.unitsPerMonth == null || c.unitsPerMonth <= 0) {
        changesWithoutVolume++;
        continue;
      }
      costExposureMonthly += (c.newCost - c.oldCost) * c.unitsPerMonth;
      if (c.status === "approved" && c.finalPrice != null) {
        marginProtectedMonthly += Math.max(0, net(c.finalPrice, opts.vatPct) - net(c.oldPrice, opts.vatPct)) * c.unitsPerMonth;
      }
    }
  }

  return {
    proposals: changes.length,
    costIncreases: changes.filter((c) => c.newCost > c.oldCost).length,
    costDecreases: changes.filter((c) => c.newCost < c.oldCost).length,
    decisions: d,
    marginProtectedMonthly: round2(marginProtectedMonthly),
    costExposureMonthly: round2(costExposureMonthly),
    changesWithoutVolume,
    medianDecisionMinutes: median(decisionMinutes),
    manualMinutesSaved: changes.length * opts.manualMinutesPerChange,
  };
}

/** "45 s", "12 min", "3.5 h", "2 days" */
export function formatDuration(minutes: number | null): string {
  if (minutes == null) return "–";
  if (minutes < 1) return `${Math.max(1, Math.round(minutes * 60))} s`;
  if (minutes < 60) return `${Math.round(minutes)} min`;
  if (minutes < 48 * 60) return `${(minutes / 60).toFixed(1).replace(/\.0$/, "")} h`;
  return `${Math.round(minutes / 1440)} days`;
}
