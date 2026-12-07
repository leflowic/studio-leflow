# MixPrep kit

Paket za razvoj **MixPrep** plugina i stranice **studioleflow.com/mixprep** za Studio LeFlow.
Pročitaj ceo fajl pre prve linije koda. Ovo je jedini izvor uputstava - sajt nemaš i ne treba ti.

## Kako ovo funkcioniše

Sajt Studio LeFlow ima „ograđen prostor“ za MixPrep. Tvoj kod živi **samo** u tri foldera i sa sajtom razgovara **samo** kroz dva fajla koja sajt obezbeđuje:

| Tvoje (ovo menjaš) | Šta je |
|---|---|
| `web/client/src/mixprep/` | stranica `/mixprep` - `MixprepPage.tsx` mora da ima `export default` komponentu |
| `web/server/mixprep/` | API rute, sajt ih kači na `/api/mixprep/*` - `index.ts` izvozi `registerMixprep(router, sdk)` |
| `web/shared/mixprep/` | tvoje tabele u bazi (Drizzle), svako ime počinje sa `mixprep_` |
| `plugin/` | sam plugin (JUCE, VST3) |

| Od sajta (samo koristiš, ne menjaš) | Šta daje |
|---|---|
| `web/server/mixprep-sdk.ts` | `sdk.db`, `sdk.requireUser`, `sdk.requireAdmin`, `sdk.user(req)`, `sdk.rateLimit()`, `sdk.getUserPublic()`, `sdk.license()`, `sdk.logError()`, `sdk.appUrl` |
| `web/client/src/mixprep-bridge.ts` | `useMixprepUser()`, `apiRequest()`, `getAuthToken()`, `queryClient`, `useToast()`, `SEO`, `SIGN_IN_PATH` |
| `web/client/src/components/ui/*` | komponente sajta (Button, Input, Card, Select, Switch, Slider, Status, PanelCard, EmptyState...) |
| `web/client/src/lib/utils.ts` | `cn()` |

Sve ostalo u `web/` (dev server, `main.tsx`, verzije SDK-a i bridge-a) je **zamena za sajt** samo za lokalni rad i ne ide na sajt.

**Granicu proverava skripta** `npm run sandbox`. Isti fajl pokreće i sajt pre nego što primi tvoj kod - ako ne prolazi, kod se ne prima. Ne sme:
- import van tri foldera, osim dozvoljenog (vidi listu u `scripts/mixprep-sandbox.mjs`);
- `process.env`, `eval`, `fs`, `child_process`;
- poziv bilo kog `/api/...` osim `/api/mixprep/*` (na stranici je dozvoljen još samo `/api/user` kroz bridge);
- SQL nad tabelama koje ne počinju sa `mixprep_`, `sql.raw`, foreign key na tabele sajta (korisnik je običan `user_id` integer);
- migracije osim `CREATE TABLE IF NOT EXISTS mixprep_...`, `ALTER TABLE mixprep_... ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS mixprep_... ON mixprep_...`.

Ako ti nešto od sajta treba a nema ga u SDK-u ili bridge-u (npr. slanje emaila, upload fajla, obaveštenje korisniku) - **ne zaobilazi, traži** od vlasnika da se doda u SDK.

## Pokretanje (web)

Potrebno: Node 20+, PostgreSQL (lokalni, tvoj).

```
cd web
copy .env.example .env      # pa upiši svoj DATABASE_URL
npm install
npm run db:push             # tvoje mixprep_ tabele
npm run dev                 # http://localhost:5000
npm run check               # TypeScript
npm run sandbox             # granica - mora "OK" pre predaje
```

Prijava u dev režimu: bilo koje korisničko ime, lozinka `dev`. Ime `admin` je admin studija. Licenca je u dev režimu uvek aktivna 30 dana.

Nove tabele: definiši u `shared/mixprep/schema.ts` **i** dodaj isti `CREATE TABLE IF NOT EXISTS` u `server/mixprep/migrations.ts` (sajt ga izvršava pri svakom startu - to je sigurnosna mreža).

