import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const s = vi.hoisted(() => ({ session: null as Record<string, unknown> | null, status: null as string | null }));
vi.mock("@neon/auth/next/server", () => ({ createNeonAuth: () => ({ getSession: async () => ({ data: s.session ? { user: s.session } : null }) }) }));
vi.mock("@/lib/db", () => ({ schema: { sellerAccess: { status: 1, email: 1 } }, db: () => ({ select: () => ({ from: () => ({ where: async () => (s.status ? [{ status: s.status }] : []) }) }) }) }));
import { currentUser } from "@/lib/auth-server";

/** Who gets into the seller panel in the Cloudflare copy, and with how much access. */
describe("open seller sign-up", () => {
  beforeEach(() => { vi.stubEnv("OWNER_EMAILS", "boss@shop.com"); s.session = { id: 1, name: "New", email: "new@x.com", emailVerified: true }; });
  afterEach(() => vi.unstubAllEnvs());
  it.each([["pending", true, false], ["judge", true, false], ["approved", false, true], ["declined", false, false], [null, false, false]])("%s", async (status, limited, full) => {
    s.status = status;
    expect(await currentUser()).toMatchObject({ isJudge: limited, isOwner: full });
  });
  it("needs a verified email", async () => {
    s.status = "pending"; s.session!.emailVerified = false;
    expect(await currentUser()).toMatchObject({ isJudge: false, isOwner: false });
  });
  it("gives nothing without a login", async () => { s.session = null; expect(await currentUser()).toBeNull(); });
});
