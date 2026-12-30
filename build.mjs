// Builds the Cloudflare version: npm run build:cf
import { copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
copyFileSync("public/shop.html", "public/index.html"); // Cloudflare serves index.html at "/"
const r = spawnSync(process.execPath, ["--env-file=.dev.vars", "-r", "./win-links.cjs", "node_modules/@opennextjs/cloudflare/dist/cli/index.js", "build"], { stdio: "inherit" });
process.exit(r.status ?? 1);