## Pokretanje (plugin)

Potrebno: Windows, Visual Studio 2022 ili 2026 sa C++ alatima, CMake 3.25+, Inno Setup 6 (za instaler).

```
cd plugin
powershell -ExecutionPolicy Bypass -File build.ps1
```

Šablon je ispravan VST3 + Standalone koji se kompajlira: prolazi zvuk bez izmena, ima ekran za prijavu nalogom sa sajta i prikaz licence. Na tome gradiš.
- `MIXPREP_SERVER=http://localhost:5000` (environment varijabla) - plugin onda priča sa tvojim dev serverom umesto sa sajtom.
- `SiteApi` (`src/SiteApi.*`): `login`, `me` (`GET /api/mixprep/me`); tvoje nove rute dodaj tu. Token se čuva šifrovan (Windows DPAPI).
- Mreža **nikad** na audio ili message threadu: `juce::Thread::launch` + `MessageManager::callAsync` (vidi `doLogin()`).
- Na audio threadu (`processBlock`): bez alokacija, lockova i mreže.
- `installer/mixprep.iss`: popuni `AppId` (novi GUID) i tekstove označene sa TODO. `mixprep.ico` je privremeno logo studija.
- `PLUGIN_CODE LfMp` i `BUNDLE_ID com.studioleflow.mixprep` ne menjaj; `PLUGIN_MANUFACTURER_CODE Lflw` je studijski.

## Prijava i licenca

- Plugin se prijavljuje **nalogom sa sajta**: `POST /api/login` `{ username, password, rememberMe: true }` -> `{ ..., token }` (JWT, 7 dana). Zatim `Authorization: Bearer <token>` na svakom zahtevu. Greške su `{ error: "poruka na srpskom" }` - prikaži ih direktno. 401/403 = odjavi korisnika.
- Na serveru: `router.get("/nesto", sdk.requireUser, (req, res) => { const u = sdk.user(req); ... })`.
- Licencu postavlja studio u adminu sajta; ti je čitaš sa `sdk.license(userId)` -> `{ active, until, daysLeft }`.
- Nalozi napravljeni preko Google-a imaju lozinku tek kad je postave u Podešavanjima sajta (kod na email). Neki DAW-ovi ne puštaju tastaturu u plugin prozor - ako ti to smeta, predloži vlasniku prijavu preko browsera.

## Pravila (tvrda - vlasnik ih proverava)

**Tekst**
- Sav tekst za korisnika na **srpskom, latinica**, prijateljski. Plugin: engleski + srpski (`tr("English", "Srpski")` iz `I18n.h`).
- **Sentence case**: „Pokreni analizu“, ne „Pokreni Analizu“. Vlastita imena ostaju (Studio LeFlow, MixPrep, Flowline).
- **Bez em-dash-a (—)**, nigde. Samo obična crtica „-“.
- **Bez cena** na stranici, osim ako vlasnik izričito odobri.
- Ne objašnjavaj kako sistem radi iznutra: bez imena servisa (hosting, email, storage), bez detalja zaštite od zloupotrebe.
- Datumi: `srLatn` iz `date-fns/locale` (nikad `sr` - to je ćirilica), `toLocaleString("sr-Latn")`.
- Greške sa servera: `res.status(N).json({ error: "Srpska poruka" })`, nikad sirov `err.message`. Grešku zabeleži sa `sdk.logError("[MixPrep] ...", err)`.

