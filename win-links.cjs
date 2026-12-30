// Windows only lets admins make symlinks. Folder junctions do the same job for the build.
const fs = require("node:fs");
const path = require("node:path");
const real = fs.symlinkSync;
fs.symlinkSync = (target, dest, type) => {
  const full = path.resolve(path.dirname(dest), target);
  if (process.platform === "win32" && fs.existsSync(full) && fs.statSync(full).isDirectory()) return real(full, dest, "junction");
  return real(target, dest, type);
};
require("node:module").syncBuiltinESMExports();
