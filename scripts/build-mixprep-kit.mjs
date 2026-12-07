// Builds the MixPrep kit for the outside developer (2026-12-07): a small workspace with the
// site's look (ui components, theme, fonts) and the sandbox folders, plus a plugin template -
// and nothing else from the site (no other pages, no server code, no secrets, no Flowline
// streaming code). See docs/features/mixprep.md.
//
//   node scripts/build-mixprep-kit.mjs <outDir>
//
// Re-run it to refresh the kit after the site's ui components or the SDK change.
import { cpSync, mkdirSync, readFileSync, writeFileSync, readdirSync, existsSync, rmSync } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const site = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const out = resolve(process.argv[2] ?? join(site, "..", "MixPrep-kit"));
const web = join(out, "web");
const plug = join(out, "plugin");
const S = (...p) => join(site, ...p);
const W = (...p) => join(web, ...p);
const P = (...p) => join(plug, ...p);
const put = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
const copy = (from, to) => { mkdirSync(dirname(to), { recursive: true }); cpSync(from, to, { recursive: true }); };

if (existsSync(web)) rmSync(web, { recursive: true });
if (existsSync(plug)) rmSync(plug, { recursive: true });

// ---------------------------------------------------------------- web: copied from the site
copy(S("client/src/components/flowline/motion.tsx"), W("client/src/components/flowline/motion.tsx"));
for (const f of readdirSync(S("client/src/components/ui"))) {
  if (f === "avatar-with-initials.tsx") continue; // needs site assets
  copy(S("client/src/components/ui", f), W("client/src/components/ui", f));
}
copy(S("client/src/lib/utils.ts"), W("client/src/lib/utils.ts"));
copy(S("client/src/hooks/use-toast.ts"), W("client/src/hooks/use-toast.ts"));
copy(S("client/src/hooks/use-mobile.tsx"), W("client/src/hooks/use-mobile.tsx"));
copy(S("client/src/index.css"), W("client/src/index.css"));
copy(S("client/public/fonts"), W("client/public/fonts"));
copy(S("tailwind.config.ts"), W("tailwind.config.ts"));
copy(S("scripts/mixprep-sandbox.mjs"), W("scripts/mixprep-sandbox.mjs"));
// the sandbox folders themselves (his starting point)
copy(S("client/src/mixprep"), W("client/src/mixprep"));
copy(S("server/mixprep"), W("server/mixprep"));
copy(S("shared/mixprep"), W("shared/mixprep"));

// queryClient without the site's demo mode
put(W("client/src/lib/queryClient.ts"),
  readFileSync(S("client/src/lib/queryClient.ts"), "utf8").split(String.fromCharCode(13)).join("")
    .replace(/import \{ isDemoMode \} from "@\/lib\/demo\/mode";\n/, "")
    .replace(/isDemoMode\(\)/g, "false"));

// the SDK types are the contract: take them verbatim from the site's mixprep-sdk.ts
const sdkSrc = readFileSync(S("server/mixprep-sdk.ts"), "utf8");
const types = sdkSrc.slice(sdkSrc.indexOf("export type MixprepUser"), sdkSrc.indexOf("function licenseOf"));

const pkg = JSON.parse(readFileSync(S("package.json"), "utf8"));
const all = { ...pkg.dependencies, ...pkg.devDependencies };
const pick = names => Object.fromEntries(names.filter(n => all[n]).map(n => [n, all[n]]));
const radix = Object.keys(all).filter(n => n.startsWith("@radix-ui/"));
put(W("package.json"), JSON.stringify({
  name: "mixprep-sandbox",
  private: true,
  type: "module",
  scripts: {
    dev: "tsx --env-file=.env server/dev.ts",
    check: "tsc",
    sandbox: "node scripts/mixprep-sandbox.mjs",
    "db:push": "drizzle-kit push",
  },
  dependencies: pick([
    "react", "react-dom", "@tanstack/react-query", "wouter", "lucide-react", "date-fns", "zod", "clsx",
    "class-variance-authority", "tailwind-merge", ...radix, "vaul", "recharts", "react-resizable-panels",
    "react-hook-form", "react-day-picker", "next-themes", "input-otp", "embla-carousel-react", "cmdk",
    "express", "express-rate-limit", "drizzle-orm", "drizzle-zod", "pg",
    "tailwindcss-animate", "@tailwindcss/typography",
  ]),
  devDependencies: pick([
    "vite", "@vitejs/plugin-react", "tailwindcss", "autoprefixer", "postcss", "typescript", "tsx", "drizzle-kit",
    "@types/react", "@types/react-dom", "@types/express", "@types/node", "@types/pg",
  ]),
}, null, 2) + "\n");

