import { Link, useLocation } from "wouter";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SEO } from "@/components/SEO";

// Plain and useful: say what went wrong (with the exact address), then offer
// the pages people most likely wanted. No decoration.
const SUGGESTIONS = [
  { href: "/usluge", label: "Usluge" },
  { href: "/projekti", label: "Projekti" },
  { href: "/news", label: "Novosti" },
  { href: "/kontakt", label: "Kontakt" },
];

export default function NotFound() {
  const [location] = useLocation();

  return (
    <>
      <SEO
        title="404 - Stranica nije pronađena"
        description="Stranica koju tražite ne postoji. Vratite se na početnu stranicu Studio LeFlow."
        keywords={["404", "stranica nije pronađena", "not found"]}
        noIndex
      />

      <div className="min-h-[calc(100vh-160px)] w-full flex items-center justify-center px-4 py-16">
        <div className="w-full max-w-lg">
          <p className="font-mono text-sm text-primary">404</p>
          <h1 className="display-lg mt-3">Stranica nije pronađena</h1>
          <p className="mt-4 text-muted-foreground leading-relaxed">
            Adresa <span className="font-mono text-foreground break-all">{location}</span> ne postoji. Možda je stranica premeštena ili je link pogrešno prepisan.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link href="/">
              <Button size="lg" className="w-full sm:w-auto" rollTo="Nazad na početak" data-testid="button-home">
                Početna stranica
              </Button>
            </Link>
            <Link href="/kontakt">
              <Button variant="outline" size="lg" className="w-full sm:w-auto" rollTo="Pišite nam" data-testid="button-contact">
                Kontaktirajte nas
              </Button>
            </Link>
          </div>

          <div className="mt-12 border-t border-border/60 pt-6">
            <p className="text-sm text-muted-foreground mb-3">Možda ste tražili:</p>
            <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
              {SUGGESTIONS.map(s => (
                <li key={s.href}>
                  <Link href={s.href} className="inline-flex items-center gap-1.5 text-sm font-medium hover:text-primary transition-colors">
                    {s.label} <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </>
  );
}
