import { useState } from "react";
import { Link } from "wouter";
import { ArrowRight, Languages } from "lucide-react";
import { SEO } from "@/components/SEO";
import { Button } from "@/components/ui/button";
import { SectionIndex } from "@/components/home/HomeSections";
import pluginEn from "@/assets/flowline/plugin-en.webp";
import pluginSr from "@/assets/flowline/plugin-sr.webp";
import phoneEn from "@/assets/flowline/phone-en.webp";
import phoneSr from "@/assets/flowline/phone-sr.webp";

// /flowline - product page for the Flowline VST3 plugin (2026-12-07).
// English by default like the plugin itself, Serbian via the switch; the
// choice is shared with the listener page (localStorage flowline_lang).
// Screenshots are real captures of the plugin and the listener page
// (client/src/assets/flowline, retake them when the UI changes).
// Copy rules: no prices (licence = "request access"), no vendor or protocol
// names, nothing about how access is enforced beyond what users need.

type Lang = "en" | "sr";
const LANG_KEY = "flowline_lang";

const T = {
  en: {
    other: "Srpski",
    h1: "Your mix, live, in your client's headphones.",
    lead: "Flowline sits on the master bus and streams what you hear to the clients you pick. They press Listen on their phone and hear every move you make, in stereo, while you work.",
    cta: "Request access",
    ctaRoll: "Reply within 24h",
    how: "How it works",
    spec: "VST3 · Windows 10 / 11 · stereo up to 320 kb/s",
    pluginAlt: "The Flowline plugin while streaming: one client listening, a note on their screen and a comment from them",
    phoneAlt: "The listening page on a phone: live, level meter, volume and stream details",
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
      { t: "Quality from 128 to 320 kb/s", d: "Pick what your connection can carry. It changes mid-stream, no restart." },
      { t: "Mute for listeners", d: "Checking something they shouldn't hear yet? Mute them for a moment. The stream stays open and nothing changes in the studio." },
      { t: "Note to listeners", d: "Put a line on their screen, like \"Version B is up next\"." },
      { t: "Comments", d: "Clients answer from their phone and it lands in the plugin, with their name and the time." },
      { t: "Recent clients", d: "The people you work with most are one click away. Each one shows if they are listening right now." },
    ],
    clientTitle: "A page, not an app",
    clientLead: "Your client opens the link, signs in and presses Listen. That's it.",
    client: [
      "Volume and mute, remembered for next time",
      "A level meter, so they can see the mix is moving",
      "Session timer and your note from the studio",
      "A comment box that goes straight to you",
      "English or Serbian, their choice",
    ],
    privateTitle: "Private by default",
    private: [
      { t: "Invite only", d: "A link alone is not enough. Listeners sign in with their own account, and only the people you picked get in." },
      { t: "Remove anyone, instantly", d: "Take someone off the list and their audio stops right away." },
      { t: "The session comes first", d: "If the internet drops, playback in the studio carries on as normal and the stream reconnects by itself." },
    ],
    reqTitle: "What you need",
    req: [
      ["Format", "VST3, 64-bit"],
      ["System", "Windows 10 or 11"],
      ["DAW", "Any DAW that loads VST3 plugins"],
      ["Account", "A studioleflow.com account with a Flowline licence"],
      ["Listeners", "Up to 10 at once, each with a free account on the site"],
      ["Internet", "About 0.3 Mb/s upload per listener at the default quality"],
    ],
    faqTitle: "Questions",
    faq: [
      { q: "How do I get a licence?", a: "The licence is tied to your studioleflow.com account. Send us a request and you get an exact offer within 24h." },
      { q: "How big is the delay?", a: "Usually a fraction of a second, depending on the connection. Plenty for judging a mix together, not meant for recording along." },
      { q: "Is the sound compressed?", a: "Yes, with a high-quality stereo codec at up to 320 kb/s. Flowline is for listening together. Final files still go out as WAV." },
      { q: "Does it change my sound in the studio?", a: "No. Flowline passes the audio through untouched and only sends a copy to your listeners." },
    ],
    endTitle: "Bring your client into the room.",
    endLead: "Without them having to be there.",
  },
  sr: {
    other: "English",
    h1: "Vaš miks, uživo, u slušalicama klijenta.",
    lead: "Flowline stoji na master kanalu i šalje ono što čujete klijentima koje izaberete. Oni na telefonu pritisnu Slušaj i čuju svaki vaš potez, u stereu, dok radite.",
    cta: "Zatražite pristup",
    ctaRoll: "Odgovor u 24h",
    how: "Kako radi",
    spec: "VST3 · Windows 10 / 11 · stereo do 320 kb/s",
    pluginAlt: "Flowline plugin tokom prenosa: jedan klijent sluša, poruka na njegovom ekranu i njegov komentar",
    phoneAlt: "Stranica za slušanje na telefonu: uživo, merač, jačina zvuka i podaci o prenosu",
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
      { t: "Kvalitet od 128 do 320 kb/s", d: "Izaberite koliko vaša veza može da nosi. Menja se tokom prenosa, bez ponovnog pokretanja." },
      { t: "Utišaj za slušaoce", d: "Proveravate nešto što još ne treba da čuju? Utišajte ih na trenutak. Prenos ostaje otvoren, a u studiju se ništa ne menja." },
      { t: "Poruka slušaocima", d: "Ispišite im red na ekranu, npr. „Sad ide verzija B“." },
      { t: "Komentari", d: "Klijenti odgovaraju sa telefona i to stiže u plugin, sa imenom i vremenom." },
      { t: "Nedavni klijenti", d: "Ljudi sa kojima najčešće radite su na jedan klik. Kod svakog piše da li trenutno sluša." },
    ],
    clientTitle: "Stranica, ne aplikacija",
    clientLead: "Klijent otvori link, prijavi se i pritisne Slušaj. To je sve.",
    client: [
      "Jačina zvuka i utišavanje, pamti se za sledeći put",
      "Merač nivoa, da vidi da se miks pomera",
      "Trajanje prenosa i vaša poruka iz studija",
      "Polje za komentar koje stiže pravo vama",
      "Srpski ili engleski, kako izabere",
    ],
    privateTitle: "Privatno, uvek",
    private: [
      { t: "Samo za pozvane", d: "Sam link nije dovoljan. Slušaoci se prijavljuju svojim nalogom, i ulaze samo oni koje ste izabrali." },
      { t: "Uklonite bilo koga, odmah", d: "Skinite nekog sa liste i zvuk mu staje istog trenutka." },
      { t: "Sesija je na prvom mestu", d: "Ako internet pukne, reprodukcija u studiju ide normalno, a prenos se sam ponovo poveže." },
    ],
    reqTitle: "Šta vam treba",
    req: [
      ["Format", "VST3, 64-bit"],
      ["Sistem", "Windows 10 ili 11"],
      ["DAW", "Svaki DAW koji učitava VST3 pluginove"],
      ["Nalog", "Nalog na studioleflow.com sa Flowline licencom"],
      ["Slušaoci", "Do 10 istovremeno, svako sa besplatnim nalogom na sajtu"],
      ["Internet", "Oko 0,3 Mb/s upload-a po slušaocu na podrazumevanom kvalitetu"],
    ],
    faqTitle: "Pitanja",
    faq: [
      { q: "Kako dobijam licencu?", a: "Licenca je vezana za vaš nalog na studioleflow.com. Pošaljite upit i tačnu ponudu dobijate u roku od 24h." },
      { q: "Koliko je kašnjenje?", a: "Obično delić sekunde, zavisno od veze. Sasvim dovoljno da zajedno ocenjujete miks, nije namenjeno snimanju uz prenos." },
      { q: "Da li je zvuk kompresovan?", a: "Jeste, kvalitetnim stereo kodekom do 320 kb/s. Flowline je za zajedničko slušanje. Finalni fajlovi i dalje idu kao WAV." },
      { q: "Da li menja moj zvuk u studiju?", a: "Ne. Flowline propušta zvuk netaknut i samo šalje kopiju vašim slušaocima." },
    ],
    endTitle: "Uvedite klijenta u studio.",
    endLead: "A da ne mora da dođe.",
  },
} as const;

