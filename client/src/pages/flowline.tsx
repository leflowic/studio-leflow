import { useRef, useState } from "react";
import { Up, Words, useFlowlineMotion, useParallax } from "@/components/flowline/motion";
import { RollingDigits } from "@/components/ui/rolling-digits";
import { Link } from "wouter";
import { ArrowRight, Download, Languages } from "lucide-react";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { SectionIndex } from "@/components/home/HomeSections";
import leflowLogo from "@/assets/leflow-logo.png";
import pluginEn from "@/assets/flowline/plugin-en.webp";
import pluginSr from "@/assets/flowline/plugin-sr.webp";
import phoneEn from "@/assets/flowline/phone-en.webp";
import phoneSr from "@/assets/flowline/phone-sr.webp";

// /flowline - product page for the Flowline VST3 plugin (2026-12-07).
// Serbian by default (owner, 2026-12-07), English via the switch; the
// choice is shared with the listener page (localStorage flowline_lang).
// Screenshots are real captures of the plugin and the listener page
// (client/src/assets/flowline, retake them when the UI changes).
// Prices (owner, 2026-12-07): the one place on the site that shows prices -
// the Flowline licence only, never studio services. $5/month is the owner's
// anchor; 6 months and a year are discounted. The pitch: the money keeps the
// servers, the site and the plugin running. No vendor or protocol names,
// nothing about how access is enforced beyond what users need.

type PlanKey = "month" | "half" | "year";
// installer, served from client/public/downloads (same name every version, so links keep working)
const DOWNLOAD_URL = "/downloads/Flowline-Setup.exe";
const DOWNLOAD_VERSION = "0.7.0";
const DOWNLOAD_MB = "10,6";

const PLANS: Record<PlanKey, { total: number; months: number }> = {
  month: { total: 5, months: 1 },
  half: { total: 27, months: 6 },
  year: { total: 48, months: 12 },
};

type Lang = "en" | "sr";
const LANG_KEY = "flowline_lang";