**Dizajn stranice** (komponente i tema su već u kitu - koristi ih)
- Tamna tema: antracit pozadina, hrast (`primary`, #c9a27a) kao akcenat. Samo tokeni teme (`bg-background`, `bg-card`, `text-muted-foreground`, `border-border`, `text-primary`...), nikad `bg-white`, `text-black`, `zinc-*`, ljubičasta/indigo.
- Fontovi (samo ova tri): `font-display` Clash Display za velike naslove (`.heading-lg`, `.display-md`...), Satoshi za sav ostali tekst, `font-mono` Geist Mono **samo** za brojeve i tehničke podatke (LUFS, dB, BPM, trajanje).
- `Button` iz `ui/button.tsx`: veličina samo preko `size` (`sm` 32, default 40, `lg` 48), varijante `default/secondary/outline/ghost/destructive/link`. Ne menjaj visinu, radius ni senku kroz `className`. Dugme pored polja = ista visina (default).
- Kartice: `rounded-xl` + 1px border, bez senke, bez `backdrop-blur`, bez gradijenata, ništa okruglije od 12px. Ne stavljaj karticu sa borderom u karticu sa borderom.
- Statusi: `<Status tone>` iz `ui/status.tsx` (3 crtice). Nikad obojene tačke, pulsirajući indikatori ili „pilule“.
- Ikone: samo `lucide-react`. Nikad emoji kao ikone.
- Animacija samo kad nosi informaciju (napredak analize, promena stanja, potvrda akcije). Bez dekorativnih waveform-a, fade-in na skrol, marquee.
- Zabranjeni „AI“ šabloni: bedž iznad naslova, gradijent hero, tri iste kartice sa ikonom gore, liste sa kvačicama, izmišljeni utisci, fraze tipa „sve na jednom mestu“ / „profesionalan pristup“, sve centrirano, isti CTA tri puta.
- Svi React hookovi pre bilo kog ranog `return`-a u komponenti.
- Autentifikovani pozivi: `apiRequest()` iz bridge-a (šalje token); `useQuery` sa `queryKey: ["/api/mixprep/..."]` šalje token sam. `fetch` sa `credentials: "include"` **ne šalje** token.
- Preuzimanje fajla koji traži prijavu: `fetch` sa `Authorization` headerom -> blob -> privremeni `<a>`. Nikad `window.open`.
- Mora da izgleda dobro na telefonu.

**Dizajn plugina** (već u šablonu: `LeFlowLookAndFeel`)
- Paleta: bg `#161718`, panel `#1c1e1f`, card `#222426`, hover `#2a2d2f`, border `#323538`, text `#f1efeb`, muted `#a3a19c`, faint `#6f6d69`, oak `#c9a27a`, oakDark `#b58d64`, amber `#f59e0b`, green `#4ade80`, red `#f87171`.
- Fontovi: `fonts::display/ui/medium/bold/mono`. **Geist Mono nema č ć š ž đ** - srpski tekst uvek Satoshi.
- Dugmad: `LeFlowLookAndFeel::setVariant(button, "primary" | "secondary" | "ghost" | "segment")`.
- Instaler: minimalno, samo logo i hrastova crtica (grafika je već u `installer/`), bez waveform-a.

## Odluke koje vlasnik mora da da (pitaj pre nego što kreneš)

1. Šta MixPrep tačno radi - šta plugin, a šta stranica?
2. Licenca: besplatno uz nalog ili plaćena? Proba?
3. Da li stranica prikazuje cenu?
4. Da li plugin šalje audio/fajlove na sajt? (veličine, koliko dugo se čuvaju - za to treba novi deo SDK-a)
5. Treba li studiju pregled u admin panelu? (to dodaje sajt, ne ti - opiši šta treba da se vidi)

## Predaja

1. `npm run check` i `npm run sandbox` prolaze.
2. Stranica proverena na telefonu i desktopu.
3. Pošalji vlasniku **ceo `web/` folder** (bez `node_modules` i `.env`) i `plugin/` (bez build foldera), plus kratko: šta je novo, koje rute, koje tabele, koja pitanja su otvorena.
4. Sajt preuzima samo tri tvoja foldera, proverava ih istom skriptom i tek onda objavljuje. Stranica je do lansiranja vidljiva samo adminu - to uklanjaš iz `MixprepPage.tsx` tek kad vlasnik kaže.

Nikad ne traži i ne čuvaj ključeve, lozinke ili pristup serveru sajta. Ne trebaju ti.
