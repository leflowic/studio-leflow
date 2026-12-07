# MixPrep sandbox (outside developer)

Owner, 2026-12-07: MixPrep (a second plugin + studioleflow.com/mixprep) is built by a friend's Claude Code, which must **not** get control of the site. So the developer has no repo access; they work in a kit and deliver three folders.

## What the outside code may touch
| Folder | Mounted as |
|---|---|
| `server/mixprep/**` | `registerMixprep(router, sdk)` on `/api/mixprep/*` (`routes.ts`, after the Flowline routes); `migrations.ts` exports `MIXPREP_SQL`, run by `runMigrations()` |
| `shared/mixprep/**` | their Drizzle tables, all `mixprep_*`; listed in `drizzle.config.ts` `schema` |
| `client/src/mixprep/**` | `MixprepPage.tsx` default export, lazy route `/mixprep` in the main layout (`App.tsx`) |

Their only doors into the site, both **site-owned** (changes here are ours, reviewed like any site code):
- `server/mixprep-sdk.ts` - `MixprepSdk`: `db` (use only with mixprep tables), `requireUser` (= `requireVerifiedEmail`), `requireAdmin`, `user(req)`, `rateLimit()`, `getUserPublic()`, `license()` (reads `users.mixprep_license_until`), `logError()`, `appUrl`. The exported types are the contract and are copied verbatim into the kit.
- `client/src/mixprep-bridge.ts` - `useMixprepUser()` (id/username/email/role only), `apiRequest`, `getAuthToken`, `queryClient`, `useToast`, `SEO`, `SIGN_IN_PATH` (`/prijava?next=/mixprep`). Plus `@/components/ui/*` and `@/lib/utils`.

When they need more (email, uploads, notifications, admin view), add it to the SDK/bridge here - never loosen the guard.

## Guard
`scripts/mixprep-sandbox.mjs` (plain Node, also shipped in the kit) fails on: imports outside the allow-lists, relative imports leaving the folder, `process.env`, `eval`/`new Function`, any `/api/...` string other than `/api/mixprep/*` (client may also hit `/api/login`, `/api/user`), reading `auth_token` from localStorage, `sql.raw`, `sql\`\`` touching non-`mixprep_` tables, `pgTable` names without `mixprep_`, `.references()`, and migrations other than additive `IF NOT EXISTS` on `mixprep_*`. It runs in `npm test` (`server/__tests__/mixprep-sandbox.test.ts`, which also proves it catches each case). It is a tripwire, not a jail: server code runs in our process, so **read their server diff before merging** (look for anything reaching around the SDK: `db.execute`, odd dynamic tricks, network calls out).

## Workflow
1. Build/refresh the kit: `node scripts/build-mixprep-kit.mjs` -> `Documents\MixPrep-kit` (`README.md` = `docs/features/mixprep-kit-README.md`, `web/` = ui components + theme + fonts + the three folders + kit-only stand-ins for the SDK/bridge/dev login, `plugin/` = JUCE template: LookAndFeel, fonts, SiteApi reduced to login + `/api/mixprep/me`, Device id, I18n, installer art, Inno script; **no Flowline streaming code**). Re-run after changing the SDK, bridge or ui components.
2. Their delivery: `node scripts/import-mixprep.mjs <their web folder>` - checks with the guard first (copies nothing if it fails), then replaces only the three folders.
3. `npm run check`, `npm test`, `git diff --stat` (only those folders + nothing else), read the server code, try `/mixprep` locally, then commit + push.

## Licence
`users.mixprep_license_until` (schema + `runMigrations`). Set in admin Korisnici -> user -> **Dozvole** -> "MixPrep licenca" (date, "+1 mesec", Sačuvaj, Ukloni), `PATCH /api/admin/users/:id/mixprep-license` (`requireAdmin`, site-owned route in `routes.ts`). The same block shows last opened + version (developer's `GET /api/mixprep/admin/usage`) and "Oslobodi računar" (`POST /api/mixprep/admin/release`); demo fixtures exist for both MixPrep GETs.

## Delivered so far
- 0.1.1 (2026-12-07): standalone Windows program (not VST3), page with screenshots, tables `mixprep_usage` (last opened, version) and `mixprep_devices` (one computer per licence; the program sends `x-mixprep-version` + `x-mixprep-device` to `/me`, which binds the first computer; `POST /device` moves it at most once in 7 days). Open asks from their `PREDAJA.md`: hosting the installer (`DOWNLOAD_URL`), a longer sign-in for the program than the 7-day JWT, payment. The page shows a price (15 EUR/month) - needs the owner's OK before launch (no-prices rule).

## Page design
Same look as `/flowline` (owner, 2026-12-07): the bridge re-exports `Up`, `Words`, `usePageMotion` (= `useFlowlineMotion`), `useParallax`, `useRelativeParallax` and `SectionIndex`; the kit copies `components/flowline/motion.tsx` and stands in `SectionIndex`. Sections: hero (screenshot + floating alignment shot), 01 problems, 02 steps, 03 alignment, 04 listening/export, 05 licence (price + the visitor's own licence state), 06 requirements, 07 questions, closing CTA. `/mixprep` is in the footer's `PAGES_WITH_OWN_CTA`. Copy only states what the program does per the developer's notes - check with them before adding claims.

## Installer
`client/public/downloads/MixPrep-Setup.exe` (same name every version; bump `DOWNLOAD_VERSION`/`DOWNLOAD_MB` in `MixprepPage.tsx`). 0.1.1 added 2026-12-07, 4.7 MB, not code-signed (Windows SmartScreen may warn). The download button shows only with an active licence; the file itself is public, the program checks the licence. Scan a new build (Defender `MpCmdRun -Scan -ScanType 3 -File`) before replacing it. **Also bump `LATEST_VERSION` in `server/mixprep/index.ts`**: `/api/mixprep/me` returns `latest: { version, url }`, and the program (0.3.2+) offers "Preuzmi X" in its About window and help menu when the site's version is newer than its own.

## Launch state
`/mixprep` renders "Stranica nije pronađena" (noindex) for everyone except Super Admin until the developer removes that gate on the owner's word. Not in the navbar, sitemap or `seo-meta.ts` yet - add those at launch.
