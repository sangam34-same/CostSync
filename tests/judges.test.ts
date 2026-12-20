import { afterEach, describe, expect, it } from "vitest";
import { codeMatches, joinCode } from "@/lib/judges";

describe("judge join code", () => {
  const old = process.env.JUDGE_JOIN_CODE;
  afterEach(() => {
    if (old === undefined) delete process.env.JUDGE_JOIN_CODE;
    else process.env.JUDGE_JOIN_CODE = old;
  });
  it("is off when no code is set", () => {
    delete process.env.JUDGE_JOIN_CODE;
    expect(joinCode()).toBeNull();
    expect(codeMatches("anything")).toBe(false);
    expect(codeMatches("")).toBe(false);
  });
  it("accepts the exact code, ignoring case and spaces around it", () => {
    process.env.JUDGE_JOIN_CODE = "JUDGE-AB12CD34";
    expect(codeMatches("JUDGE-AB12CD34")).toBe(true);
    expect(codeMatches("  judge-ab12cd34 ")).toBe(true);
  });
  it("rejects wrong or partial codes", () => {
    process.env.JUDGE_JOIN_CODE = "JUDGE-AB12CD34";
    expect(codeMatches("JUDGE-AB12CD35")).toBe(false);
    expect(codeMatches("JUDGE-AB12")).toBe(false);
    expect(codeMatches("")).toBe(false);
  });
});
