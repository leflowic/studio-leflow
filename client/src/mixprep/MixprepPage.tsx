// studioleflow.com/mixprep - MixPrep product page.
// Allowed imports: react, @tanstack/react-query, wouter, lucide-react, date-fns, zod, clsx,
// "@/components/ui/*", "@/lib/utils", "@/mixprep-bridge", and files inside client/src/mixprep.
//
// Same look as /flowline (owner, 2026-12-07): numbered sections, hairline lists, masked
// heading reveals and image wipes from the bridge's page motion (runs once, off with
// reduced motion). Screenshots are real captures of the program - retake them when the UI changes.
//
// Until MixPrep launches only the studio admin sees it, everyone else gets "not found".
import { useRef, type CSSProperties } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Link } from "wouter";
import { ArrowRight, Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { SEO, SIGN_IN_PATH, SectionIndex, Up, Words, useMixprepUser, usePageMotion, useParallax } from "@/mixprep-bridge";
import alignImage from "./poravnanje.webp";
import organiseImage from "./organizacija.webp";

// Installer, served from client/public/downloads (same name every version, so links keep working).
// Shown to visitors with an active licence; the program itself checks the licence too.
const DOWNLOAD_URL: string = "/downloads/MixPrep-Setup.exe";
const DOWNLOAD_VERSION = "0.1.1";
const DOWNLOAD_MB = "4,7";

type Me = { license: { active: boolean; until: string | null } };

const d = (ms: number) => ({ "--d": `${ms}ms` }) as CSSProperties;

const PROBLEMS_MAIN = [
  {
    tag: "Haos u fajlovima",
    t: "Trideset fajlova, a nijedno ime ne kaže šta je na njemu.",
    d: "„Audio 07“, „Track 12 final2“, „mic2“. MixPrep po imenu prepozna šta je na kojoj traci, imenuje fajlove i složi ih u grupe: bubnjevi, bas, klavijature, vokali. Gde nije siguran, ostavi odluku vama.",
  },
  {
    tag: "Faza",
    t: "Dva mikrofona na istom bubnju, a udarac zvuči slabo.",
    d: "Zvuk do drugog mikrofona stigne malo kasnije i deo udarca se poništi. MixPrep izmeri razliku, pomeri drugi mikrofon i po potrebi mu obrne polaritet, pre nego što uopšte otvorite miks.",
  },
];

const PROBLEMS = [
  { t: "Tišina i duplikati zauzimaju mesto.", d: "Prazne trake i duple fajlove predloži da izostavite, pa u projekat ulazi samo ono što svira." },
  { t: "Nivoi su svuda po skali.", d: "Svaka traka dobije gain tako da vrh dođe na -6 dBFS. Mikrofoni iste grupe dobiju isti gain, pa odnos među njima ostaje." },
  { t: "Ne želite da program nešto pokvari.", d: "Originalni snimci ostaju netaknuti. Svaku izmenu čujete pre i posle, i možete da je isključite." },
];

const STEPS = [
  { t: "Uvezete folder ili ZIP", d: "MixPrep pročita sve WAV fajlove i po imenu prepozna šta je na kojoj traci. Tišinu i duple fajlove predloži da izostavite." },
  { t: "Poslušate predloge", d: "Svaku izmenu čujete odmah, pre i posle, na istom mestu u pesmi. Ako vam ne odgovara, promenite je ili isključite." },
  { t: "Otvorite projekat", d: "Dobijate numerisane WAV fajlove i REAPER projekat. Originalni snimci ostaju netaknuti." },
];

const ALIGN = [
  "Meri razliku između mikrofona do jednog uzorka",
  "Obrne polaritet kad je drugi mikrofon okrenut naopako",
  "Pomak vidite u uzorcima i milisekundama, i možete da ga promenite",
  "Kad nije siguran u procenu, ne dira ništa",
];

const TOOLS = [
  { t: "Original i pripremljeno", d: "Jednim klikom prelazite sa jednog na drugo, na istom mestu u pesmi." },
  { t: "Traka, grupa ili sesija", d: "Slušajte jednu traku, celu grupu ili sve zajedno, uz solo i mute za svaku traku." },
  { t: "Ista glasnoća", d: "Uključite i obe verzije se puštaju jednako glasno, pa poredite zvuk, a ne jačinu." },
  { t: "Sesija se čuva", d: "Zatvorite program i nastavite tamo gde ste stali." },
  { t: "Izvoz za svaki DAW", d: "Numerisani WAV fajlovi iste dužine, REAPER projekat i izveštaj o svakoj izmeni." },
  { t: "Radi bez interneta", d: "Do 14 dana. Posle toga se jednom poveže i proveri licencu." },
];

const INCLUDES = [
  "Sve što program radi, bez ograničenja",
  "Licenca na vašem nalogu na studioleflow.com",
  "Prebacivanje na drugi računar iz programa, jednom u 7 dana",
  "Srpski i engleski",
];

const SPECS = [
  ["Sistem", "Windows 10 i 11, 64-bit"],
  ["Ulaz", "WAV, 16 i 24 bita, mono i stereo"],
  ["Izlaz", "WAV, 24 bita, i REAPER projekat"],
  ["Jezik", "Srpski i engleski"],
  ["Nalog", "Nalog na studioleflow.com sa MixPrep licencom"],
];

const QUESTIONS = [
  ["Da li se moji snimci negde šalju?", "Ne. Sva obrada je na vašem računaru, a snimci ga ne napuštaju."],
  ["Na koliko računara mogu da ga koristim?", "Licenca važi za jedan računar. Kad pređete na drugi, prebacite je iz samog programa, najviše jednom u sedam dana."],
  ["Da li radi bez interneta?", "Da, do 14 dana. Posle toga je potrebno da se MixPrep jednom poveže i proveri licencu."],
  ["Koristim drugi DAW, ne REAPER. Da li mi MixPrep znači?", "Izvezeni WAV fajlovi su iste dužine i počinju od iste tačke, pa ih možete prevući u bilo koji program."],
  ["Šta biva sa sesijama kad licenca istekne?", "Sesije i sve što ste izvezli ostaju na vašem računaru. Kad obnovite licencu, nastavljate gde ste stali."],
];

function Cta() {
  return (
    <Link href="/kontakt">
      <Button size="lg" rollTo="Odgovor u 24h" data-testid="button-mixprep-request">
        Zatražite licencu
        <ArrowRight className="ml-2 w-5 h-5" />
      </Button>
    </Link>
  );
}

/** The visitor's own licence: status, sign-in or download. */
function LicenceState({ signedIn }: { signedIn: boolean }) {
  const { data, isError } = useQuery<Me>({ queryKey: ["/api/mixprep/me"], enabled: signedIn });
  const active = data?.license?.active ?? false;
  return (
    <div className="rounded-xl border border-border/70 bg-card p-6 md:p-7">
      <p className="text-sm text-muted-foreground">Vaša licenca</p>
      <div className="mt-4">
        {!signedIn && <p className="text-muted-foreground">Prijavite se da vidite stanje licence.</p>}
        {signedIn && isError && <p className="text-sm text-muted-foreground">Stanje licence trenutno ne može da se učita. Osvežite stranicu.</p>}
        {signedIn && data && (
          <Status tone={active ? "positive" : "neutral"} className="text-sm">
            {!active
              ? "Nemate aktivnu licencu"
              : data.license.until
                ? `Aktivna do ${format(new Date(data.license.until), "d. M. yyyy.")}`
                : "Aktivna"}
          </Status>
        )}
      </div>
      <div className="mt-6 border-t border-border/70 pt-6 space-y-3">
        {!signedIn && <Button asChild variant="outline" className="w-full"><a href={SIGN_IN_PATH}>Prijavite se</a></Button>}
        {signedIn && !active && data && <p className="text-sm text-muted-foreground">Licenca se vezuje za vaš nalog na sajtu. Javite nam se i uključujemo je.</p>}
        {active && DOWNLOAD_URL && (
          <>
            <Button asChild className="w-full"><a href={DOWNLOAD_URL} download data-testid="button-mixprep-download"><Download className="w-4 h-4" />Preuzmite za Windows</a></Button>
            <p className="text-sm text-muted-foreground">
              <span className="font-mono">{DOWNLOAD_VERSION}</span> · Windows · <span className="font-mono">{DOWNLOAD_MB} MB</span>. Prijavite se u programu istim nalogom.
            </p>
          </>
        )}
        {active && !DOWNLOAD_URL && <p className="text-sm text-muted-foreground">Preuzimanje će se pojaviti ovde.</p>}
      </div>
    </div>
  );
}

function MixprepContent({ signedIn }: { signedIn: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const floatRef = useRef<HTMLDivElement>(null);
  usePageMotion(rootRef);
  useParallax(floatRef);

  return (
    <div ref={rootRef}>
      {/* hero */}
      <section className="px-4 md:px-6 pt-12 md:pt-16 pb-24 md:pb-32">
        <div data-reveal className="max-w-6xl mx-auto grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-12 lg:gap-16 items-center">
          <div>
            <Up as="p" className="font-display text-2xl font-semibold tracking-tight text-primary">MixPrep</Up>
            <Words as="h1" text="Sređeni snimci pre prvog fejdera." className="display-lg mt-4" delay={120} />
            <Up as="p" delay={520} className="mt-6 text-lg text-muted-foreground leading-relaxed max-w-xl">
              Dobili ste trideset fajlova sa imenima kao „Audio 07“? MixPrep ih imenuje i grupiše, poravna mikrofone i podesi nivoe. Vi odlučujete šta ostaje.
            </Up>
            <Up delay={680} className="mt-9 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-6 gap-y-4">
              <Cta />
              <a href="#kako" className="link-sweep text-sm font-medium w-fit whitespace-nowrap">Kako radi</a>
              <a href="#licenca" className="link-sweep text-sm font-medium w-fit whitespace-nowrap">Licenca</a>
            </Up>
            <Up as="p" delay={820} className="mt-8 font-mono text-xs text-muted-foreground">Windows 10 / 11 · WAV 16 / 24 bit · WAV + REAPER</Up>
          </div>

          <div className="relative lg:pb-14">
            <div className="fl-clip rounded-xl" style={d(200)}>
              <img
                src={organiseImage}
                width={2480}
                height={1560}
                alt="MixPrep sa spiskom prepoznatih traka, grupisanih po instrumentima"
                className="w-full h-auto rounded-xl border border-border/70"
                fetchPriority="high"
              />
            </div>
            <div ref={floatRef} className="hidden md:block absolute -bottom-10 -left-8 lg:-left-12 w-[46%] will-change-transform">
              <Up delay={900}>
                <img
                  src={alignImage}
                  width={1392}
                  height={894}
                  loading="lazy"
                  alt="Talasi dva mikrofona bas bubnja posle poravnanja"
                  className="w-full h-auto rounded-xl border border-border bg-background"
                />
              </Up>
            </div>
          </div>
        </div>
      </section>

      {/* 01 problems */}
      <section className="border-t border-border/60 px-4 md:px-6 py-20 md:py-28" aria-labelledby="mixprep-problems-title">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={1} /></Up>
          <Words as="h2" id="mixprep-problems-title" className="heading-md max-w-2xl" text="Koje probleme rešava MixPrep?" />
          <ol data-reveal className="fl-draw mt-12 grid md:grid-cols-2 md:divide-x divide-border/70 border-y border-border/70">
            {PROBLEMS_MAIN.map((p, i) => (
              <li key={p.t} style={d(200 + i * 140)} className="fl-up py-8 md:py-10 md:px-10 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <div className="flex items-baseline gap-3">
                  <span className="font-mono text-sm text-primary">{String(i + 1).padStart(2, "0")}</span>
                  <span className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{p.tag}</span>
                </div>
                <h3 className="heading-sm mt-4">{p.t}</h3>
                <p className="mt-4 text-muted-foreground leading-relaxed md:text-lg">{p.d}</p>
              </li>
            ))}
          </ol>
          <ol data-reveal start={3} className="grid md:grid-cols-3 md:divide-x divide-border/70 border-b border-border/70">
            {PROBLEMS.map((p, i) => (
              <li key={p.t} style={d(i * 120)} className="fl-up py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <span className="font-mono text-sm text-primary">{String(i + 3).padStart(2, "0")}</span>
                <h3 className="mt-3 text-lg font-semibold">{p.t}</h3>
                <p className="mt-2 text-muted-foreground leading-relaxed">{p.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 02 how it works */}
      <section id="kako" className="scroll-mt-24 border-t border-border/60 px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={2} /></Up>
          <Words as="h2" className="heading-md max-w-2xl" text="Tri koraka do sesije spremne za miks" />
          <ol data-reveal className="fl-seq mt-12 grid md:grid-cols-3 md:divide-x divide-border/70 border-y border-border/70">
            {STEPS.map((s, i) => (
              <li key={s.t} style={d(250 + i * 480)} className="fl-up py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <span className="fl-num font-mono text-sm text-primary">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-3 text-lg font-semibold">{s.t}</h3>
                <p className="mt-2 text-muted-foreground leading-relaxed">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 03 alignment */}
      <section className="px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-12 lg:gap-20 items-center">
          <div>
            <Up><SectionIndex n={3} /></Up>
            <Words as="h2" className="heading-md" text="Dva mikrofona, jedan udarac" />
            <Up as="p" delay={300} className="mt-4 text-lg text-muted-foreground leading-relaxed">
              Kad su na bas bubnju dva mikrofona, zvuk do drugog stigne malo kasnije i udarac izgubi snagu. MixPrep izmeri razliku i vrati udarac na mesto.
            </Up>
            <ul data-reveal className="fl-draw mt-8 border-t border-border/70 divide-y divide-border/70">
              {ALIGN.map((line, i) => (
                <li key={line} style={d(150 + i * 90)} className="fl-up py-4 flex items-baseline gap-4">
                  <span aria-hidden className="h-px w-4 shrink-0 translate-y-[-0.25em] bg-primary" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <div data-reveal>
            <div className="fl-clip rounded-xl" style={d(150)}>
              <img
                src={alignImage}
                width={1392}
                height={894}
                loading="lazy"
                alt="Talasi dva mikrofona bas bubnja posle poravnanja, sa pomakom i obrnutim polaritetom"
                className="w-full h-auto rounded-xl border border-border/70"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 04 listening and export */}
      <section className="bg-muted/30 px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={4} /></Up>
          <Words as="h2" className="heading-md" text="Čujete pre nego što prihvatite" />
          <Up as="p" delay={300} className="mt-4 text-lg text-muted-foreground max-w-2xl">Svaki predlog možete da poslušate, promenite ili isključite. Ništa se ne primenjuje bez vas.</Up>
          <div className="mt-12 grid lg:grid-cols-2 gap-x-16">
            {[TOOLS.slice(0, 3), TOOLS.slice(3)].map((col, c) => (
              <ul key={c} data-reveal className="fl-draw divide-y divide-border/70 border-t border-border/70 lg:border-b" style={d(c * 150)}>
                {col.map((item, i) => (
                  <li key={item.t} style={d(c * 150 + 150 + i * 110)} className="fl-up py-6 grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:gap-6">
                    <h3 className="font-semibold">{item.t}</h3>
                    <p className="text-muted-foreground leading-relaxed">{item.d}</p>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </section>

      {/* 05 licence */}
      <section id="licenca" className="scroll-mt-24 px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={5} /></Up>
          <Words as="h2" className="heading-md max-w-3xl" text="Jedna licenca, jedan računar." />
          <div className="mt-12 grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 lg:gap-20 items-start">
            <div>
              <div className="flex items-end gap-3">
                <span className="font-display font-semibold tracking-tight leading-none text-[5.5rem] md:text-[7.5rem]">
                  <span className="font-mono">15</span> €
                </span>
                <span className="mb-3 md:mb-5 text-lg text-muted-foreground">/ mesec</span>
              </div>
              <ul data-reveal className="fl-draw mt-10 border-t border-border/70 divide-y divide-border/70 max-w-lg">
                {INCLUDES.map((line, i) => (
                  <li key={line} style={d(150 + i * 80)} className="fl-up py-3.5 flex items-baseline gap-4">
                    <span aria-hidden className="h-px w-4 shrink-0 translate-y-[-0.25em] bg-primary" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-10"><Cta /></div>
              <p className="mt-4 text-sm text-muted-foreground max-w-md">Pošaljite upit: u roku od 24h dobijate podatke za uplatu i uključujemo vam licencu.</p>
            </div>
            <Up delay={300}>
              <LicenceState signedIn={signedIn} />
            </Up>
          </div>
        </div>
      </section>

      {/* 06 requirements + 07 questions */}
      <section className="bg-muted/30 px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-16">
          <div data-reveal>
            <Up><SectionIndex n={6} /></Up>
            <Words as="h2" className="heading-sm" text="Šta vam treba" />
            <dl data-reveal className="fl-draw mt-8 border-t border-border/70 divide-y divide-border/70">
              {SPECS.map(([k, v], i) => (
                <div key={k} style={d(150 + i * 70)} className="fl-up py-4 grid grid-cols-[minmax(0,2fr)_minmax(0,5fr)] gap-4">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div data-reveal>
            <Up><SectionIndex n={7} /></Up>
            <Words as="h2" className="heading-sm" text="Pitanja" />
            <dl data-reveal className="fl-draw mt-8 border-t border-border/70 divide-y divide-border/70">
              {QUESTIONS.map(([q, a], i) => (
                <div key={q} style={d(150 + i * 70)} className="fl-up py-5">
                  <dt className="font-semibold">{q}</dt>
                  <dd className="mt-2 text-muted-foreground leading-relaxed">{a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* closing CTA */}
      <section data-reveal className="px-4 md:px-6 py-24 md:py-32 text-center">
        <Words as="h2" className="heading-lg" text="Manje sređivanja, više miksanja." />
        <Up as="p" delay={350} className="mt-4 text-lg text-muted-foreground">Licencu uključujemo na vašem nalogu, u roku od 24h.</Up>
        <Up delay={500} className="mt-9 flex justify-center"><Cta /></Up>
      </section>
    </div>
  );
}

export default function MixprepPage() {
  const { user, isLoading } = useMixprepUser();
  if (isLoading) return <div className="min-h-[60vh]" data-route-loading />;
  if (user?.role !== "admin") {
    return (
      <div className="container mx-auto px-4 py-24 text-center">
        <SEO title="Stranica nije pronađena - Studio LeFlow" description="" noIndex={true} />
        <h1 className="heading-lg">Stranica nije pronađena</h1>
      </div>
    );
  }
  return (
    <>
      <SEO
        title="MixPrep - priprema snimaka za miks | Studio LeFlow"
        description="MixPrep snimke jedne pesme sredi za miks: prepozna i imenuje trake, poravna mikrofone i podesi nivoe. Originali ostaju netaknuti."
        noIndex={true}
      />
      <MixprepContent signedIn={!!user} />
    </>
  );
}
