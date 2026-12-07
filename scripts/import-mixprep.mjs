// Brings the MixPrep developer's delivery into the site (2026-12-07):
//   node scripts/import-mixprep.mjs <path to their kit's web folder>
// Copies ONLY the three sandbox folders (replacing what is there), after checking the delivery
// with the sandbox guard. Nothing else in the repo is touched. Then: npm run check, npm test,
// look at the git diff (it can only show these folders), and test /mixprep before pushing.
import { cpSync, existsSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { checkMixprepSandbox } from "./mixprep-sandbox.mjs";

const site = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const from = process.argv[2] && resolve(process.argv[2]);
const FOLDERS = ["server/mixprep", "shared/mixprep", "client/src/mixprep"];

if (!from || !FOLDERS.every(f => existsSync(join(from, f)))) {
  console.error("Usage: node scripts/import-mixprep.mjs <kit web folder>  (it must contain " + FOLDERS.join(", ") + ")");
  process.exit(1);
}
const problems = checkMixprepSandbox(from);
if (problems.length) {
  console.error("The delivery breaks the sandbox - nothing was copied:\n" + problems.map(p => "  - " + p).join("\n"));
  process.exit(1);
}
for (const f of FOLDERS) {
  rmSync(join(site, f), { recursive: true, force: true });
  cpSync(join(from, f), join(site, f), { recursive: true });
}
const after = checkMixprepSandbox(site);
if (after.length) { console.error(after.join("\n")); process.exit(1); }
console.log("MixPrep imported: " + FOLDERS.join(", ") + "\nNext: npm run check && npm test, then git diff --stat");
