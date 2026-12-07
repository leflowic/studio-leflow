import { Link } from "wouter";
import { ArrowRight, Phone, Plus, Quote } from "lucide-react";
import * as AccordionPrimitive from "@radix-ui/react-accordion";
import { Button } from "@/components/ui/button";
import { FadeInWhenVisible } from "@/components/motion/FadeIn";
import { EditableText } from "@/components/cms/EditableText";
import { AvatarWithInitials } from "@/components/ui/avatar-with-initials";
import { GoogleIcon } from "@/components/icons/GoogleIcon";
import { FAQ } from "@/lib/faq";

// Homepage blocks in the edo.gg-inspired layout (2026-12): few sections, each
// with one job, centered, big condensed display headings (.display-*), key
// facts marked with .hl, backgrounds alternating instead of borders.
// "Refined Industrial Editorial" pass (owner, 2026-12-06): every section is
// numbered with an editorial index (SectionIndex), and content sits in open
// layouts divided by hairlines instead of boxed cards.
// See docs/features/content-seo.md.

type GetCms = (section: string, key: string, fallback?: string) => string;


/** Editorial section number ("01") in Geist Mono, oak, above a section heading. */
export function SectionIndex({ n, className = "" }: { n: number; className?: string }) {
  return (
    <p aria-hidden="true" className={`font-mono text-xs tracking-[0.2em] text-primary mb-4 ${className}`}>
      {String(n).padStart(2, "0")}
    </p>
  );
}

function SectionTitle({ children, sub, index }: { children: React.ReactNode; sub?: React.ReactNode; index?: number }) {
  return (
    <div className="text-center mb-12 md:mb-16">
      {index != null && <SectionIndex n={index} />}
      <h2 className="display-lg">{children}</h2>
      {sub && <p className="mt-5 text-lg text-muted-foreground max-w-2xl mx-auto">{sub}</p>}
    </div>
  );
}

export function AboutStudio() {
  return (
    <section className="py-20 md:py-28 bg-muted/40 relative z-10">
      <div className="max-w-5xl mx-auto px-4 md:px-6 text-center">
        <FadeInWhenVisible>
          <SectionIndex n={1} />
          <h2 className="display-lg">O studiju</h2>
          <p className="mt-8 text-xl md:text-[1.75rem] font-medium leading-[1.45] text-foreground/90">
            Studio LeFlow je muzički studio u Beogradu. <span className="hl">Od 2020.</span> snimamo vokale, radimo{" "}
            <span className="hl">mix i master</span> i pravimo instrumentale po meri. Vokal ide kroz{" "}
            <strong className="font-semibold text-foreground">Warm Audio WA-47</strong> i{" "}
            <strong className="font-semibold text-foreground">Apollo Twin X</strong>, a svaka usluga ima{" "}
            <span className="hl">2 besplatne revizije</span>.
          </p>
          <Link
            href="/tim"
            className="mt-10 inline-flex items-center gap-1.5 text-sm font-semibold text-primary link-sweep underline-offset-4"
          >
            Upoznajte tim <ArrowRight className="w-4 h-4" />
          </Link>
        </FadeInWhenVisible>
      </div>
    </section>
  );
}

type Offer = { kicker: string; title: string; description: string; features: string[]; need: string };

