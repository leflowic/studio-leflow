import { Link } from "wouter";
import { ArrowRight } from "lucide-react";
import { SectionIndex } from "@/components/home/HomeSections";
import phoneSr from "@/assets/flowline/phone-sr.webp";

// Homepage section for Flowline. Pitched to the studio's clients (artists): they
// hear their mix live from home while it's being made. Producers get one quiet
// line at the bottom pointing to /flowline. No price here (prices only on
// /flowline), no button (the page's one booking CTA stays the main action),
// and the picture is the real listening page, not a mock-up.
const POINTS = [
  { t: "Bez aplikacije", d: "Dobijete link, prijavite se nalogom sa sajta i pritisnete Slušaj." },
  { t: "Komentar stiže odmah", d: "Napišete „vokal malo glasnije“ i producent to vidi u studiju, dok radi." },
  { t: "Slušate samo vi", d: "Link radi samo za naloge koje studio pozove." },
];

export function FlowlineSection() {
  return (
    <section className="py-20 lg:py-28 bg-background relative z-10" aria-labelledby="home-flowline-title">
      <div className="max-w-6xl mx-auto px-4 md:px-6">
        <div className="grid lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] gap-12 lg:gap-20 items-center">
          <div>
            <SectionIndex n={4} />
            <h2 id="home-flowline-title" className="display-lg">Miks slušate uživo</h2>
            <p className="mt-5 text-lg text-muted-foreground leading-relaxed max-w-xl">
              Ne morate da budete u studiju da biste čuli kako vaša pesma napreduje. Dok radimo miks, pošaljemo vam link
              i na telefonu čujete isto što i mi, u stereu, svaku izmenu za tren.
            </p>

            <ul className="mt-10 border-t border-border/70">
              {POINTS.map(p => (
                <li key={p.t} className="py-5 border-b border-border/70 grid grid-cols-[1.25rem_1fr] gap-3">
                  <span aria-hidden="true" className="mt-3 h-px w-3 bg-primary" />
                  <div>
                    <p className="font-semibold">{p.t}</p>
                    <p className="mt-1 text-muted-foreground leading-relaxed">{p.d}</p>
                  </div>
                </li>
              ))}
            </ul>

            <p className="mt-8 text-sm text-muted-foreground">
              Producent ste? Isti plugin možete da koristite u svom studiju.{" "}
              <Link href="/flowline" className="inline-flex items-center gap-1 font-semibold text-primary link-sweep" data-testid="link-home-flowline">
                Upoznajte Flowline <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </p>
          </div>

          <div className="flex justify-center lg:justify-end">
            <img
              src={phoneSr}
              alt="Stranica za slušanje uživo na telefonu: prenos je uživo, merač nivoa, jačina zvuka i komentar za studio"
              width={390}
              height={600}
              loading="lazy"
              decoding="async"
              className="w-[260px] md:w-[300px] h-auto rounded-xl border border-border"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
