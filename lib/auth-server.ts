/**
 * Accounts (Neon Auth = managed Better Auth, stored in the neon_auth schema of our database).
 * Customers sign up and log in from the shop; the owner is simply an account whose email is in
 * OWNER_EMAILS and has been verified with an emailed code.
 */
import { createNeonAuth } from "@neon/auth/next/server";
import { hasLimitedAccess, isOwnerEmail, sellerStatus, type SellerStatus } from "./sellers";

export const auth = createNeonAuth({
  baseUrl: process.env.NEON_AUTH_BASE_URL!,
  cookies: { secret: process.env.NEON_AUTH_COOKIE_SECRET! },
});

export type CurrentUser = {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  /** Seller access: a verified owner email, or a seller the owner approved. */
  isOwner: boolean;
  /** Limited access: demo judges and new sellers. Never true together with isOwner. */
  isJudge: boolean;
  sellerStatus: SellerStatus | null;
};

/** The signed-in user for this request, or null. Never throws. */
export async function currentUser(): Promise<CurrentUser | null> {
  try {
    const { data } = await auth.getSession();
    const u = data?.user;
    if (!u) return null;
    const email = String(u.email ?? "").toLowerCase();
    const verified = !!u.emailVerified;
    const status: SellerStatus | null = verified && isOwnerEmail(email) ? "approved" : await sellerStatus(email);
    return { id: String(u.id), name: String(u.name ?? ""), email, emailVerified: verified, isOwner: verified && status === "approved", isJudge: verified && hasLimitedAccess(status), sellerStatus: status };
  } catch (e) {
    console.warn("session lookup failed", e);
    return null;
  }
}
