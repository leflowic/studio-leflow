// studioleflow.com/mixprep - owned by the MixPrep developer.
// Allowed imports: react, @tanstack/react-query, wouter, lucide-react, date-fns, zod, clsx,
// "@/components/ui/*", "@/lib/utils", "@/mixprep-bridge", and files inside client/src/mixprep.
//
// Until MixPrep launches only the studio admin sees it, everyone else gets "not found".
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Download } from "lucide-react";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { SEO, SIGN_IN_PATH, useMixprepUser } from "@/mixprep-bridge";
import alignImage from "./poravnanje.webp";
import organiseImage from "./organizacija.webp";

// Address of MixPrep-Setup.exe once the site hosts it. Empty = no download button yet.
const DOWNLOAD_URL: string = "";

type Me = { license: { active: boolean; until: string | null } };

const STEPS = [
  ["Uvezete folder ili ZIP", "MixPrep pročita sve WAV fajlove i po imenu prepozna šta je na kojoj traci. Tišinu i duple fajlove predloži da izostavite."],
  ["Poslušate predloge", "Svaku izmenu čujete odmah, pre i posle, na istom mestu u pesmi. Ako vam ne odgovara, promenite je ili isključite."],
  ["Otvorite projekat", "Dobijate numerisane WAV fajlove i REAPER projekat. Originalni snimci ostaju netaknuti."],
];

const SPECS = [
  ["Sistem", "Windows 10 i 11, 64-bit"],
  ["Ulaz", "WAV, 16 i 24 bita, mono i stereo"],
  ["Izlaz", "WAV, 24 bita, i REAPER projekat"],
  ["Jezik", "Srpski i engleski"],
];

const QUESTIONS = [
  ["Da li se moji snimci negde šalju?", "Ne. Sva obrada je na vašem računaru, a snimci ga ne napuštaju."],
  ["Na koliko računara mogu da ga koristim?", "Licenca važi za jedan računar. Kad pređete na drugi, prebacite je iz samog programa, najviše jednom u sedam dana."],
  ["Da li radi bez interneta?", "Da, do 14 dana. Posle toga je potrebno da se MixPrep jednom poveže i proveri licencu."],
  ["Koristim drugi DAW, ne REAPER. Da li mi MixPrep znači?", "Izvezeni WAV fajlovi su iste dužine i počinju od iste tačke, pa ih možete prevući u bilo koji program."],
  ["Šta biva sa sesijama kad licenca istekne?", "Sesije i sve što ste izvezli ostaju na vašem računaru. Kad obnovite licencu, nastavljate gde ste stali."],
];

function Licence({ signedIn }: { signedIn: boolean }) {
  const { data, isError } = useQuery<Me>({ queryKey: ["/api/mixprep/me"], enabled: signedIn });
  const active = data?.license.active ?? false;
  return (
    <div className="rounded-xl border border-border bg-card p-6">
      <p className="text-muted-foreground">Licenca</p>
      <p className="mt-1 text-foreground">
        <span className="font-mono text-4xl">15</span> <span className="text-2xl">€</span> <span className="text-muted-foreground">mesečno, za jedan računar</span>
      </p>
      <div className="mt-5 space-y-4 border-t border-border pt-5">
        {isError && <p className="text-sm text-muted-foreground">Stanje licence trenutno ne može da se učita. Osvežite stranicu.</p>}
        {data && (
          <Status tone={active ? "positive" : "neutral"}>
            {!active
              ? "Nemate aktivnu licencu"
              : data.license.until
                ? `Aktivna do ${format(new Date(data.license.until), "d. M. yyyy.")}`
                : "Aktivna"}
          </Status>
        )}
        {!active && (
          <>
            <p className="text-sm text-muted-foreground">Licenca se vezuje za vaš nalog na sajtu. Javite nam se i aktiviraćemo je.</p>
            <Button asChild className="w-full"><a href="/kontakt">Javite se studiju</a></Button>
          </>
        )}
        {!signedIn && <Button asChild variant="outline" className="w-full"><a href={SIGN_IN_PATH}>Prijavite se</a></Button>}
        {active && DOWNLOAD_URL && (
          <Button asChild className="w-full"><a href={DOWNLOAD_URL}><Download aria-hidden="true" />Preuzmite za Windows</a></Button>
        )}
        {active && !DOWNLOAD_URL && <p className="text-sm text-muted-foreground">Preuzimanje će se pojaviti ovde.</p>}
      </div>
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
    <div className="container mx-auto max-w-6xl px-4 py-12 md:py-20">
      <SEO title="MixPrep - Studio LeFlow" description="Program koji snimke jedne pesme sredi za miks: prepozna trake, poravna mikrofone i podesi nivoe." noIndex={true} />

      <div className="grid gap-10 lg:grid-cols-[1fr_320px] lg:items-end lg:gap-16">
        <div>
          <h1 className="heading-lg">MixPrep sređuje snimke pre miksa</h1>
          <p className="mt-5 max-w-xl text-lg text-muted-foreground">
            Dobili ste trideset fajlova sa imenima kao „Audio 07“? MixPrep ih imenuje i grupiše, poravna mikrofone i podesi nivoe. Vi odlučujete šta ostaje.
          </p>
        </div>
        <Licence signedIn={!!user} />
      </div>

      <img src={organiseImage} width={2480} height={1560} alt="MixPrep sa spiskom prepoznatih traka, grupisanih po instrumentima" className="mt-12 h-auto w-full rounded-xl border border-border md:mt-16" />

      <ol className="mt-16 border-t border-border md:mt-24">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="grid gap-2 border-b border-border py-6 md:grid-cols-[48px_280px_1fr] md:gap-6">
            <span className="font-mono text-primary">{i + 1}</span>
            <h2 className="text-lg font-medium text-foreground">{title}</h2>
            <p className="text-muted-foreground">{text}</p>
          </li>
        ))}
      </ol>

      <div className="mt-16 grid gap-8 md:mt-24 lg:grid-cols-[1fr_1.6fr] lg:items-center lg:gap-14">
        <div>
          <h2 className="heading-sm">Dva mikrofona, jedan udarac</h2>
          <p className="mt-4 text-muted-foreground">
            Kad su na bas bubnju dva mikrofona, zvuk do drugog stigne malo kasnije i udarac izgubi snagu. MixPrep izmeri razliku, pomeri drugi mikrofon i po potrebi mu obrne polaritet.
          </p>
          <p className="mt-4 text-muted-foreground">Kad nije siguran u procenu, ne dira ništa i prepušta odluku vama.</p>
        </div>
        <img src={alignImage} width={1392} height={894} loading="lazy" alt="Talasi dva mikrofona bas bubnja posle poravnanja" className="h-auto w-full rounded-xl border border-border" />
      </div>

      <div className="mt-16 grid gap-12 md:mt-24 lg:grid-cols-[1fr_1.6fr] lg:gap-14">
        <div>
          <h2 className="heading-sm">Podržano</h2>
          <dl className="mt-5 space-y-4">
            {SPECS.map(([name, value]) => (
              <div key={name}>
                <dt className="text-sm text-muted-foreground">{name}</dt>
                <dd className="text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h2 className="heading-sm">Pitanja</h2>
          <Accordion type="single" collapsible className="mt-2">
            {QUESTIONS.map(([question, answer]) => (
              <AccordionItem key={question} value={question!}>
                <AccordionTrigger className="text-left">{question}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{answer}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </div>
    </div>
  );
}