put(W("tsconfig.json"), readFileSync(S("tsconfig.json"), "utf8").replace(/,\s*"drizzle.config.ts"/, ', "drizzle.config.ts"'));
put(W(".env.example"), "DATABASE_URL=postgres://postgres:postgres@localhost:5432/mixprep\n");
put(W(".gitignore"), "node_modules\n.env\ndist\n");
put(W("drizzle.config.ts"), `import { defineConfig } from "drizzle-kit";
export default defineConfig({ schema: "./shared/mixprep/schema.ts", dialect: "postgresql", dbCredentials: { url: process.env.DATABASE_URL! } });
`);
put(W("vite.config.ts"), `import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [tailwindcss(), autoprefixer()] } },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "client", "src"), "@shared": path.resolve(import.meta.dirname, "shared") } },
  root: path.resolve(import.meta.dirname, "client"),
});
`);
put(W("client/index.html"), `<!doctype html>
<html lang="sr" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>MixPrep sandbox</title>
    <link rel="preload" href="/fonts/satoshi-variable.woff2" as="font" type="font/woff2" crossorigin />
    <link rel="preload" href="/fonts/clash-display-variable.woff2" as="font" type="font/woff2" crossorigin />
  </head>
  <body class="bg-background text-foreground">
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`);

// ---------------------------------------------------------------- web: kit-only stand-ins
put(W("client/src/mixprep-bridge.ts"), `// KIT VERSION of the site's client/src/mixprep-bridge.ts - same exports, same behaviour for
// the MixPrep page. On the real site this is wired to the site's own login and SEO.
// Do not edit: it is not copied back to the site.
import { createElement, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";

export { apiRequest, getAuthToken, queryClient } from "@/lib/queryClient";
export { useToast } from "@/hooks/use-toast";
export { Up, Words, useFlowlineMotion as usePageMotion, useParallax, useRelativeParallax } from "@/components/flowline/motion";

/** Mono oak section number ("01") above a marketing section heading. */
export function SectionIndex({ n, className = "" }: { n: number; className?: string }) {
  return createElement("p", { "aria-hidden": "true", className: "font-mono text-xs tracking-[0.2em] text-primary mb-4 " + className }, String(n).padStart(2, "0"));
}

export type MixprepUser = { id: number; username: string; email: string; role: string };

export function useMixprepUser(): { user: MixprepUser | null; isLoading: boolean } {
  const { data, isLoading } = useQuery<MixprepUser | null>({ queryKey: ["/api/user"], queryFn: getQueryFn({ on401: "returnNull" }) });
  return { user: data ?? null, isLoading };
}

/** On the site: the real sign-in page. In the kit: the dev sign-in bar at the top. */
export const SIGN_IN_PATH = "/?prijava";

/** On the site this sets title, description and social tags; here only the tab title. */
export function SEO({ title }: { title?: string; description?: string; noIndex?: boolean; [k: string]: unknown }) {
  useEffect(() => { if (title) document.title = title; }, [title]);
  return null;
}
`);

put(W("client/src/main.tsx"), `// Kit shell: a stand-in for the site's header around the MixPrep page, plus a dev sign-in.
// Not copied to the site.
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { queryClient, setAuthToken, clearAuthToken, apiRequest } from "@/lib/queryClient";
import { useMixprepUser } from "@/mixprep-bridge";
import MixprepPage from "@/mixprep/MixprepPage";
import "./index.css";

function DevBar() {
  const { user } = useMixprepUser();
  const [name, setName] = useState("admin");
  async function signIn() {
    const r = await apiRequest("POST", "/api/login", { username: name, password: "dev" });
    setAuthToken((await r.json()).token);
    queryClient.invalidateQueries();
  }
  return (
    <header className="sticky top-0 z-50 h-16 border-b border-border bg-background">
      <div className="container mx-auto flex h-full items-center gap-3 px-4">
        <span className="font-display text-lg">Studio LeFlow</span>
        <span className="text-xs text-muted-foreground">MixPrep sandbox</span>
        <span className="flex-1" />
        {user ? (
          <>
            <span className="text-sm">{user.username} <span className="text-muted-foreground">({user.role})</span></span>
            <Button variant="outline" size="sm" onClick={() => { clearAuthToken(); queryClient.invalidateQueries(); }}>Odjava</Button>
          </>
        ) : (
          <>
            <Input value={name} onChange={e => setName(e.target.value)} className="w-40" aria-label="Korisničko ime (dev)" />
            <Button size="sm" onClick={signIn}>Prijava (dev)</Button>
          </>
        )}
      </div>
    </header>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <DevBar />
      <main className="min-h-screen"><MixprepPage /></main>
      <Toaster />
    </QueryClientProvider>
  </StrictMode>,
);
`);

