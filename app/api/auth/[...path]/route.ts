// Same-origin proxy to Neon Auth: sign-up, sign-in, sign-out, session, email codes.
import { auth } from "@/lib/auth-server";

export const { GET, POST, PUT, DELETE, PATCH } = auth.handler();