const T = {
  en: {
    other: "Srpski",
    h1: "Your mix, live, in your client's headphones.",
    lead: "Flowline sits on the master bus and streams what you hear to the clients you pick. They press Listen on their phone and hear every move you make, in stereo, while you work.",
    cta: "Get Flowline",
    ctaRoll: "$5 a month",
    how: "How it works",
    spec: "VST3 · Windows 10 / 11 · up to 320 kb/s or lossless 24-bit",
    pluginAlt: "The Flowline plugin while streaming: one client listening, a note on their screen and a comment from them",
    phoneAlt: "The listening page on a phone: live, level meter, volume and stream details",
    problemsTitle: "What problems does Flowline solve?",
    problemsMain: [
      { tag: "No sound at all", t: "You share your screen, but nobody hears the mix.", d: "When your ASIO setup keeps Discord or another screen-sharing app from carrying the sound from your DAW, keep sharing your screen as usual. The other person opens Flowline and hears stereo audio straight from your master bus." },
      { tag: "Sound, but bad", t: "They hear the mix, but compression ruins it.", d: "Call apps can squeeze music so hard that the punch of the kick and quiet details like the tail of a reverb disappear. Flowline streams your stereo mix at up to 320 kb/s, with an option for 24-bit lossless. Next to heavily compressed call audio, the difference in quality can be huge." },
    ],
    problems: [
      { t: "Every change means a new export.", d: "Move the vocal or change the bass, and your client hears the difference right away. You can finish the revision while the project is still open." },
      { t: "Your client can't make it to the studio.", d: "They open the invite on a phone or laptop, listen to the session live and send comments that land right in your plugin." },
      { t: "An unreleased song should only reach the right people.", d: "You choose who listens. Only invited users who sign in with their own account get access." },
    ],
    stepsTitle: "Three steps, no setup on their side",
    steps: [
      { t: "Put it on the master", d: "Load Flowline as the last plugin on the master bus and sign in with your studioleflow.com account. What you hear in the studio stays exactly as it is." },
      { t: "Pick who listens", d: "Find your clients by their username on the site. They get a notification with the link, and only they can open it." },
      { t: "They press Listen", d: "On a phone or a laptop, nothing to install. Every fader move and every new take reaches them in a fraction of a second." },
    ],
    toolsTitle: "Made for the session",
    toolsLead: "Everything you need while someone is listening, in one window next to your mixer.",
    tools: [
      { t: "Output meter", d: "Left and right with peak hold: you see exactly what goes out to your clients." },
      { t: "From 128 kb/s to lossless", d: "Pick what your connection can carry, up to uncompressed 24-bit at the project's sample rate. It changes mid-stream, no restart." },
      { t: "Mute for listeners", d: "Checking something they shouldn't hear yet? Mute them for a moment. The stream stays open and nothing changes in the studio." },
      { t: "Note to listeners", d: "Put a line on their screen, like \"Version B is up next\"." },
      { t: "Comments", d: "Clients answer from their phone and it lands in the plugin, with their name and the time." },
      { t: "Recent clients", d: "The people you work with most are one click away. Each one shows if they are listening right now." },
      { t: "Talkback", d: "Your client holds a button on their phone and you hear them in the studio, through the plugin. Their voice never goes back into the stream or into an offline export." },
      { t: "Talkback without extra gear", d: "No talkback button on your interface? Open your own stream on your phone and hold the talk button: the artist in the booth hears you in their headphones, through the master. Your voice isn't sent to listeners or into an offline export." },
    ],
    priceTitle: "Five dollars. That's what it takes to keep it on.",
    priceLead: "No tiers, no counting hours, no cap on how long you stream. What you pay keeps the servers, the site and the plugin running. That's the whole deal.",
    plans: { month: "Monthly", half: "6 months", year: "Yearly" },
    per: { month: "/ month", half: "/ 6 months", year: "/ year" },
    perMonth: (m: string) => `$${m} a month`,
    save: (n: number) => `you save $${n}`,
    best: "best value",
    noRenew: "pay month by month, nothing renews by itself",
    includes: [
      "Unlimited streaming time",
      "Up to 10 listeners per session",
      "Up to 320 kb/s, or lossless 24-bit",
      "Every update, as it comes out",
      "Help from the studio, in English or Serbian",
    ],
    priceNote: "Send a request: within 24h you get the payment details and we switch your licence on.",
    trial: "Not sure yet? Your first hour is free.",
    trialLink: "Download and try",
    heroTry: "Try it free for an hour",
    receipt: {
      title: "Receipt",
      plan: { month: "Flowline, 1 month", half: "Flowline, 6 months", year: "Flowline, 12 months" },
      lines: [["Servers that carry your stream", "included"], ["Keeping the site running", "included"], ["Plugin updates", "included"], ["Support from the studio", "included"], ["Profit", "not the point"]] as [string, string][],
      total: "Total",
      thanks: "Thanks for keeping the lights on.",
    },
    clientTitle: "A page, not an app",
    clientLead: "Your client opens the link, signs in and presses Listen. That's it.",
    client: [
      "Volume and mute, remembered for next time",
      "A level meter, so they can see the mix is moving",
      "Session timer and your note from the studio",
      "A comment box that goes straight to you",
      "Hold to talk: they speak, you hear them in the studio",
      "English or Serbian, their choice",
    ],
    privateTitle: "Private by default",
    private: [
      { t: "Invite only", d: "A link alone is not enough. Listeners sign in with their own account, and only the people you picked get in." },
      { t: "Remove anyone, instantly", d: "Take someone off the list and their audio stops right away." },
      { t: "The session comes first", d: "If the internet drops, playback in the studio carries on as normal and the stream reconnects by itself." },
    ],
    download: "Download the installer",
    downloadNote: "Sign in inside the plugin and press Start the free trial: one hour, once, no payment details.",
    reqTitle: "What you need",
    req: [
      ["Format", "VST3, 64-bit"],
      ["System", "Windows 10 or 11"],
      ["DAW", "Any DAW that loads VST3 plugins"],
      ["Account", "A studioleflow.com account with a Flowline licence or the free trial"],
      ["Listeners", "Up to 10 at once, each with a free account on the site"],
      ["Internet", "About 0.3 Mb/s upload per listener at the default quality"],
    ],
    faqTitle: "Questions",
    faq: [
      { q: "Can I try it first?", a: "Yes. Download the installer, sign in inside the plugin with your studioleflow.com account and press Start the free trial. You get one hour, once - enough for a real session with a client. The clock starts when you press the button, not when you download." },
      { q: "Can I use it on two computers?", a: "A licence works on one computer at a time. Changing computers? Open Flowline on the new one and move the licence there yourself, once every 30 days. If you need it sooner, write to us." },
      { q: "How do I get a licence?", a: "Pick a plan and send a request. Within 24h you get the payment details, and the licence is switched on for your studioleflow.com account." },
      { q: "Why so cheap?", a: "Because it's not our business, it's our tool. We use Flowline in our own sessions, and the price covers what it costs to keep it running for everyone." },
      { q: "How big is the delay?", a: "Usually a fraction of a second, depending on the connection. Plenty for judging a mix together, not meant for recording along." },
      { q: "Can I use my phone as a talkback mic?", a: "Yes. Open your own stream link on your phone, signed in with the same account, and hold the talk button. Your voice comes out of the master, so the artist hears you in the booth. While you talk, wear headphones in the control room or turn the monitors down, otherwise the phone picks up your voice from the speakers and it echoes." },
      { q: "Is the sound compressed?", a: "Only if you want it to be. By default it goes out as high-quality stereo at up to 320 kb/s. Turn on lossless and listeners on a fast connection get the mix uncompressed, 24-bit at the project's sample rate. If their connection can't keep up, they drop back to the compressed version without a gap." },
      { q: "Does it change my sound in the studio?", a: "No. Flowline passes the audio through untouched and only sends a copy to your listeners." },
    ],
    endTitle: "Bring your client into the room.",
    endLead: "Without them having to be there. For five dollars a month.",
  },
  sr: {
    other: "English",
    h1: "Vaš miks, uživo, u slušalicama klijenta.",
    lead: "Flowline stoji na master kanalu i šalje ono što čujete klijentima koje izaberete. Oni na telefonu pritisnu Slušaj i čuju svaki vaš potez, u stereu, dok radite.",
    cta: "Nabavite Flowline",
    ctaRoll: "$5 mesečno",
    how: "Kako radi",
    spec: "VST3 · Windows 10 / 11 · do 320 kb/s ili lossless 24-bit",
    pluginAlt: "Flowline plugin tokom prenosa: jedan klijent sluša, poruka na njegovom ekranu i njegov komentar",
    phoneAlt: "Stranica za slušanje na telefonu: uživo, merač, jačina zvuka i podaci o prenosu",
    problemsTitle: "Koje probleme rešava Flowline?",
    problemsMain: [
      { tag: "Zvuk ne stiže", t: "Delite ekran, a niko ne čuje miks.", d: "Kada zbog ASIO podešavanja Discord ili druga aplikacija za deljenje ekrana ne prenosi zvuk iz DAW-a, nastavite da delite ekran kao i obično. Sagovornik otvori Flowline i čuje stereo zvuk direktno sa vašeg master kanala." },
      { tag: "Zvuk stiže loš", t: "Miks se čuje, ali kompresija pokvari zvuk.", d: "Aplikacije za pozive mogu da kompresuju muziku toliko da se izgube udarac bubnja i tihi detalji poput završetka reverba. Flowline prenosi stereo miks do 320 kb/s, uz opciju 24-bitnog lossless prenosa. U odnosu na jako kompresovan zvuk poziva, razlika u kvalitetu može biti ogromna." },
    ],
    problems: [
      { t: "Svaka izmena traži novi eksport.", d: "Pomerite vokal ili promenite bas, a klijent odmah čuje razliku. Možete da završite korekciju dok je projekat još otvoren." },
      { t: "Klijent ne može da dođe u studio.", d: "Otvori poziv na telefonu ili laptopu, sluša sesiju uživo i šalje komentare koji vam stižu direktno u plugin." },
      { t: "Neobjavljenu pesmu treba da čuju samo odabrani ljudi.", d: "Vi birate ko sluša. Pristup imaju samo pozvani korisnici koji se prijave svojim nalogom." },
    ],
    stepsTitle: "Tri koraka, klijent ništa ne podešava",
    steps: [
      { t: "Stavite ga na master", d: "Učitajte Flowline kao poslednji plugin na master kanalu i prijavite se nalogom sa studioleflow.com. Ono što čujete u studiju ostaje potpuno isto." },
      { t: "Izaberite ko sluša", d: "Pronađite klijente po korisničkom imenu sa sajta. Dobiju obaveštenje sa linkom, i samo oni mogu da ga otvore." },
      { t: "Oni pritisnu Slušaj", d: "Na telefonu ili laptopu, bez instalacije. Svaki pomeren fejder i svaki novi snimak stiže do njih za tren." },
    ],
    toolsTitle: "Napravljen za sesiju",
    toolsLead: "Sve što vam treba dok neko sluša, u jednom prozoru pored miksete.",
    tools: [
      { t: "Merač izlaza", d: "Levo i desno, sa zadržavanjem vrha: vidite tačno šta ide klijentima." },
      { t: "Od 128 kb/s do lossless-a", d: "Izaberite koliko vaša veza može da nosi, sve do nekompresovanog 24-bit zvuka na sample rate-u projekta. Menja se tokom prenosa, bez ponovnog pokretanja." },
      { t: "Utišaj za slušaoce", d: "Proveravate nešto što još ne treba da čuju? Utišajte ih na trenutak. Prenos ostaje otvoren, a u studiju se ništa ne menja." },
      { t: "Poruka slušaocima", d: "Ispišite im red na ekranu, npr. „Sad ide verzija B“." },
      { t: "Komentari", d: "Klijenti odgovaraju sa telefona i to stiže u plugin, sa imenom i vremenom." },
      { t: "Nedavni klijenti", d: "Ljudi sa kojima najčešće radite su na jedan klik. Kod svakog piše da li trenutno sluša." },
      { t: "Talkback", d: "Klijent drži dugme na telefonu, a vi ga čujete u studiju, kroz plugin. Njegov glas se ne vraća u prenos niti ulazi u offline eksport." },
      { t: "Talkback bez dodatne opreme", d: "Vaša zvučna kartica nema talkback dugme? Otvorite svoj prenos na telefonu i držite dugme za razgovor: izvođač u kabini vas čuje u slušalicama, preko mastera. Glas ne ide slušaocima niti u offline eksport." },
    ],
    priceTitle: "Pet dolara. Toliko košta da sve radi.",
    priceLead: "Bez paketa, bez brojanja sati, bez ograničenja koliko dugo emitujete. Ono što platite održava servere, sajt i plugin. To je ceo dogovor.",
    plans: { month: "Mesečno", half: "6 meseci", year: "Godišnje" },
    per: { month: "/ mesec", half: "/ 6 meseci", year: "/ godina" },
    perMonth: (m: string) => `$${m.replace(".", ",")} mesečno`,
    save: (n: number) => `ušteda $${n}`,
    best: "najisplativije",
    noRenew: "plaćate mesec po mesec, ništa se ne obnavlja samo",
    includes: [
      "Neograničeno vreme prenosa",
      "Do 10 slušalaca po sesiji",
      "Do 320 kb/s ili lossless 24-bit",
      "Svako ažuriranje, čim izađe",
      "Pomoć iz studija, na srpskom ili engleskom",
    ],
    priceNote: "Pošaljite upit: u roku od 24h dobijate podatke za uplatu i uključujemo vam licencu.",
    trial: "Niste sigurni? Prvi sat je besplatan.",
    trialLink: "Preuzmite i probajte",
    heroTry: "Probajte sat vremena besplatno",
    receipt: {
      title: "Račun",
      plan: { month: "Flowline, 1 mesec", half: "Flowline, 6 meseci", year: "Flowline, 12 meseci" },
      lines: [["Serveri koji nose prenos", "uključeno"], ["Održavanje sajta", "uključeno"], ["Ažuriranja plugina", "uključeno"], ["Podrška iz studija", "uključeno"], ["Zarada", "nije poenta"]] as [string, string][],
      total: "Ukupno",
      thanks: "Hvala što nam pomažete da sve radi.",
    },
    clientTitle: "Stranica, ne aplikacija",
    clientLead: "Klijent otvori link, prijavi se i pritisne Slušaj. To je sve.",
    client: [
      "Jačina zvuka i utišavanje, pamti se za sledeći put",
      "Merač nivoa, da vidi da se miks pomera",
      "Trajanje prenosa i vaša poruka iz studija",
      "Polje za komentar koje stiže pravo vama",
      "Držite za razgovor: klijent govori, vi ga čujete u studiju",
      "Srpski ili engleski, kako izabere",
    ],
    privateTitle: "Privatno, uvek",
    private: [
      { t: "Samo za pozvane", d: "Sam link nije dovoljan. Slušaoci se prijavljuju svojim nalogom, i ulaze samo oni koje ste izabrali." },
      { t: "Uklonite bilo koga, odmah", d: "Skinite nekog sa liste i zvuk mu staje istog trenutka." },
      { t: "Sesija je na prvom mestu", d: "Ako internet pukne, reprodukcija u studiju ide normalno, a prenos se sam ponovo poveže." },
    ],
    download: "Preuzmite installer",
    downloadNote: "Prijavite se u pluginu i pritisnite Pokreni besplatnu probu: sat vremena, jednom, bez podataka za plaćanje.",
    reqTitle: "Šta vam treba",
    req: [
      ["Format", "VST3, 64-bit"],
      ["Sistem", "Windows 10 ili 11"],
      ["DAW", "Svaki DAW koji učitava VST3 pluginove"],
      ["Nalog", "Nalog na studioleflow.com sa Flowline licencom ili probnim periodom"],
      ["Slušaoci", "Do 10 istovremeno, svako sa besplatnim nalogom na sajtu"],
      ["Internet", "Oko 0,3 Mb/s upload-a po slušaocu na podrazumevanom kvalitetu"],
    ],
    faqTitle: "Pitanja",
    faq: [
      { q: "Mogu li prvo da probam?", a: "Možete. Preuzmite installer, prijavite se u pluginu nalogom sa studioleflow.com i pritisnite Pokreni besplatnu probu. Dobijate sat vremena, jednom - dovoljno za pravu sesiju sa klijentom. Vreme počinje da teče kad pritisnete dugme, ne kad preuzmete plugin." },
      { q: "Mogu li da ga koristim na dva računara?", a: "Licenca važi na jednom računaru. Prelazite na drugi? Otvorite Flowline na novom i sami prebacite licencu, jednom u 30 dana. Ako vam treba ranije, pišite nam." },
      { q: "Kako dobijam licencu?", a: "Izaberite period i pošaljite upit. U roku od 24h dobijate podatke za uplatu, a licenca se uključuje na vašem nalogu na studioleflow.com." },
      { q: "Zašto je tako jeftino?", a: "Zato što nam ovo nije posao, nego alat. Flowline koristimo na svojim sesijama, a cena pokriva ono što košta da radi za sve." },
      { q: "Koliko je kašnjenje?", a: "Obično delić sekunde, zavisno od veze. Sasvim dovoljno da zajedno ocenjujete miks, nije namenjeno snimanju uz prenos." },
      { q: "Mogu li telefon da koristim kao talkback mikrofon?", a: "Možete. Na telefonu otvorite link svog prenosa, prijavljeni istim nalogom, i držite dugme za razgovor. Glas izlazi na masteru, pa vas izvođač čuje u kabini. Dok pričate, u kontrolnoj sobi koristite slušalice ili utišajte monitore, inače telefon uhvati vaš glas iz zvučnika i čuje se eho." },
      { q: "Da li je zvuk kompresovan?", a: "Samo ako to želite. Podrazumevano ide kao kvalitetan stereo do 320 kb/s. Uključite lossless i slušaoci na brzoj vezi dobijaju miks nekompresovan, 24-bit na sample rate-u projekta. Ako im veza ne stiže, prelaze na kompresovanu verziju bez prekida." },
      { q: "Da li menja moj zvuk u studiju?", a: "Ne. Flowline propušta zvuk netaknut i samo šalje kopiju vašim slušaocima." },
    ],
    endTitle: "Uvedite klijenta u studio.",
    endLead: "A da ne mora da dođe. Za pet dolara mesečno.",
  },
} as const;

function readLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === "en" ? "en" : "sr";
  } catch {
    return "sr";
  }
}

export default function FlowlinePage() {
  const [lang, setLang] = useState<Lang>(readLang);
  const t = T[lang];
  const [plan, setPlan] = useState<PlanKey>("year");
  const rootRef = useRef<HTMLDivElement>(null);
  const phoneRef = useRef<HTMLDivElement>(null);
  useFlowlineMotion(rootRef);
  useParallax(phoneRef);
  const chosen = PLANS[plan];
  const monthly = chosen.total / chosen.months;
  const saved = PLANS.month.total * chosen.months - chosen.total;
  const today = new Date().toLocaleDateString(lang === "sr" ? "sr-Latn" : "en-GB", { day: "2-digit", month: "2-digit", year: "numeric" });
  const switchLang = () => {
    const next: Lang = lang === "en" ? "sr" : "en";
    setLang(next);
    try { localStorage.setItem(LANG_KEY, next); } catch { /* not remembered */ }
  };

  const ctaButton = (
    <Link href="/kontakt">
      <Button size="lg" rollTo={t.ctaRoll} data-testid="button-flowline-access">
        {t.cta}
        <ArrowRight className="ml-2 w-5 h-5" />
      </Button>
    </Link>
  );

  return (
    <div ref={rootRef} lang={lang === "sr" ? "sr-Latn" : "en"}>
      <SEO
        title="Flowline - live mix streaming plugin | Studio LeFlow"
        description="Flowline is a VST3 plugin for the master bus that streams your mix live, in stereo, to the clients you pick. They listen on their phone, invite only. $5 a month."
        canonicalUrl="https://studioleflow.com/flowline"
        keywords={["flowline", "vst3 live streaming", "stream mix to client", "remote mix review", "studio leflow plugin"]}
      />

      {/* hero */}
      <section className="px-4 md:px-6 pt-8 md:pt-10 pb-20 md:pb-28">
        <div className="max-w-6xl mx-auto">
          <div className="flex justify-end mb-8">
            <Button variant="ghost" size="sm" onClick={switchLang} data-testid="button-flowline-language">
              <Languages className="w-4 h-4" /> {t.other}
            </Button>
          </div>
          <div data-reveal className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-12 lg:gap-16 items-center">
            <div>
              <Up as="p" className="font-display text-2xl font-semibold tracking-tight text-primary">Flowline</Up>
              <Words as="h1" key={lang} text={t.h1} className="display-lg mt-4" delay={120} />
              <Up as="p" delay={520} className="mt-6 text-lg text-muted-foreground leading-relaxed max-w-xl">{t.lead}</Up>
              <Up delay={680} className="mt-9 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-6 gap-y-4">
                {ctaButton}
                <a href="#kako" className="link-sweep text-sm font-medium w-fit whitespace-nowrap">{t.how}</a>
                <a href="#cena" className="link-sweep text-sm font-medium w-fit whitespace-nowrap">{lang === "sr" ? "Cena" : "Pricing"}</a>
                <a href={DOWNLOAD_URL} download className="link-sweep text-sm font-medium w-fit whitespace-nowrap inline-flex items-center gap-1.5" data-testid="link-flowline-download-hero">
                  <Download className="w-4 h-4" /> {t.heroTry}
                </a>
              </Up>
              <Up as="p" delay={820} className="mt-8 font-mono text-xs text-muted-foreground">{t.spec}</Up>
            </div>

            <div className="relative lg:pb-16">
              <div className="fl-clip rounded-xl" style={{ "--d": "200ms" } as React.CSSProperties}>
                <img
                  src={lang === "sr" ? pluginSr : pluginEn}
                  alt={t.pluginAlt}
                  width={780}
                  height={610}
                  className="w-full h-auto rounded-xl border border-border/70"
                  fetchPriority="high"
                />
              </div>
              <div ref={phoneRef} className="hidden md:block absolute -bottom-6 right-4 lg:-right-6 will-change-transform">
              <Up delay={900}>
              <img
                src={lang === "sr" ? phoneSr : phoneEn}
                alt={t.phoneAlt}
                width={390}
                height={690}
                className="w-[170px] lg:w-[190px] h-auto rounded-xl border border-border bg-background"
                loading="lazy"
              />
              </Up>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 01 problems it solves: the first two (no sound / bad sound) stand out */}
      <section id="problemi" className="scroll-mt-24 border-t border-border/60 px-4 md:px-6 py-20 md:py-28" aria-labelledby="flowline-problems-title">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={1} /></Up>
          <Words as="h2" key={lang} id="flowline-problems-title" className="heading-md max-w-2xl" text={t.problemsTitle} />
          <ol data-reveal className="fl-draw mt-12 grid md:grid-cols-2 md:divide-x divide-border/70 border-y border-border/70">
            {t.problemsMain.map((p, i) => (
              <li key={p.t} style={{ "--d": `${200 + i * 140}ms` } as React.CSSProperties} className="fl-up py-8 md:py-10 md:px-10 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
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
            {t.problems.map((p, i) => (
              <li key={p.t} style={{ "--d": `${i * 120}ms` } as React.CSSProperties} className="fl-up py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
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
          <Words as="h2" key={lang} className="heading-md max-w-2xl" text={t.stepsTitle} />
          <ol data-reveal className="fl-seq mt-12 grid md:grid-cols-3 md:divide-x divide-border/70 border-y border-border/70">
            {t.steps.map((s, i) => (
              <li key={s.t} style={{ "--d": `${250 + i * 480}ms` } as React.CSSProperties} className="fl-up py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <span className="fl-num font-mono text-sm text-primary">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-3 text-lg font-semibold">{s.t}</h3>
                <p className="mt-2 text-muted-foreground leading-relaxed">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 03 tools */}
      <section className="bg-muted/30 px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={3} /></Up>
          <Words as="h2" key={lang} className="heading-md" text={t.toolsTitle} />
          <Up as="p" delay={300} className="mt-4 text-lg text-muted-foreground max-w-2xl">{t.toolsLead}</Up>
          <div className="mt-12 grid lg:grid-cols-2 gap-x-16">
            {[t.tools.slice(0, Math.ceil(t.tools.length / 2)), t.tools.slice(Math.ceil(t.tools.length / 2))].map((col, c) => (
              <ul key={c} data-reveal className="fl-draw divide-y divide-border/70 border-t border-border/70 lg:border-b" style={{ "--d": `${c * 150}ms` } as React.CSSProperties}>
                {col.map((item, i) => (
                  <li key={item.t} style={{ "--d": `${c * 150 + 150 + i * 110}ms` } as React.CSSProperties} className="fl-up py-6 grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:gap-6">
                    <h3 className="font-semibold">{item.t}</h3>
                    <p className="text-muted-foreground leading-relaxed">{item.d}</p>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </section>

      {/* 04 price */}
      <section id="cena" className="scroll-mt-24 px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={4} /></Up>
          <Words as="h2" key={lang} className="heading-md max-w-3xl" text={t.priceTitle} />
          <Up as="p" delay={300} className="mt-4 text-lg text-muted-foreground max-w-2xl">{t.priceLead}</Up>

          <div className="mt-12 grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 lg:gap-20 items-start">
            <div>
              {/* period */}
              <div role="radiogroup" aria-label={t.plans.month} className="inline-grid grid-cols-3 rounded-lg border border-border/70 p-1 bg-muted/30">
                {(Object.keys(PLANS) as PlanKey[]).map(k => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={plan === k}
                    onClick={() => setPlan(k)}
                    data-testid={`button-plan-${k}`}
                    className={`rounded-md px-4 sm:px-5 py-2 text-sm font-medium transition-colors duration-150 ${plan === k ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
                  >
                    {t.plans[k]}
                  </button>
                ))}
              </div>

              {/* price */}
              <div className="mt-10 flex items-end gap-3">
                <span className="font-display font-semibold tracking-tight leading-none text-[5.5rem] md:text-[7.5rem]">
                  $<RollingDigits value={chosen.total} />
                </span>
                <span className="mb-3 md:mb-5 text-lg text-muted-foreground">{t.per[plan]}</span>
              </div>
              <p className="mt-4 font-mono text-sm text-muted-foreground h-5">
                {plan === "month" ? t.noRenew : <>{t.perMonth(monthly.toFixed(2).replace(/\.00$/, ""))} · <span className="text-primary">{t.save(saved)}</span>{plan === "year" && <> · {t.best}</>}</>}
              </p>

              <ul data-reveal className="fl-draw mt-10 border-t border-border/70 divide-y divide-border/70 max-w-lg">
                {t.includes.map((line, i) => (
                  <li key={line} style={{ "--d": `${150 + i * 80}ms` } as React.CSSProperties} className="fl-up py-3.5 flex items-baseline gap-4">
                    <span aria-hidden className="h-px w-4 shrink-0 translate-y-[-0.25em] bg-primary" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-10">{ctaButton}</div>
              <p className="mt-4 text-sm text-muted-foreground max-w-md">{t.priceNote}</p>
              <p className="mt-2 text-sm text-muted-foreground max-w-md">
                {t.trial}{" "}
                <a href={DOWNLOAD_URL} download className="link-sweep font-medium text-foreground" data-testid="link-flowline-download-trial">{t.trialLink}</a>
              </p>
            </div>

            {/* receipt: what the money is for */}
            <div data-reveal>
            <figure
              aria-label={t.receipt.title}
              className="fl-print relative mx-auto w-full max-w-sm lg:rotate-1 bg-card border border-border/70 rounded-t-xl px-5 sm:px-7 pt-8 pb-12 text-sm"
              style={{
                // torn bottom edge
                WebkitMask: "conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 16px 100%",
                mask: "conic-gradient(from -45deg at bottom, #0000, #000 1deg 89deg, #0000 90deg) 50% / 16px 100%",
              }}
            >
              <div className="text-center">
                <img src={leflowLogo} alt="" className="h-7 w-auto mx-auto dark:invert select-none" draggable={false} />
                <p className="mt-3 tracking-[0.25em] text-xs uppercase font-semibold">Studio LeFlow</p>
                <p className="mt-1 text-muted-foreground text-xs">studioleflow.com · <span className="font-mono">{today}</span></p>
              </div>
              <div className="my-5 border-t border-dashed border-border" />
              <p className="flex justify-between gap-4 font-semibold">
                <span>{t.receipt.plan[plan]}</span>
                <span className="font-mono">${chosen.total}.00</span>
              </p>
              <div className="my-5 border-t border-dashed border-border" />
              <dl className="space-y-2.5">
                {t.receipt.lines.map(([k, v], i) => (
                  <div key={k} className="flex items-baseline gap-2">
                    <dt className="min-w-0">{k}</dt>
                    <span aria-hidden className="flex-1 min-w-3 border-b border-dotted border-muted-foreground/40 translate-y-[-0.3em]" />
                    <dd className={`shrink-0 ${i === t.receipt.lines.length - 1 ? "text-primary" : "text-muted-foreground"}`}>{v}</dd>
                  </div>
                ))}
              </dl>
              <div className="my-5 border-t border-dashed border-border" />
              <p className="flex justify-between items-baseline text-base font-semibold">
                <span className="uppercase tracking-widest text-sm">{t.receipt.total}</span>
                <span className="font-mono">$<RollingDigits value={`${chosen.total}.00`} /></span>
              </p>
              <p className="mt-8 text-center text-xs text-muted-foreground">{t.receipt.thanks}</p>
              {/* barcode: the plan's own digits, so it changes with the plan */}
              <div aria-hidden className="mt-5 flex justify-center items-end gap-[2px] h-9">
                {`${chosen.total}${chosen.months}0712${chosen.total * 7}`.split("").flatMap((d, i) => [Number(d) % 3 + 1, ((Number(d) + i) % 2) + 1]).map((w, i) => (
                  <span key={i} className={i % 2 ? "h-full" : "h-full bg-foreground/80"} style={{ width: w }} />
                ))}
              </div>
            </figure>
            </div>
          </div>
        </div>
      </section>

      {/* 05 the client's side */}
      <section className="px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto grid md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 md:gap-20 items-center">
          <div>
            <Up><SectionIndex n={5} /></Up>
            <Words as="h2" key={lang} className="heading-md" text={t.clientTitle} />
            <Up as="p" delay={300} className="mt-4 text-lg text-muted-foreground">{t.clientLead}</Up>
            <ul data-reveal className="fl-draw mt-8 border-t border-border/70 divide-y divide-border/70">
              {t.client.map((line, i) => (
                <li key={line} style={{ "--d": `${150 + i * 90}ms` } as React.CSSProperties} className="fl-up py-4 flex items-baseline gap-4">
                  <span aria-hidden className="h-px w-4 shrink-0 translate-y-[-0.25em] bg-primary" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <div data-reveal>
          <div className="fl-clip w-full max-w-[300px] mx-auto rounded-xl" style={{ "--d": "150ms" } as React.CSSProperties}>
            <img
              src={lang === "sr" ? phoneSr : phoneEn}
              alt={t.phoneAlt}
              width={390}
              height={690}
              className="w-full h-auto rounded-xl border border-border"
              loading="lazy"
            />
          </div>
          </div>
        </div>
      </section>

      {/* 06 privacy */}
      <section className="border-t border-border/60 px-4 md:px-6 py-20 md:py-28">
        <div data-reveal className="max-w-6xl mx-auto">
          <Up><SectionIndex n={6} /></Up>
          <Words as="h2" key={lang} className="heading-md" text={t.privateTitle} />
          <div data-reveal className="fl-draw mt-12 grid md:grid-cols-3 md:divide-x divide-border/70 border-y border-border/70">
            {t.private.map((p, i) => (
              <div key={p.t} style={{ "--d": `${150 + i * 130}ms` } as React.CSSProperties} className="fl-up py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <h3 className="text-lg font-semibold">{p.t}</h3>
                <p className="mt-2 text-muted-foreground leading-relaxed">{p.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 07 requirements + 08 faq */}
      <section className="bg-muted/30 px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-16">
          <div data-reveal>
            <Up><SectionIndex n={7} /></Up>
            <Words as="h2" key={lang} className="heading-sm" text={t.reqTitle} />
            <dl data-reveal className="fl-draw mt-8 border-t border-border/70 divide-y divide-border/70">
              {t.req.map(([k, v], i) => (
                <div key={k} style={{ "--d": `${150 + i * 70}ms` } as React.CSSProperties} className="fl-up py-4 grid grid-cols-[minmax(0,2fr)_minmax(0,5fr)] gap-4">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-8">
              <a href={DOWNLOAD_URL} download data-testid="button-flowline-download">
                <Button variant="outline" size="lg" tabIndex={-1}>
                  <Download className="w-4 h-4" /> {t.download}
                </Button>
              </a>
              <p className="mt-3 text-sm text-muted-foreground">
                <span className="font-mono">{DOWNLOAD_VERSION}</span> · Windows · <span className="font-mono">{DOWNLOAD_MB} MB</span>
              </p>
              <p className="mt-1 text-sm text-muted-foreground">{t.downloadNote}</p>
            </div>
          </div>
          <div data-reveal>
            <Up><SectionIndex n={8} /></Up>
            <Words as="h2" key={lang} className="heading-sm" text={t.faqTitle} />
            <dl data-reveal className="fl-draw mt-8 border-t border-border/70 divide-y divide-border/70">
              {t.faq.map((f, i) => (
                <div key={f.q} style={{ "--d": `${150 + Math.min(i, 6) * 70}ms` } as React.CSSProperties} className="fl-up py-5">
                  <dt className="font-semibold">{f.q}</dt>
                  <dd className="mt-2 text-muted-foreground leading-relaxed">{f.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* closing CTA */}
      <section data-reveal className="px-4 md:px-6 py-24 md:py-32 text-center">
        <Words as="h2" key={lang} className="heading-lg" text={t.endTitle} />
        <Up as="p" delay={350} className="mt-4 text-lg text-muted-foreground">{t.endLead}</Up>
        <Up delay={500} className="mt-9 flex justify-center">{ctaButton}</Up>
      </section>
    </div>
  );
}
