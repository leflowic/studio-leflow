import { SectionIndex } from "@/components/home/HomeSections";
import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { ArrowRight, Check, Clock, Link2, MessageSquare } from "lucide-react";
import { JOB_STAGES } from "@/lib/job-stages";

// "Kako izgleda saradnja" - the one homepage animation that carries
// information: the step you are reading is highlighted, the rail fills up to
// it, and the panel shows what that step looks like in the client account.
// Desktop follows the scroll (the panel is sticky); on mobile you tap a step
// and its preview opens under it. The previews are built from the same
// JOB_STAGES labels clients see in their dashboard, so they can't drift.

const STEPS = [
  {
    title: "Upit",
    text: "Pošaljete upit preko forme ili nas pozovete. U roku od 24h dobijate tačnu ponudu i predlog termina.",
  },
  {
    title: "Brief pre termina",
    text: "U svom nalogu opišete zvuk koji želite i ubacite linkove ka referentnim pesmama. Na snimanju ne gubimo vreme na objašnjavanje.",
  },
  {
    title: "Pratite gde je pesma",
    text: "Status vidite u nalogu: snimanje, mix, mastering, revizija. Ne morate da pišete i pitate dokle se stiglo.",
  },
  {
    title: "Komentari na tačnu sekundu",
    text: "Verziju slušate na privatnom linku i ostavljate komentar na tačan trenutak u pesmi. Dve revizije su uključene.",
  },
];

const pad = (n: number) => String(n).padStart(2, "0");

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-2.5 border-b border-border/50 last:border-0 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-right">{value}</span>
    </div>
  );
}

function InquiryPreview() {
  return (
    <div>
      <p className="font-semibold mb-3">Upit je poslat</p>
      <Row label="Usluga" value="Snimanje, mix i master" />
      <Row label="Pesma" value="1 singl" />
      <Row label="Termin" value="Po dogovoru" />
      <div className="mt-4 flex items-center gap-2 rounded-lg bg-primary/10 text-primary px-3 py-2.5 text-sm font-medium">
        <Clock className="w-4 h-4 shrink-0" />
        Ponuda stiže u roku od 24h
      </div>
    </div>
  );
}

