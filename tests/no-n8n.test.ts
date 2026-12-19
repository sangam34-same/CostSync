import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// CostSync is code only: the shop and the agent must never call n8n or an ngrok tunnel.
const BANNED = /\bn8n\b|n8n\.cloud|ngrok/i;
const TEXT_FILE = /\.(ts|tsx|js|mjs|cjs|json|html|css|md|example|yml|yaml)$|^\.env/;

describe("no n8n anywhere", () => {
  it("no tracked source, config or page mentions n8n or ngrok", () => {
    const files = execSync("git ls-files", { cwd: import.meta.dirname + "/.." })
      .toString()
      .split("\n")
      .filter((f) => f && TEXT_FILE.test(f.split("/").pop()!) && f !== "package-lock.json" && !f.endsWith("no-n8n.test.ts"));
    const hits = files.filter((f) => BANNED.test(readFileSync(import.meta.dirname + "/../" + f, "utf8")));
    expect(hits).toEqual([]);
  });
});