put(W("server/db.ts"), `// Kit only: local Postgres (DATABASE_URL in .env). The site passes its own database.
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const db = drizzle(pool);
`);

put(W("server/mixprep-sdk.ts"), `// KIT VERSION of the site's server/mixprep-sdk.ts. The types below are copied verbatim from
// the site - they are the contract. The implementation here is a local stand-in:
// sign in with any username and the password "dev" (username "admin" = studio admin).
// Do not edit: it is not copied back to the site.
import type { Request, RequestHandler } from "express";
import rateLimitLib from "express-rate-limit";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "./db";

${types}
export function devUserFromToken(header: string | undefined): MixprepUser | null {
  const m = /^Bearer dev\\.([\\w.-]{1,40})$/.exec(header ?? "");
  if (!m) return null;
  const username = m[1]!;
  let id = 0;
  for (const ch of username) id = (id * 31 + ch.charCodeAt(0)) % 100000;
  return { id: id + 1, username, email: username + "@example.com", role: username === "admin" ? "admin" : "user" };
}

export function createMixprepSdk(): MixprepSdk {
  const requireUser: RequestHandler = (req, res, next) => {
    const u = devUserFromToken(req.get("authorization"));
    if (!u) return void res.status(401).json({ error: "Niste prijavljeni. Prijavite se ponovo." });
    (req as any).devUser = u;
    next();
  };
  return {
    db: db as NodePgDatabase<any>,
    requireUser,
    requireAdmin: (req, res, next) => requireUser(req, res, () => ((req as any).devUser.role === "admin" ? next() : res.status(403).json({ error: "Nemate pristup." }))),
    user: req => { const u = (req as any).devUser; if (!u) throw new Error("sdk.user() without requireUser"); return u; },
    rateLimit: ({ windowMs, max, message }) => rateLimitLib({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: message ?? "Previše zahteva." } }),
    getUserPublic: async id => ({ id, username: "korisnik" + id, avatarUrl: null }),
    license: async () => ({ active: true, until: new Date(Date.now() + 30 * 86_400_000).toISOString(), daysLeft: 30 }),
    logError: (message, err) => console.error(message, err),
    appUrl: "http://localhost:5000",
  };
}
`);

put(W("server/dev.ts"), `// Kit dev server: the MixPrep API at /api/mixprep (exactly how the site mounts it), a dev
// /api/login + /api/user, and the page through Vite. http://localhost:5000
// Point the plugin at http://localhost:5000 to test it against your own routes.
import express, { Router } from "express";
import { createServer as createVite } from "vite";
import { createMixprepSdk, devUserFromToken } from "./mixprep-sdk";
import { registerMixprep } from "./mixprep";
import { MIXPREP_SQL } from "./mixprep/migrations";
import { pool } from "./db";

const app = express();
app.use(express.json({ limit: "2mb" }));

// same shape as the site's POST /api/login (password is always "dev" here)
app.post("/api/login", (req, res) => {
  const username = String(req.body?.username ?? "").trim();
  if (!/^[\\w.-]{1,40}$/.test(username) || req.body?.password !== "dev") {
    return res.status(401).json({ error: "Pogrešno korisničko ime ili lozinka" });
  }
  const token = "dev." + username;
  res.json({ ...devUserFromToken("Bearer " + token)!, emailVerified: true, token });
});
app.get("/api/user", (req, res) => {
  const u = devUserFromToken(req.get("authorization"));
  return u ? res.json(u) : res.status(401).json({ error: "Niste prijavljeni." });
});

for (const sql of MIXPREP_SQL) await pool.query(sql);
const router = Router();
registerMixprep(router, createMixprepSdk());
app.use("/api/mixprep", router);
app.use("/api", (_req, res) => res.status(404).json({ error: "Ne postoji. MixPrep sme da koristi samo /api/mixprep/*." }));

const vite = await createVite({ server: { middlewareMode: true }, appType: "spa", configFile: "vite.config.ts" });
app.use(vite.middlewares);
app.listen(5000, () => console.log("MixPrep sandbox: http://localhost:5000"));
`);

