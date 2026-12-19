/**
 * `npm run gmail:test`: checks GMAIL_USER + GMAIL_APP_PASSWORD by logging in to Gmail over IMAP
 * (read-only) and counting supplier emails that match. Prints no email content and no password.
 */
import fs from "node:fs";
for (const l of fs.readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const i = l.indexOf("=");
  if (i > 0 && !l.startsWith("#")) process.env[l.slice(0, i).trim()] = l.slice(i + 1).trim();
}
const { imapReady, imapSelfTest } = await import("../lib/imap");
if (!imapReady()) {
  console.error("Set GMAIL_USER and GMAIL_APP_PASSWORD in .env.local first.");
  process.exit(1);
}
try {
  const r = await imapSelfTest();
  console.log(`Gmail login OK. Inbox: ${r.inbox} messages. Supplier emails from the last 2 days matching the rules: ${r.matching}.`);
  if (!r.query) console.log("SUPPLIER_ALLOWLIST is empty: set it to supplier addresses, or * for the open demo.");
} catch (e) {
  console.error((e as Error).message);
  process.exit(1);
}
