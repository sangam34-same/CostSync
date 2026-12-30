import { execSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

// CostSync is code only: the shop and the agent must never call n8n or an ngrok tunnel.
const BANNED = /\bn8n\b|n8n\.cloud|ngrok/i;
const TEXT_FILE = /\.(ts|tsx|js|mjs|cjs|json|html|css|md|example|yml|yaml)$|^\.env/;

const ROOT = import.meta.dirname + "/..";
const SKIP = new Set(["node_modules", ".next", ".open-next", ".wrangler", ".git", ".vercel", "img"]);

/** Tracked files, or every source file when the folder is not a git checkout. Private settings files are never read. */
function projectFiles(): string[] {
  try {
    return execSync("git ls-files", { cwd: ROOT, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\n").filter(Boolean);
  } catch {
    const walk = (dir: string): string[] =>
      readdirSync(`${ROOT}/${dir}`, { withFileTypes: true }).flatMap((e) =>
        SKIP.has(e.name) ? [] : e.isDirectory() ? walk(`${dir}${e.name}/`) : [`${dir}${e.name}`]);
    return walk("").filter((f) => !/^\.(env|dev\.vars)/.test(f) || f === ".env.example");
  }
}

describe("no n8n anywhere", () => {
  it("no tracked source, config or page mentions n8n or ngrok", () => {
    const files = projectFiles()
      .filter((f) => TEXT_FILE.test(f.split("/").pop()!) && f !== "package-lock.json" && !f.endsWith("no-n8n.test.ts"));
    expect(files.length).toBeGreaterThan(50);
    const hits = files.filter((f) => BANNED.test(readFileSync(import.meta.dirname + "/../" + f, "utf8")));
    expect(hits).toEqual([]);
  });
});