// ---------------------------------------------------------------- plugin template
for (const f of ["FlowlineLookAndFeel.h", "FlowlineLookAndFeel.cpp", "I18n.h"]) copy(S("plugin/src", f), P("src", f.replace("Flowline", "LeFlow")));
for (const f of ["LeFlowLookAndFeel.h", "LeFlowLookAndFeel.cpp"]) {
  put(P("src", f), readFileSync(P("src", f), "utf8").replace(/FlowlineLookAndFeel/g, "LeFlowLookAndFeel"));
}
copy(S("plugin/fonts"), P("fonts"));
copy(S("plugin/assets"), P("assets"));
copy(S("plugin/installer/art"), P("installer/art"));
for (const f of readdirSync(S("plugin/installer")).filter(f => /^wizard.*\.png$|^SerbianLatin\.isl$|^icon-1024\.png$|^vst3-desktop\.ini$/.test(f))) copy(S("plugin/installer", f), P("installer", f));
copy(S("plugin/installer/flowline.ico"), P("installer/mixprep.ico")); // placeholder: the studio logo icon
put(P("installer/mixprep.iss"), readFileSync(S("plugin/installer/flowline.iss"), "utf8")
  .replace(/LeFlowLive_artefacts/g, "MixPrep_artefacts")
  .replace(/flowline\.ico/g, "mixprep.ico")
  .replace(/studioleflow\.com\/flowline/g, "studioleflow.com/mixprep")
  .replace(/Flowline/g, "MixPrep")
  .replace(/^(sr|en)\.(WelcomeLabel2|FinishedLabel)=.*$/gm, "$1.$2=TODO: [name/ver] - opis MixPrep-a (vidi README)")
  .replace(/^AppId=.*$/m, "AppId={{TODO-NOVI-GUID-ZA-MIXPREP}"));

// the site API, reduced to sign-in + /api/mixprep/me (no Flowline endpoints)
const siteApi = readFileSync(S("plugin/src/SiteApi.cpp"), "utf8").split(String.fromCharCode(13)).join("");
const grab = (start, end) => siteApi.slice(siteApi.indexOf(start), siteApi.indexOf(end));
put(P("src/SiteApi.h"), `#pragma once

#include <juce_core/juce_core.h>
#include "Device.h"

#ifndef MIXPREP_VERSION
 #define MIXPREP_VERSION "0.0.0" // set by CMake from project(VERSION)
#endif

// Talks to studioleflow.com with the user's site account (same login as the site and Flowline):
//   POST /api/login         username/email + password -> JWT (7 days)
//   GET  /api/mixprep/me    account + MixPrep licence
// Add your own /api/mixprep/* calls here. Blocking calls: run them off the message thread.
namespace SiteApi
{
    struct Response
    {
        bool reached = false; // false: no internet / server down
        int status = 0;
        juce::var json;

        bool ok() const { return reached && status >= 200 && status < 300; }
        juce::String errorText() const; // ready for the UI (the site sends Serbian messages)
    };

    Response request (const juce::String& server, const juce::String& method, const juce::String& path,
                      const juce::String& token, const juce::var& body = {});

    Response login (const juce::String& server, const juce::String& username, const juce::String& password);
    Response me (const juce::String& server, const juce::String& token);

    // The login token is kept encrypted for the Windows user (DPAPI), never as plain text.
    juce::String protect (const juce::String& secret);
    juce::String unprotect (const juce::String& stored);
}
`);
put(P("src/SiteApi.cpp"), `#include "SiteApi.h"
#include "I18n.h"

#if JUCE_WINDOWS
 #include <windows.h>
 #include <dpapi.h>
 #pragma comment(lib, "crypt32.lib")
#endif

namespace SiteApi
{
    ${grab("static juce::String baseUrl", "Response login")
      .replace(/X-Flowline-Device/g, "X-MixPrep-Device")
      .replace(/X-Flowline-Version: " << FLOWLINE_VERSION/g, 'X-MixPrep-Version: " << MIXPREP_VERSION')
      .replace(/\s*if \(const auto hw = device::hardware\(\); hw\.isNotEmpty\(\)\)\n\s*headers << "X-Flowline-Hw: " << hw << "\\r\\n";/, "")}Response login (const juce::String& server, const juce::String& username, const juce::String& password)
    {
        auto* body = new juce::DynamicObject();
        body->setProperty ("username", username.trim());
        body->setProperty ("password", password);
        body->setProperty ("rememberMe", true);
        return request (server, "POST", "/api/login", {}, juce::var (body));
    }

    Response me (const juce::String& server, const juce::String& token)
    {
        return request (server, "GET", "/api/mixprep/me", token);
    }

    ${grab("juce::String protect", "\n}\n").replace(/L"Flowline"/, 'L"MixPrep"')}
}
`);
put(P("src/Device.h"), readFileSync(S("plugin/src/Device.h"), "utf8").split(String.fromCharCode(13)).join("")
  .replace(/flowline-device-v1/g, "mixprep-device-v1")
  .replace(/\n    \/\/ Hardware marks[\s\S]*?\n    }\n(?=})/, "\n"));