export function ServiceOffers({ offers }: { offers: Offer[] }) {
  return (
    <section id="usluge" className="pb-20 md:pb-28 pt-4 md:pt-6 bg-muted/40 relative z-10">
      <div className="max-w-6xl mx-auto px-4 md:px-6">
        <FadeInWhenVisible>
          <SectionTitle index={2}>Usluge</SectionTitle>
          {/* open columns divided by hairlines, not boxed cards */}
          <div className="grid md:grid-cols-3 border-y border-border/70 md:divide-x divide-y md:divide-y-0 divide-border/70">
            {offers.map(o => (
              <article
                key={o.title}
                className="flex flex-col"
                data-testid={`card-service-${o.kicker}`}
              >
                <div className="px-1 md:px-7 pt-8 md:pt-9">
                  <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">{o.kicker}</p>
                  <h3 className="display-md mt-3">{o.title}</h3>
                  <p className="mt-3 text-[15px] leading-relaxed text-foreground/80">{o.description}</p>
                  <Link
                    href="/kontakt"
                    className="mt-6 inline-flex items-center gap-1.5 text-sm font-semibold text-primary link-sweep underline-offset-4"
                  >
                    Pošaljite upit <ArrowRight className="w-4 h-4" />
                  </Link>
                </div>
                <div className="px-1 md:px-7 pt-7 pb-8 md:pb-9 flex flex-col flex-1">
                  <p className="text-sm font-semibold">Šta dobijate</p>
                  <ul className="mt-3 space-y-2.5 text-[14px] text-foreground/85">
                    {o.features.map(f => (
                      <li key={f} className="flex gap-2.5">
                        <span aria-hidden="true" className="mt-[0.7em] w-3 h-px bg-primary shrink-0" />
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-auto pt-6 text-[13px] leading-relaxed text-muted-foreground">
                    <span className="font-semibold text-foreground">Šta nam treba od vas:</span> {o.need}
                  </p>
                </div>
              </article>
            ))}
          </div>
          <div className="mt-10 text-center">
            <Link
              href="/usluge"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-primary link-sweep underline-offset-4"
            >
              Detaljno o uslugama <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </FadeInWhenVisible>
      </div>
    </section>
  );
}

type Testimonial = { id: number; text: string; createdAt: string; username: string; avatarUrl: string | null };

function Byline({ t }: { t: Testimonial }) {
  return (
    <figcaption className="mt-6 flex items-center gap-3">
      <AvatarWithInitials src={t.avatarUrl} name={t.username} className="w-8 h-8" />
      <span className="text-sm">
        <span className="font-semibold">{t.username}</span>
        <span className="text-muted-foreground ml-2">
          {new Date(t.createdAt).toLocaleDateString("sr-Latn", { month: "long", year: "numeric" })}
        </span>
      </span>
    </figcaption>
  );
}

const GOOGLE_REVIEWS = "https://www.google.com/search?q=Studio+LeFlow+Beograd";

/** Real client testimonials (admin "Utisci") as a bento: the first one large. */
export function ClientVoices({ testimonials }: { testimonials: Testimonial[] }) {
  const [lead, ...rest] = testimonials;
  return (
    <section className="py-20 md:py-28 bg-background relative z-10">
      <div className="max-w-6xl mx-auto px-4 md:px-6">
        <FadeInWhenVisible>
          <SectionTitle index={5} sub={!lead ? "Recenzije su na Google-u, gde ih ne možemo menjati ni birati." : undefined}>
            Šta kažu klijenti
          </SectionTitle>

          {lead && (
            <div className="grid md:grid-cols-2 gap-5">
              <figure className={`rounded-xl bg-muted/50 p-7 md:p-9 flex flex-col ${rest.length > 1 ? "md:row-span-2" : ""}`}>
                <Quote className="w-9 h-9 text-primary fill-primary/20" />
                <blockquote className="mt-6 text-xl md:text-2xl leading-snug font-medium text-foreground/90 flex-1">
                  {lead.text}
                </blockquote>
                <Byline t={lead} />
              </figure>
              {rest.slice(0, 4).map(t => (
                <figure key={t.id} className="rounded-xl bg-muted/50 p-6 md:p-7 flex flex-col">
                  <Quote className="w-6 h-6 text-primary fill-primary/20" />
                  <blockquote className="mt-4 text-[15px] leading-relaxed text-foreground/85 flex-1">{t.text}</blockquote>
                  <Byline t={t} />
                </figure>
              ))}
            </div>
          )}

          <div className="mt-10 text-center">
            <a href={GOOGLE_REVIEWS} target="_blank" rel="noopener noreferrer">
              <Button size="lg" variant="outline" className="gap-2" rollTo="Šta kažu klijenti">
                <GoogleIcon className="w-4 h-4" />
                Recenzije na Google-u
                <ArrowRight className="w-4 h-4" />
              </Button>
            </a>
          </div>
        </FadeInWhenVisible>
      </div>
    </section>
  );
}

export function HomeFaq() {
  return (
    <section className="py-20 md:py-28 bg-muted/40 relative z-10">
      <div className="max-w-3xl mx-auto px-4 md:px-6">
        <FadeInWhenVisible>
          <SectionTitle index={6}>Česta pitanja</SectionTitle>
          {/* an indexed list with hairlines, not a stack of boxes */}
          <AccordionPrimitive.Root type="single" collapsible className="border-t border-border/70">
            {FAQ.map((f, i) => (
              <AccordionPrimitive.Item key={f.q} value={`q${i}`} className="border-b border-border/70">
                <AccordionPrimitive.Header>
                  <AccordionPrimitive.Trigger className="group w-full flex items-center gap-4 md:gap-6 py-5 md:py-6 text-left font-semibold text-[15px] md:text-base hover:text-primary transition-colors">
                    <span aria-hidden="true" className="font-mono text-xs text-primary tabular-nums w-6 shrink-0">{String(i + 1).padStart(2, "0")}</span>
                    <span className="flex-1">{f.q}</span>
                    <Plus className="w-4 h-4 text-primary shrink-0 transition-transform duration-200 group-data-[state=open]:rotate-45" />
                  </AccordionPrimitive.Trigger>
                </AccordionPrimitive.Header>
                <AccordionPrimitive.Content className="overflow-hidden data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down">
                  <p className="pl-10 md:pl-12 pr-8 pb-6 text-muted-foreground leading-relaxed">{f.a}</p>
                </AccordionPrimitive.Content>
              </AccordionPrimitive.Item>
            ))}
          </AccordionPrimitive.Root>
        </FadeInWhenVisible>
      </div>
    </section>
  );
}

export function ClosingCta({ getCms }: { getCms: GetCms }) {
  return (
    <section className="py-24 md:py-32 bg-background relative z-10">
      <div className="max-w-4xl mx-auto px-4 md:px-6 text-center">
        <FadeInWhenVisible>
          <EditableText
            page="home"
            section="cta"
            contentKey="title"
            value={getCms("cta", "title", "Zakažite termin")}
            as="h2"
            className="display-lg"
          />
          <EditableText
            page="home"
            section="cta"
            contentKey="description"
            value={getCms("cta", "description", "Pozovite ili pišite - besplatna konsultacija, bez obaveze")}
            as="p"
            className="mt-5 text-lg text-muted-foreground max-w-xl mx-auto"
          />
          <div className="mt-10 flex flex-col sm:flex-row gap-4 justify-center items-center">
            <Link href="/kontakt">
              <Button size="lg" className={`text-base`} rollTo="Odgovor u 24h" data-testid="button-cta-book">
                Zakažite termin
                <ArrowRight className="ml-2 w-5 h-5" />
              </Button>
            </Link>
            <a
              href="tel:+381637347023"
              className="inline-flex items-center gap-2 text-base font-semibold text-foreground/80 hover:text-primary transition-colors px-4 py-3"
              data-testid="button-cta-call"
            >
              <Phone className="w-4 h-4" />
              ili pozovite +381 63 734 7023
            </a>
          </div>
        </FadeInWhenVisible>
      </div>
    </section>
  );
}
