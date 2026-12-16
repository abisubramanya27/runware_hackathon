/** Minimal .env loader (no dependency). Never logs values. */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./paths";
const f = path.join(ROOT, ".env");
if (fs.existsSync(f)) for (const line of fs.readFileSync(f, "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && m[2] && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}
export {};
