// The MixPrep sandbox (docs/features/mixprep.md): outside code stays in its folders.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// @ts-expect-error plain .mjs, no types
import { checkMixprepSandbox } from "../../scripts/mixprep-sandbox.mjs";

test("the MixPrep code in this repo stays inside the sandbox", () => {
  assert.deepEqual(checkMixprepSandbox(process.cwd()), []);
});

test("the guard catches imports, secrets, other APIs and other tables", () => {
  const root = mkdtempSync(join(tmpdir(), "mixprep-"));
  const put = (p: string, s: string) => { mkdirSync(join(root, p, ".."), { recursive: true }); writeFileSync(join(root, p), s); };
  put("server/mixprep/index.ts", `import { storage } from "../storage";\nimport fs from "fs";\nconst k = process.env.SESSION_SECRET;\nconst q = sql\`select * from users\`;`);
  put("shared/mixprep/schema.ts", `import { pgTable, integer } from "drizzle-orm/pg-core";\nimport { users } from "../schema";\nexport const t = pgTable("sessions", { u: integer("u").references(() => users.id) });`);
  put("client/src/mixprep/MixprepPage.tsx", `import { useAuth } from "@/hooks/use-auth";\nfetch("/api/admin/users");\nlocalStorage.getItem("auth_token");`);
  put("server/mixprep/migrations.ts", `export const MIXPREP_SQL = ["DROP TABLE users", "CREATE TABLE IF NOT EXISTS mixprep_x (id serial primary key)"];`);
  const p = checkMixprepSandbox(root).join("\n");
  for (const needle of ['"../storage" leaves', '"fs" is not allowed', "process.env", 'table "users"', '"../schema" leaves', 'table "sessions" must start', "no foreign keys", '"@/hooks/use-auth" is not allowed', "/api/admin/users", "login token", "DROP TABLE users"]) {
    assert.ok(p.includes(needle), `expected a problem about ${needle}\n${p}`);
  }
  assert.ok(!p.includes("mixprep_x (id"), "a valid migration is allowed");
});
