/**
 * One-time Gmail sign-in: `npm run gmail:connect`.
 *
 * Reads GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from .env.local (OAuth client of type "Desktop app"),
 * opens Google's consent page for read-only Gmail access, catches the reply on 127.0.0.1, and writes
 * GOOGLE_REFRESH_TOKEN straight into .env.local. The token is never printed.
 */
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

const ENV_FILE = ".env.local";
const SCOPE = "https://www.googleapis.com/auth/gmail.readonly";

const envText = readFileSync(ENV_FILE, "utf8");
const get = (k: string) => (envText.match(new RegExp(`^${k}=(.*)$`, "m")) ?? [])[1]?.trim() ?? "";
const clientId = get("GOOGLE_CLIENT_ID");
const clientSecret = get("GOOGLE_CLIENT_SECRET");
if (!clientId || !clientSecret) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local first.");
  process.exit(1);
}

const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const verifier = b64url(randomBytes(32));
const challenge = b64url(createHash("sha256").update(verifier).digest());
const state = b64url(randomBytes(16));

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", "http://127.0.0.1");
  // Short link: http://127.0.0.1:53682/start forwards to Google, so the long link is never copied.
  if (url.pathname === "/start" && authUrl) return void res.writeHead(302, { location: authUrl }).end();
  if (url.pathname !== "/callback") return void res.writeHead(404).end();
  const done = (msg: string, ok: boolean) => {
    res.writeHead(ok ? 200 : 400, { "content-type": "text/html; charset=utf-8" });
    res.end(`<body style="font:18px system-ui;padding:40px">${msg}</body>`);
  };
  // A reply from an older sign-in page (before a restart) is ignored; keep waiting for this one.
  if (url.searchParams.get("state") !== state) {
    console.log("Ignored a reply from an old sign-in page. Open the short link again.");
    return done(`This sign-in page was out of date. <a href="/start">Click here to sign in again</a>.`, false);
  }
  try {
    const err = url.searchParams.get("error");
    if (err) throw new Error(`Google said: ${err}`);
    const code = url.searchParams.get("code");
    if (!code) throw new Error("no code in the reply");

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
        code_verifier: verifier,
      }),
    });
    const t = await tokenRes.json();
    if (!tokenRes.ok) throw new Error(`token exchange failed: ${t.error} ${t.error_description ?? ""}`);
    if (!t.refresh_token) throw new Error("Google returned no refresh token. Remove CostSync at myaccount.google.com/permissions and run again.");
    if (!String(t.scope ?? "").includes("gmail.readonly")) throw new Error("Gmail read permission was not granted (tick the Gmail box on the consent page).");

    const profile = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", {
      headers: { authorization: `Bearer ${t.access_token}` },
    }).then((r) => r.json());

    const current = readFileSync(ENV_FILE, "utf8");
    const line = `GOOGLE_REFRESH_TOKEN=${t.refresh_token}`;
    writeFileSync(ENV_FILE, /^GOOGLE_REFRESH_TOKEN=.*$/m.test(current) ? current.replace(/^GOOGLE_REFRESH_TOKEN=.*$/m, line) : `${current.trimEnd()}\n${line}\n`);

    console.log(`Connected. Mailbox has ${profile.messagesTotal ?? "?"} messages. GOOGLE_REFRESH_TOKEN saved to ${ENV_FILE}.`);
    done("✅ Gmail connected to CostSync (read-only). You can close this tab.", true);
    setTimeout(() => process.exit(0), 300);
  } catch (e) {
    console.error("Failed:", (e as Error).message);
    done(`❌ ${(e as Error).message}`, false);
    setTimeout(() => process.exit(1), 300);
  }
});

let redirectUri = "";
let authUrl = "";
// A fixed port, so a "Web application" client works too once this exact address is added as an
// authorised redirect URI. A "Desktop app" client accepts it with no setup.
const PORT = Number(process.env.GMAIL_CONNECT_PORT ?? 53682);
server.on("error", (e) => {
  console.error(`Port ${PORT} is busy (${(e as Error).message}). Close the other sign-in window or set GMAIL_CONNECT_PORT.`);
  process.exit(1);
});
server.listen(PORT, "127.0.0.1", () => {
  redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
  const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  auth.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  }).toString();
  authUrl = auth.toString();
  console.log(`Redirect URI (add it to the client if it is a "Web application" client): ${redirectUri}\n`);
  console.log("Open this short link, sign in with the Gmail account that receives supplier emails, and allow read access:\n");
  console.log(`http://127.0.0.1:${PORT}/start\n`);
  console.log(`(Full Google link, if needed: ${authUrl})`);
  console.log("\nWaiting up to 30 minutes...");
  setTimeout(() => {
    console.error("Timed out. Run npm run gmail:connect again.");
    process.exit(1);
  }, 30 * 60 * 1000);
});
