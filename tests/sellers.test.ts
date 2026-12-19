import { afterEach, describe, expect, it } from "vitest";
import { isOwnerEmail, ownerEmails } from "@/lib/sellers";

describe("owner emails", () => {
  const saved = process.env.OWNER_EMAILS;
  afterEach(() => {
    if (saved === undefined) delete process.env.OWNER_EMAILS;
    else process.env.OWNER_EMAILS = saved;
  });
  it("reads a comma-separated list, ignoring case and spaces", () => {
    process.env.OWNER_EMAILS = " Boss@Shop.com , second@shop.com ";
    expect(ownerEmails()).toEqual(["boss@shop.com", "second@shop.com"]);
    expect(isOwnerEmail("BOSS@shop.com")).toBe(true);
    expect(isOwnerEmail("stranger@shop.com")).toBe(false);
  });
  it("treats an empty setting as nobody being an owner", () => {
    process.env.OWNER_EMAILS = "";
    expect(ownerEmails()).toEqual([]);
    expect(isOwnerEmail("anyone@shop.com")).toBe(false);
  });
});
