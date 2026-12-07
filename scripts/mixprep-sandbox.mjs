// MixPrep sandbox guard (2026-12-07). Checks that the outside developer's code stays inside
// its three folders and only talks to the site through the SDK / bridge:
//   server/mixprep/**      -> may import express, zod, drizzle-orm, crypto, ../mixprep-sdk, @shared/mixprep/*
//   shared/mixprep/**      -> may import drizzle-orm, drizzle-zod, zod; tables named mixprep_*
//   client/src/mixprep/**  -> may import react, react-query, wouter, lucide, date-fns, zod, clsx,
//                             @/components/ui/*, @/lib/utils, @/mixprep-bridge
// No process.env, no eval, no calls to /api/... outside /api/mixprep, no SQL on other tables.
//
// Usage: node scripts/mixprep-sandbox.mjs [repoRoot]   (also runs inside `npm test`)
// Plain Node, no dependencies, so the same file works in the MixPrep kit.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative, resolve, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const AREAS = {
  server: {
    dir: "server/mixprep",
    allow: [/^express$/, /^zod$/, /^drizzle-orm(\/.*)?$/, /^(node:)?crypto$/, /^@shared\/mixprep\/[\w./-]+$/],
    allowOutside: ["server/mixprep-sdk"], // relative imports that may leave the folder
  },
  shared: {
    dir: "shared/mixprep",
    allow: [/^drizzle-orm(\/.*)?$/, /^drizzle-zod$/, /^zod$/],
    allowOutside: [],
  },
  client: {
    dir: "client/src/mixprep",
    allow: [
      /^react$/, /^react\/jsx-runtime$/, /^react-dom$/, /^@tanstack\/react-query$/, /^wouter$/, /^lucide-react$/,
      /^date-fns(\/locale)?$/, /^zod$/, /^clsx$/,
      /^@\/components\/ui\/[\w-]+$/, /^@\/lib\/utils$/, /^@\/mixprep-bridge$/,
    ],
    allowOutside: [],
  },
};

const CODE = /\.(m?[jt]sx?)$/;

function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const stripComments = src => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");

function specifiers(src) {
  const out = [];
  const res = [
    /\bimport\s+(?:type\s+)?[^'"`;]*?\bfrom\s*["']([^"']+)["']/g,
    /\bexport\s+(?:type\s+)?[^'"`;]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g,
    /\brequire\s*\(\s*["'`]([^"'`]+)["'`]\s*\)/g,
  ];
  for (const re of res) for (const m of src.matchAll(re)) out.push(m[1]);
  if (/\bimport\s*\(\s*[^"'`\s)]/.test(src) || /\brequire\s*\(\s*[^"'`\s)]/.test(src)) out.push("<dynamic import>");
  return out;
}

export function checkMixprepSandbox(root = process.cwd()) {
  const problems = [];
  const add = (file, msg) => problems.push(`${relative(root, file).split(sep).join("/")}: ${msg}`);

  for (const [area, cfg] of Object.entries(AREAS)) {
    const base = resolve(root, cfg.dir);
    for (const file of walk(base)) {
      if (!CODE.test(file)) continue;
      const raw = readFileSync(file, "utf8");
      const src = stripComments(raw);

      for (const spec of specifiers(src)) {
        if (spec.startsWith(".")) {
          const target = resolve(dirname(file), spec).split(sep).join("/");
          const inside = target.startsWith(base.split(sep).join("/") + "/") || target === base.split(sep).join("/");
          const okOutside = cfg.allowOutside.some(a => target === resolve(root, a).split(sep).join("/"));
          if (!inside && !okOutside) add(file, `import "${spec}" leaves ${cfg.dir}`);
        } else if (!cfg.allow.some(re => re.test(spec))) {
          add(file, `import "${spec}" is not allowed in ${cfg.dir}`);
        }
      }

      if (/\bprocess\s*\.\s*env\b/.test(src)) add(file, "process.env is not allowed (no site secrets/config)");
      if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(src)) add(file, "eval / new Function is not allowed");
      if (/\bglobalThis\b|\bwindow\s*\[\s*["'`]/.test(src) && area !== "client") add(file, "globalThis access is not allowed");
      for (const m of src.matchAll(/["'`](\/api\/[^"'`]*)/g)) {
        if (!m[1].startsWith("/api/mixprep") && !(area === "client" && /^\/api\/(login|user)$/.test(m[1]))) {
          add(file, `calls ${m[1]} - only /api/mixprep/* is allowed`);
        }
      }
      if (area === "client" && /localStorage\s*\.\s*(get|set|remove)Item\s*\(\s*["'`]auth_token/.test(src)) {
        add(file, "reading the login token directly is not allowed - use apiRequest / getAuthToken from @/mixprep-bridge");
      }

      // SQL: raw SQL may only touch mixprep_* tables
      if (/\bsql\s*\.\s*raw\b/.test(src)) add(file, "sql.raw is not allowed");
      for (const m of src.matchAll(/\bsql\s*`([\s\S]*?)`/g)) {
        for (const t of m[1].matchAll(/\b(?:from|join|into|update|table|exists)\s+"?([a-z_][\w]*)"?/gi)) {
          if (!t[1].toLowerCase().startsWith("mixprep_") && !/^(if|not|select)$/i.test(t[1])) add(file, `SQL touches table "${t[1]}" - only mixprep_* tables`);
        }
      }

      if (area === "shared") {
        for (const m of src.matchAll(/\bpgTable\s*\(\s*["'`]([^"'`]+)["'`]/g)) {
          if (!m[1].startsWith("mixprep_")) add(file, `table "${m[1]}" must start with mixprep_`);
        }
        if (/\bpgTable\s*\(\s*[^"'`\s]/.test(src)) add(file, "pgTable name must be a string literal");
        if (/\.references\s*\(/.test(src)) add(file, "no foreign keys into other tables - store user_id as a plain integer");
      }
    }
  }

  // migrations: only additive statements on mixprep_* tables
  const migFile = resolve(root, "server/mixprep/migrations.ts");
  if (existsSync(migFile)) {
    const src = stripComments(readFileSync(migFile, "utf8"));
    const strings = [...src.matchAll(/(["'`])((?:\\.|(?!\1)[\s\S])*?)\1/g)].map(m => m[2]).filter(s => /\b(create|alter|drop|insert|update|delete|truncate|grant)\b/i.test(s));
    for (const stmt of strings) {
      const s = stmt.replace(/\s+/g, " ").trim();
      const ok =
        /^create table if not exists "?mixprep_\w+"? ?\(/i.test(s) ||
        /^alter table "?mixprep_\w+"? add column if not exists /i.test(s) ||
        /^create (unique )?index if not exists "?mixprep_\w+"? on "?mixprep_\w+"? ?\(/i.test(s);
      if (!ok) add(migFile, `migration not allowed: ${s.slice(0, 90)}`);
      if (/;\s*\S/.test(s)) add(migFile, `one statement per string: ${s.slice(0, 60)}`);
      if (/\breferences\b/i.test(s)) add(migFile, "no foreign keys in migrations");
    }
  }

  return problems;
}

// CLI
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = resolve(process.argv[2] ?? process.cwd());
  const problems = checkMixprepSandbox(root);
  if (problems.length) {
    console.log(`MixPrep sandbox: ${problems.length} problem(s)\n` + problems.map(p => "  - " + p).join("\n"));
    process.exit(1);
  }
  console.log("MixPrep sandbox: OK");
}
