import { describe, expect, it } from "vitest";
import { channelLabel, formatDuration, median, summarise, type DecidedChange } from "@/lib/impact-math";

const t0 = new Date("2026-12-15T10:00:00Z");
const after = (min: number) => new Date(t0.getTime() + min * 60_000);
const change = (over: Partial<DecidedChange>): DecidedChange => ({
  status: "approved", decision: "pass", oldCost: 100, newCost: 110, oldPrice: 157.5, finalPrice: 173.25,
  unitsPerMonth: 10, createdAt: t0, decidedAt: after(4), ...over,
});

describe("summarise", () => {
  const opts = { vatPct: 5, manualMinutesPerChange: 10 };

  it("counts each decision", () => {
    const s = summarise(
      [
        change({}), change({ decision: "split" }), change({ decision: "absorb" }),
        change({ status: "rejected", decision: null }), change({ status: "expired", decision: null, decidedAt: null }),
        change({ status: "pending", decision: null, decidedAt: null }),
      ],
      opts,
    );
    expect(s.decisions).toEqual({ pass: 1, market: 0, split: 1, absorb: 1, reject: 1, expired: 1, waiting: 1 });
    expect(s.proposals).toBe(6);
    expect(s.manualMinutesSaved).toBe(60);
  });

  it("margin protected = net price increase x monthly units, only for approved cost increases", () => {
    // net 173.25/1.05 = 165, net 157.5/1.05 = 150 -> 15 per unit x 10 units = 150
    const s = summarise([change({}), change({ status: "rejected", decision: null })], opts);
    expect(s.marginProtectedMonthly).toBe(150);
    expect(s.costExposureMonthly).toBe(200); // 10 x 10 units, twice
  });

  it("absorbing protects nothing; cost decreases add no exposure", () => {
    const s = summarise([change({ decision: "absorb", finalPrice: 157.5 }), change({ newCost: 90, finalPrice: 150 })], opts);
    expect(s.marginProtectedMonthly).toBe(0);
    expect(s.costExposureMonthly).toBe(100);
    expect(s.costDecreases).toBe(1);
  });

  it("leaves out increases with no monthly sales and says how many", () => {
    const s = summarise([change({ unitsPerMonth: null })], opts);
    expect(s.marginProtectedMonthly).toBe(0);
    expect(s.changesWithoutVolume).toBe(1);
  });

  it("median decision time in minutes", () => {
    const s = summarise([change({ decidedAt: after(2) }), change({ decidedAt: after(4) }), change({ decidedAt: after(30) })], opts);
    expect(s.medianDecisionMinutes).toBe(4);
  });
});

describe("helpers", () => {
  it("labels channels", () => {
    expect(channelLabel("email from sales@x.ae")).toBe("Email");
    expect(channelLabel("Telegram PDF")).toBe("PDF bill");
    expect(channelLabel("Telegram photo")).toBe("Bill photo");
    expect(channelLabel("Telegram text")).toBe("Telegram text");
    expect(channelLabel("pasted email")).toBe("Pasted email");
  });
  it("median and durations", () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2, 10])).toBe(2.5);
    expect(formatDuration(0.5)).toBe("30 s");
    expect(formatDuration(12.4)).toBe("12 min");
    expect(formatDuration(90)).toBe("1.5 h");
    expect(formatDuration(null)).toBe("–");
  });
});