function readLang(): Lang {
  try {
    return localStorage.getItem(LANG_KEY) === "sr" ? "sr" : "en";
  } catch {
    return "en";
  }
}

export default function FlowlinePage() {
  const [lang, setLang] = useState<Lang>(readLang);
  const t = T[lang];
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
    <div lang={lang === "sr" ? "sr-Latn" : "en"}>
      <SEO
        title="Flowline - live mix streaming plugin | Studio LeFlow"
        description="Flowline is a VST3 plugin for the master bus that streams your mix live, in stereo, to the clients you pick. They listen on their phone, invite only."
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
          <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-12 lg:gap-16 items-center">
            <div>
              <p className="font-display text-2xl font-semibold tracking-tight text-primary">Flowline</p>
              <h1 className="display-lg mt-4">{t.h1}</h1>
              <p className="mt-6 text-lg text-muted-foreground leading-relaxed max-w-xl">{t.lead}</p>
              <div className="mt-9 flex flex-col sm:flex-row sm:items-center gap-5">
                {ctaButton}
                <a href="#kako" className="link-sweep text-sm font-medium w-fit">{t.how}</a>
              </div>
              <p className="mt-8 font-mono text-xs text-muted-foreground">{t.spec}</p>
            </div>

            <div className="relative lg:pb-16">
              <img
                src={lang === "sr" ? pluginSr : pluginEn}
                alt={t.pluginAlt}
                width={780}
                height={610}
                className="w-full h-auto rounded-xl border border-border/70"
                fetchPriority="high"
              />
              <img
                src={lang === "sr" ? phoneSr : phoneEn}
                alt={t.phoneAlt}
                width={390}
                height={600}
                className="hidden md:block absolute -bottom-6 right-4 lg:-right-6 w-[170px] lg:w-[190px] h-auto rounded-xl border border-border bg-background"
                loading="lazy"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 01 how it works */}
      <section id="kako" className="scroll-mt-24 border-t border-border/60 px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto">
          <SectionIndex n={1} />
          <h2 className="heading-md max-w-2xl">{t.stepsTitle}</h2>
          <ol className="mt-12 grid md:grid-cols-3 md:divide-x divide-border/70 border-y border-border/70">
            {t.steps.map((s, i) => (
              <li key={s.t} className="py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <span className="font-mono text-sm text-primary">{String(i + 1).padStart(2, "0")}</span>
                <h3 className="mt-3 text-lg font-semibold">{s.t}</h3>
                <p className="mt-2 text-muted-foreground leading-relaxed">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* 02 tools */}
      <section className="bg-muted/30 px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto">
          <SectionIndex n={2} />
          <h2 className="heading-md">{t.toolsTitle}</h2>
          <p className="mt-4 text-lg text-muted-foreground max-w-2xl">{t.toolsLead}</p>
          <div className="mt-12 grid lg:grid-cols-2 gap-x-16">
            {[t.tools.slice(0, 3), t.tools.slice(3)].map((col, c) => (
              <ul key={c} className="divide-y divide-border/70 border-t border-border/70 lg:border-b">
                {col.map(item => (
                  <li key={item.t} className="py-6 grid sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2 sm:gap-6">
                    <h3 className="font-semibold">{item.t}</h3>
                    <p className="text-muted-foreground leading-relaxed">{item.d}</p>
                  </li>
                ))}
              </ul>
            ))}
          </div>
        </div>
      </section>

      {/* 03 the client's side */}
      <section className="px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto grid md:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 md:gap-20 items-center">
          <div>
            <SectionIndex n={3} />
            <h2 className="heading-md">{t.clientTitle}</h2>
            <p className="mt-4 text-lg text-muted-foreground">{t.clientLead}</p>
            <ul className="mt-8 border-t border-border/70 divide-y divide-border/70">
              {t.client.map(line => (
                <li key={line} className="py-4 flex items-baseline gap-4">
                  <span aria-hidden className="h-px w-4 shrink-0 translate-y-[-0.25em] bg-primary" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
          <img
            src={lang === "sr" ? phoneSr : phoneEn}
            alt={t.phoneAlt}
            width={390}
            height={600}
            className="w-full max-w-[300px] mx-auto h-auto rounded-xl border border-border"
            loading="lazy"
          />
        </div>
      </section>

      {/* 04 privacy */}
      <section className="border-t border-border/60 px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto">
          <SectionIndex n={4} />
          <h2 className="heading-md">{t.privateTitle}</h2>
          <div className="mt-12 grid md:grid-cols-3 md:divide-x divide-border/70 border-y border-border/70">
            {t.private.map(p => (
              <div key={p.t} className="py-8 md:px-8 md:first:pl-0 md:last:pr-0 border-b last:border-b-0 md:border-b-0 border-border/70">
                <h3 className="text-lg font-semibold">{p.t}</h3>
                <p className="mt-2 text-muted-foreground leading-relaxed">{p.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 05 requirements + 06 faq */}
      <section className="bg-muted/30 px-4 md:px-6 py-20 md:py-28">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-2 gap-16">
          <div>
            <SectionIndex n={5} />
            <h2 className="heading-sm">{t.reqTitle}</h2>
            <dl className="mt-8 border-t border-border/70 divide-y divide-border/70">
              {t.req.map(([k, v]) => (
                <div key={k} className="py-4 grid grid-cols-[minmax(0,2fr)_minmax(0,5fr)] gap-4">
                  <dt className="text-muted-foreground">{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div>
            <SectionIndex n={6} />
            <h2 className="heading-sm">{t.faqTitle}</h2>
            <dl className="mt-8 border-t border-border/70 divide-y divide-border/70">
              {t.faq.map(f => (
                <div key={f.q} className="py-5">
                  <dt className="font-semibold">{f.q}</dt>
                  <dd className="mt-2 text-muted-foreground leading-relaxed">{f.a}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      </section>

      {/* closing CTA */}
      <section className="px-4 md:px-6 py-24 md:py-32 text-center">
        <h2 className="heading-lg">{t.endTitle}</h2>
        <p className="mt-4 text-lg text-muted-foreground">{t.endLead}</p>
        <div className="mt-9 flex justify-center">{ctaButton}</div>
      </section>
    </div>
  );
}
