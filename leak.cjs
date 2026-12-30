// Checks that no secret value is inside the files that get uploaded. Prints names only.
const fs = require("fs"), path = require("path");
const vals = fs.readFileSync(".dev.vars", "utf8").split(/\r?\n/).map((l) => l.match(/^([A-Z_]+)=(.*)$/)).filter(Boolean)
  .map((m) => [m[1], m[2].trim().replace(/^["']|["']$/g, "")]).filter(([k, v]) => v.length >= 10 && !/MODEL|TIMEZONE|PUBLIC_BASE|COUPONS|FX_/.test(k));
const hits = {};
const walk = (d) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) walk(p); else if (f.isFile() && fs.statSync(p).size < 6e7) { const t = fs.readFileSync(p, "latin1"); for (const [k, v] of vals) if (t.includes(v)) (hits[k] ??= new Set()).add(p); } } };
const dir = process.argv[2]; walk(dir);
console.log(dir, vals.length, "secrets checked, found:", Object.entries(hits).map(([k, s]) => k + " in " + [...s].slice(0, 3).join(", ")).join("; ") || "none");