function BriefPreview() {
  return (
    <div>
      <p className="font-semibold mb-3">Brief za snimanje</p>
      <p className="text-xs text-muted-foreground mb-1.5">Zvuk koji želim</p>
      <p className="text-sm rounded-lg bg-muted/60 px-3 py-2.5">Tamniji zvuk, vokal napred i suv u strofi, širi u refrenu.</p>
      <p className="text-xs text-muted-foreground mt-4 mb-1.5">Reference</p>
      <ul className="space-y-2">
        {["Referentna pesma 1", "Referentna pesma 2"].map(r => (
          <li key={r} className="flex items-center gap-2 text-sm rounded-lg border border-border/60 px-3 py-2">
            <Link2 className="w-3.5 h-3.5 text-primary shrink-0" />
            {r}
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatusPreview({ animate }: { animate: boolean }) {
  const current = JOB_STAGES.findIndex(s => s.value === "mix");
  // ticks the finished stages off once when this preview opens - it shows
  // progress, which is the whole point of the screen it imitates
  const [reached, setReached] = useState(animate ? -1 : current);
  useEffect(() => {
    if (!animate) return;
    let i = -1;
    const id = setInterval(() => {
      i += 1;
      setReached(i);
      if (i >= current) clearInterval(id);
    }, 180);
    return () => clearInterval(id);
  }, [animate, current]);

  return (
    <div>
      <p className="font-semibold mb-4">Gde je moja pesma</p>
      <ol className="space-y-3">
        {JOB_STAGES.map((s, i) => {
          const done = i < current && i <= reached;
          const now = i === current && reached >= current;
          return (
            <li key={s.value} className="flex items-center gap-3 text-sm">
              <span
                className={
                  "w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0 transition-colors duration-200 " +
                  (done ? "bg-primary text-primary-foreground" : now ? "border-2 border-primary text-primary" : "border border-border text-muted-foreground")
                }
              >
                {done ? <Check className="w-3.5 h-3.5" /> : i + 1}
              </span>
              <span className={now ? "font-semibold" : done ? "text-foreground/80" : "text-muted-foreground"}>{s.label}</span>
              {now && <span className="ml-auto text-xs font-medium text-primary">u toku</span>}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function CommentPreview({ animate }: { animate: boolean }) {
  const at = 102; // 1:42
  const total = 192; // 3:12
  const pct = (at / total) * 100;
  return (
    <div>
      <p className="font-semibold mb-4">Verzija 1 - mix</p>
      <div className="relative h-1.5 rounded-full bg-muted">
        <motion.div
          className="absolute inset-y-0 left-0 rounded-full bg-primary"
          initial={{ width: animate ? 0 : `${pct}%` }}
          animate={{ width: `${pct}%` }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        />
        <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-primary ring-4 ring-primary/20" style={{ left: `${pct}%` }} />
      </div>
      <div className="mt-2 flex justify-between font-mono text-[11px] text-muted-foreground">
        <span>1:42</span>
        <span>3:12</span>
      </div>
      <div className="mt-4 rounded-lg bg-muted/60 p-3 flex gap-3 items-start">
        <MessageSquare className="w-4 h-4 text-primary mt-0.5 shrink-0" />
        <p className="text-sm">
          <span className="font-mono text-primary text-xs mr-1.5">1:42</span>
          Možemo li malo glasniji vokal u refrenu?
        </p>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Besplatne revizije: 2 od 2 preostale</p>
    </div>
  );
}

function Preview({ step, animate }: { step: number; animate: boolean }) {
  if (step === 0) return <InquiryPreview />;
  if (step === 1) return <BriefPreview />;
  if (step === 2) return <StatusPreview animate={animate} />;
  return <CommentPreview animate={animate} />;
}

function Panel({ step, reduce }: { step: number; reduce: boolean }) {
  return (
    <div className="rounded-xl border border-border/60 bg-card p-5 sm:p-6" aria-hidden="true">
      <div className="flex items-center justify-between mb-5">
        <p className="font-mono text-xs text-muted-foreground">
          Korak <span className="text-foreground">{pad(step + 1)}</span> / {pad(STEPS.length)}
        </p>
        <div className="flex gap-1">
          {STEPS.map((_, i) => (
            <span key={i} className={"h-1 w-6 rounded-full transition-colors duration-300 " + (i <= step ? "bg-primary" : "bg-border")} />
          ))}
        </div>
      </div>
      <div className="min-h-[15.5rem]">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={step}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? undefined : { opacity: 0, y: -6 }}
            transition={{ duration: 0.18 }}
          >
            <Preview step={step} animate={!reduce} />
          </motion.div>
        </AnimatePresence>
      </div>
      <p className="mt-5 text-[11px] text-muted-foreground">Primer prikaza iz korisničkog naloga</p>
    </div>
  );
}

export function ProcessSection() {
  const [active, setActive] = useState(0);
  const reduce = !!useReducedMotion();
  const itemRefs = useRef<(HTMLLIElement | null)[]>([]);

  // desktop only: the step crossing the middle of the screen becomes active
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    let io: IntersectionObserver | null = null;
    const setup = () => {
      io?.disconnect();
      if (!mq.matches) return;
      io = new IntersectionObserver(
        entries => {
          for (const e of entries) {
            if (e.isIntersecting) setActive(Number((e.target as HTMLElement).dataset.step));
          }
        },
        { rootMargin: "-45% 0px -50% 0px" },
      );
      itemRefs.current.forEach(el => el && io!.observe(el));
    };
    setup();
    mq.addEventListener("change", setup);
    return () => {
      io?.disconnect();
      mq.removeEventListener("change", setup);
    };
  }, []);

  return (
    <section className="py-20 lg:py-28 bg-muted/30 relative z-10">
      <div className="max-w-7xl mx-auto px-4 md:px-6">
        <div className="grid lg:grid-cols-[1.1fr_1fr] gap-12 lg:gap-20 items-start">
          <div>
            <SectionIndex n={3} />
            <h2 className="display-lg mb-5">Kako izgleda saradnja</h2>
            <p className="text-lg text-muted-foreground mb-10 max-w-xl">
              Sa nalogom na sajtu posao pratite sami, bez jurenja producenta porukama. Nalog je besplatan.
            </p>
            <ol>
              {STEPS.map((step, i) => {
                const on = i === active;
                const passed = i < active;
                const last = i === STEPS.length - 1;
                return (
                  <li
                    key={step.title}
                    ref={el => { itemRefs.current[i] = el; }}
                    data-step={i}
                    className="relative grid grid-cols-[2.25rem_1fr] gap-4 lg:py-6 pb-6"
                  >
                    {/* rail: the segment below a step fills once you're past it */}
                    {!last && (
                      <span className="absolute left-[1.0625rem] top-10 lg:top-[3.75rem] bottom-0 w-px bg-border overflow-hidden" aria-hidden="true">
                        <span
                          className="absolute inset-x-0 top-0 bg-primary transition-[height] duration-500 ease-out"
                          style={{ height: passed ? "100%" : "0%" }}
                        />
                      </span>
                    )}
                    <span
                      className={
                        "relative z-[1] w-9 h-9 rounded-full flex items-center justify-center font-mono text-sm tabular-nums transition-colors duration-300 " +
                        (on ? "bg-primary text-primary-foreground" : passed ? "bg-primary/15 text-primary" : "bg-card border border-border text-muted-foreground")
                      }
                    >
                      {passed ? <Check className="w-4 h-4" /> : pad(i + 1)}
                    </span>
                    <div>
                      <button
                        type="button"
                        onClick={() => setActive(i)}
                        className={"text-left text-lg font-semibold pt-1 transition-colors duration-300 " + (on ? "text-foreground" : "text-foreground/60 hover:text-foreground")}
                        aria-expanded={on}
                      >
                        {step.title}
                      </button>
                      <p className={"mt-1 leading-relaxed transition-colors duration-300 " + (on ? "text-muted-foreground" : "text-muted-foreground/60")}>
                        {step.text}
                      </p>
                      {/* mobile: the preview opens under the tapped step */}
                      {on && (
                        <div className="lg:hidden mt-4">
                          <Panel step={i} reduce={reduce} />
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>
            <Link
              href="/kontakt"
              className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary link-sweep underline-offset-4"
            >
              Pošaljite upit
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
          {/* the column stretches to the list's height so the panel can stick */}
          <div className="hidden lg:block self-stretch">
            <div className="sticky top-[calc(50vh-12rem)]">
              <Panel step={active} reduce={reduce} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