put(P("src/PluginProcessor.h"), `#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "SiteApi.h"

// MixPrep audio processor - template. Audio passes through untouched; put your analysis here.
// The signed-in account lives here (not in the editor), so it survives closing the window.
class MixPrepProcessor : public juce::AudioProcessor
{
public:
    MixPrepProcessor();

    void prepareToPlay (double, int) override {}
    void releaseResources() override {}
    bool isBusesLayoutSupported (const BusesLayout&) const override;
    void processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "MixPrep"; }
    bool acceptsMidi() const override { return false; }
    bool producesMidi() const override { return false; }
    double getTailLengthSeconds() const override { return 0.0; }
    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram (int) override {}
    const juce::String getProgramName (int) override { return {}; }
    void changeProgramName (int, const juce::String&) override {}
    void getStateInformation (juce::MemoryBlock&) override {}
    void setStateInformation (const void*, int) override {}

    struct Account
    {
        juce::String server { "https://studioleflow.com" }; // MIXPREP_SERVER env var overrides (e.g. http://localhost:5000)
        juce::String token;
        juce::String username;
        bool licenseActive = false;
        juce::String licenseUntil;
    };
    Account& getAccount() { return account; }
    void saveLogin();
    void clearLogin();

private:
    juce::PropertiesFile& settings();
    std::unique_ptr<juce::PropertiesFile> settingsFile;
    Account account;
    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MixPrepProcessor)
};
`);
put(P("src/PluginProcessor.cpp"), `#include "PluginProcessor.h"
#include "PluginEditor.h"

MixPrepProcessor::MixPrepProcessor()
    : AudioProcessor (BusesProperties()
                          .withInput ("Input", juce::AudioChannelSet::stereo(), true)
                          .withOutput ("Output", juce::AudioChannelSet::stereo(), true))
{
    if (const auto s = juce::SystemStats::getEnvironmentVariable ("MIXPREP_SERVER", {}); s.isNotEmpty())
        account.server = s;
    account.token = SiteApi::unprotect (settings().getValue ("token"));
    account.username = settings().getValue ("username");
}

juce::PropertiesFile& MixPrepProcessor::settings()
{
    if (settingsFile == nullptr)
    {
        juce::PropertiesFile::Options o;
        o.applicationName = "MixPrep";
        o.folderName = "Studio LeFlow";
        o.filenameSuffix = ".settings";
        o.osxLibrarySubFolder = "Application Support";
        settingsFile = std::make_unique<juce::PropertiesFile> (o);
    }
    return *settingsFile;
}

void MixPrepProcessor::saveLogin()
{
    settings().setValue ("token", SiteApi::protect (account.token));
    settings().setValue ("username", account.username);
    settings().saveIfNeeded();
}

void MixPrepProcessor::clearLogin()
{
    account.token.clear();
    account.licenseActive = false;
    account.licenseUntil.clear();
    settings().removeValue ("token");
    settings().saveIfNeeded();
}

bool MixPrepProcessor::isBusesLayoutSupported (const BusesLayout& layouts) const
{
    return layouts.getMainOutputChannelSet() == juce::AudioChannelSet::stereo()
        && layouts.getMainInputChannelSet() == layouts.getMainOutputChannelSet();
}

void MixPrepProcessor::processBlock (juce::AudioBuffer<float>&, juce::MidiBuffer&)
{
    juce::ScopedNoDenormals noDenormals;
    // pass-through: analyse here (never allocate, lock or touch the network on the audio thread)
}

juce::AudioProcessorEditor* MixPrepProcessor::createEditor() { return new MixPrepEditor (*this); }

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter() { return new MixPrepProcessor(); }
`);
put(P("src/PluginEditor.h"), `#pragma once

#include <juce_audio_processors/juce_audio_processors.h>
#include "PluginProcessor.h"
#include "LeFlowLookAndFeel.h"

// Template editor: sign-in screen with the site account, then the signed-in screen.
// Same pattern as Flowline: network on a background thread, results back with callAsync.
class MixPrepEditor : public juce::AudioProcessorEditor
{
public:
    explicit MixPrepEditor (MixPrepProcessor&);
    ~MixPrepEditor() override;

    void paint (juce::Graphics&) override;
    void resized() override;

private:
    void showScreen();
    void doLogin();
    void fetchAccount();

    MixPrepProcessor& processor;
    LeFlowLookAndFeel lookAndFeel;

    juce::Label intro, userCaption, passCaption, message, accountLabel, licenseLabel;
    juce::TextEditor userEditor, passEditor;
    juce::TextButton loginButton, logoutButton;
    juce::HyperlinkButton registerLink;
    bool busy = false;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR (MixPrepEditor)
};
`);
put(P("src/PluginEditor.cpp"), `#include "PluginEditor.h"
#include "I18n.h"

namespace
{
    constexpr int W = 720, H = 520;

    void styleLabel (juce::Label& l, juce::Font f, juce::Colour c, juce::Justification j = juce::Justification::centredLeft)
    {
        l.setFont (f);
        l.setColour (juce::Label::textColourId, c);
        l.setJustificationType (j);
        l.setBorderSize ({});
    }

    void styleEditor (juce::TextEditor& e)
    {
        e.setFont (fonts::ui (15.0f));
        e.setIndents (12, 0);
        e.setColour (juce::TextEditor::backgroundColourId, juce::Colours::transparentBlack);
        e.setColour (juce::TextEditor::outlineColourId, juce::Colours::transparentBlack);
        e.setColour (juce::TextEditor::focusedOutlineColourId, juce::Colours::transparentBlack);
        e.setJustification (juce::Justification::centredLeft);
    }
}

MixPrepEditor::MixPrepEditor (MixPrepProcessor& p) : AudioProcessorEditor (p), processor (p)
{
    setLookAndFeel (&lookAndFeel);

    styleLabel (intro, fonts::ui (15.0f), palette::muted, juce::Justification::centred);
    styleLabel (userCaption, fonts::medium (13.0f), palette::muted);
    styleLabel (passCaption, fonts::medium (13.0f), palette::muted);
    styleLabel (message, fonts::ui (13.5f), palette::red, juce::Justification::centred);
    styleLabel (accountLabel, fonts::medium (14.0f), palette::text, juce::Justification::centredRight);
    styleLabel (licenseLabel, fonts::ui (13.0f), palette::muted);
    styleEditor (userEditor);
    styleEditor (passEditor);
    passEditor.setPasswordCharacter ((juce::juce_wchar) 0x2022);
    userEditor.setText (processor.getAccount().username, false);
    userEditor.onReturnKey = [this] { passEditor.grabKeyboardFocus(); };
    passEditor.onReturnKey = [this] { doLogin(); };

    intro.setText (tr ("Sign in with your studioleflow.com account.", "Prijavite se nalogom sa sajta studioleflow.com."), juce::dontSendNotification);
    userCaption.setText (tr ("Email or username", "Email ili korisničko ime"), juce::dontSendNotification);
    passCaption.setText (tr ("Password", "Lozinka"), juce::dontSendNotification);
    LeFlowLookAndFeel::setVariant (loginButton, "primary");
    loginButton.setButtonText (tr ("Sign in", "Prijavi se"));
    loginButton.onClick = [this] { doLogin(); };
    LeFlowLookAndFeel::setVariant (logoutButton, "ghost");
    logoutButton.setButtonText (tr ("Sign out", "Odjava"));
    logoutButton.onClick = [this] { processor.clearLogin(); showScreen(); };
    registerLink.setButtonText (tr ("No account? Create one on the site", "Nemate nalog? Napravite ga na sajtu"));
    registerLink.setURL (juce::URL (processor.getAccount().server + "/registracija"));
    registerLink.setFont (fonts::medium (13.5f), false, juce::Justification::centred);

    for (auto* c : std::initializer_list<juce::Component*> { &intro, &userCaption, &passCaption, &userEditor, &passEditor,
                                                            &loginButton, &message, &registerLink, &accountLabel, &licenseLabel, &logoutButton })
        addChildComponent (c);

    setSize (W, H);
    showScreen();
    if (processor.getAccount().token.isNotEmpty())
        fetchAccount();
}

MixPrepEditor::~MixPrepEditor() { setLookAndFeel (nullptr); }

void MixPrepEditor::showScreen()
{
    const bool in = processor.getAccount().token.isNotEmpty();
    for (auto* c : std::initializer_list<juce::Component*> { &intro, &userCaption, &passCaption, &userEditor, &passEditor, &loginButton, &message, &registerLink })
        c->setVisible (! in);
    for (auto* c : std::initializer_list<juce::Component*> { &accountLabel, &licenseLabel, &logoutButton })
        c->setVisible (in);
    const auto& acc = processor.getAccount();
    accountLabel.setText (acc.username, juce::dontSendNotification);
    licenseLabel.setText (acc.licenseActive ? tr ("Licence active", "Licenca je aktivna") + (acc.licenseUntil.isNotEmpty() ? " - " + acc.licenseUntil.substring (0, 10) : juce::String())
                                            : tr ("No active MixPrep licence.", "Nema aktivne MixPrep licence."),
                          juce::dontSendNotification);
    repaint();
}

void MixPrepEditor::doLogin()
{
    if (busy)
        return;
    const auto user = userEditor.getText().trim();
    const auto pass = passEditor.getText();
    if (user.isEmpty() || pass.isEmpty())
    {
        message.setText (tr ("Enter your email or username and password.", "Unesite email ili korisničko ime i lozinku."), juce::dontSendNotification);
        return;
    }
    busy = true;
    loginButton.setEnabled (false);
    message.setText ({}, juce::dontSendNotification);
    const auto server = processor.getAccount().server;
    juce::Component::SafePointer<MixPrepEditor> safe (this);
    juce::Thread::launch ([safe, server, user, pass]
    {
        auto login = SiteApi::login (server, user, pass);
        SiteApi::Response me;
        juce::String token;
        if (login.ok())
        {
            token = login.json["token"].toString();
            me = SiteApi::me (server, token);
        }
        juce::MessageManager::callAsync ([safe, login, me, token]
        {
            if (safe == nullptr)
                return;
            auto& ed = *safe;
            ed.busy = false;
            ed.loginButton.setEnabled (true);
            if (! login.ok() || token.isEmpty()) { ed.message.setText (login.errorText(), juce::dontSendNotification); return; }
            if (! me.ok()) { ed.message.setText (me.errorText(), juce::dontSendNotification); return; }
            auto& acc = ed.processor.getAccount();
            acc.token = token;
            acc.username = me.json["username"].toString();
            acc.licenseActive = (bool) me.json["license"]["active"];
            acc.licenseUntil = me.json["license"]["until"].toString();
            ed.processor.saveLogin();
            ed.passEditor.clear();
            ed.showScreen();
        });
    });
}

void MixPrepEditor::fetchAccount()
{
    const auto server = processor.getAccount().server;
    const auto token = processor.getAccount().token;
    juce::Component::SafePointer<MixPrepEditor> safe (this);
    juce::Thread::launch ([safe, server, token]
    {
        auto me = SiteApi::me (server, token);
        juce::MessageManager::callAsync ([safe, me]
        {
            if (safe == nullptr)
                return;
            auto& ed = *safe;
            if (me.reached && (me.status == 401 || me.status == 403)) { ed.processor.clearLogin(); ed.message.setText (me.errorText(), juce::dontSendNotification); ed.showScreen(); return; }
            if (! me.ok())
                return; // offline: keep the last state
            auto& acc = ed.processor.getAccount();
            acc.username = me.json["username"].toString();
            acc.licenseActive = (bool) me.json["license"]["active"];
            acc.licenseUntil = me.json["license"]["until"].toString();
            ed.showScreen();
        });
    });
}

void MixPrepEditor::paint (juce::Graphics& g)
{
    g.fillAll (palette::bg);
    g.setColour (palette::text);
    g.setFont (fonts::display (22.0f));
    g.drawText ("MixPrep", 28, 20, 300, 32, juce::Justification::centredLeft);
    g.setColour (palette::border);
    g.drawHorizontalLine (72, 0.0f, (float) W);
    if (passEditor.isVisible())
        for (auto* e : { &userEditor, &passEditor })
        {
            g.setColour (palette::panel);
            g.fillRoundedRectangle (e->getBounds().toFloat(), 8.0f);
            g.setColour (palette::border);
            g.drawRoundedRectangle (e->getBounds().toFloat().reduced (0.5f), 8.0f, 1.0f);
        }
}

void MixPrepEditor::resized()
{
    const int cw = 360, cx = (W - cw) / 2;
    intro.setBounds (cx - 30, 130, cw + 60, 30);
    userCaption.setBounds (cx, 180, cw, 18);
    userEditor.setBounds (cx, 202, cw, 44);
    passCaption.setBounds (cx, 258, cw, 18);
    passEditor.setBounds (cx, 280, cw, 44);
    loginButton.setBounds (cx, 344, cw, 46);
    message.setBounds (cx - 30, 400, cw + 60, 22);
    registerLink.setBounds (cx, 430, cw, 24);

    accountLabel.setBounds (W - 28 - 84 - 12 - 260, 26, 260, 20);
    logoutButton.setBounds (W - 28 - 84, 21, 84, 30);
    licenseLabel.setBounds (28, 96, W - 56, 20);
}
`);
put(P("CMakeLists.txt"), `cmake_minimum_required(VERSION 3.25)

# Static MSVC runtime: the .vst3 has no runtime DLL dependencies on the studio machine.
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

# The one version number (plugin, MIXPREP_VERSION sent to the site, installer).
project(MixPrep VERSION 0.1.0 LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

include(FetchContent)
FetchContent_Declare(juce GIT_REPOSITORY https://github.com/juce-framework/JUCE.git GIT_TAG 8.0.15 GIT_SHALLOW TRUE)
FetchContent_MakeAvailable(juce)

juce_add_plugin(MixPrep
  COMPANY_NAME "Studio LeFlow"
  COMPANY_WEBSITE "https://studioleflow.com"
  COMPANY_COPYRIGHT "Copyright (c) 2026 Studio LeFlow"
  VERSION \${PROJECT_VERSION}
  DESCRIPTION "MixPrep"
  ICON_BIG installer/icon-1024.png
  PLUGIN_MANUFACTURER_CODE Lflw   # Studio LeFlow's code, keep it
  PLUGIN_CODE LfMp                # unique per plugin (Flowline is LfLv)
  FORMATS VST3 Standalone
  PRODUCT_NAME "MixPrep"
  BUNDLE_ID com.studioleflow.mixprep
  IS_SYNTH FALSE
  NEEDS_MIDI_INPUT FALSE
  NEEDS_MIDI_OUTPUT FALSE
  IS_MIDI_EFFECT FALSE
  VST3_CATEGORIES Fx Analyzer
  COPY_PLUGIN_AFTER_BUILD FALSE
)

target_sources(MixPrep PRIVATE
  src/PluginProcessor.cpp
  src/PluginEditor.cpp
  src/SiteApi.cpp
  src/LeFlowLookAndFeel.cpp
)

target_compile_definitions(MixPrep PUBLIC
  JUCE_WEB_BROWSER=0
  JUCE_USE_CURL=0
  JUCE_VST3_CAN_REPLACE_VST2=0
  "MIXPREP_VERSION=\\"\${PROJECT_VERSION}\\""
)

# Fonts (the site's: Clash Display, Satoshi, Geist Mono) and the logo
juce_add_binary_data(MixPrepAssets SOURCES
  fonts/ClashDisplay-Semibold.ttf
  fonts/Satoshi-Regular.ttf
  fonts/Satoshi-Medium.ttf
  fonts/Satoshi-Bold.ttf
  fonts/GeistMono-Regular.ttf
  assets/logo-white.png)

target_link_libraries(MixPrep
  PRIVATE
    MixPrepAssets
    juce::juce_audio_utils
    juce::juce_cryptography
  PUBLIC
    juce::juce_recommended_config_flags
    juce::juce_recommended_lto_flags
    juce::juce_recommended_warning_flags
)

if(MSVC)
  target_compile_options(MixPrep PRIVATE /utf-8) # Serbian text in sources
endif()
`);
put(P("build.ps1"), `# MixPrep - one command: plugin build + installer.
#   powershell -ExecutionPolicy Bypass -File build.ps1
# Build files go to C:\\mpbuild (outside OneDrive/Dropbox: hundreds of MB).
$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$build = "C:\\mpbuild\\plugin"

$vswhere = "\${env:ProgramFiles(x86)}\\Microsoft Visual Studio\\Installer\\vswhere.exe"
$vs = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (-not $vs) { throw "Visual Studio sa C++ alatima nije pronađen." }
$vsMajor = (& $vswhere -latest -products * -property catalog_productLineVersion)
$generator = switch ($vsMajor) { "2026" { "Visual Studio 18 2026" } default { "Visual Studio 17 2022" } }
$iscc = @("$env:LOCALAPPDATA\\Programs\\Inno Setup 6\\ISCC.exe", "\${env:ProgramFiles(x86)}\\Inno Setup 6\\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1

cmake -S $root -B $build -G $generator -A x64
if ($LASTEXITCODE -ne 0) { throw "CMake konfiguracija nije uspela" }
foreach ($t in "MixPrep_VST3", "MixPrep_Standalone") {
    cmake --build $build --config Release --target $t --parallel
    if ($LASTEXITCODE -ne 0) { throw "Build $t nije uspeo" }
}
if ($iscc) {
    $version = [regex]::Match((Get-Content "$root\\CMakeLists.txt" -Raw), 'project\\(MixPrep VERSION ([0-9.]+)').Groups[1].Value
    & $iscc "/DBuildDir=$build\\MixPrep_artefacts\\Release" "/DAppVersion=$version" "$root\\installer\\mixprep.iss"
} else { Write-Host "Inno Setup 6 nije instaliran - preskačem instaler." }
`);

copy(S("docs/features/mixprep-kit-README.md"), join(out, "README.md"));
console.log("MixPrep kit: " + out);
