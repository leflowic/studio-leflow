import { PLATFORM_ICONS } from "@/lib/platform-icons";

// Streaming platforms the master is prepared for. Static on purpose: an
// endlessly scrolling logo strip is a template-site tell (owner, 2026-12).

function Row({ hidden = false }: { hidden?: boolean }) {
  return (
    <ul className="flex shrink-0 items-center gap-12 pr-12" aria-hidden={hidden || undefined}>
      {PLATFORM_ICONS.map(icon => (
        <li key={icon.slug} className="flex items-center gap-2.5 text-muted-foreground/80 hover:text-foreground transition-colors">
          <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="currentColor" role="img" aria-label={icon.name}>
            <path d={icon.path} />
          </svg>
          <span className="text-[15px] font-medium whitespace-nowrap">{icon.name}</span>
        </li>
      ))}
    </ul>
  );
}

export function PlatformStrip() {
  return (
    <section className="relative z-10 bg-background border-b border-border/40 py-10" aria-label="Striming servisi">
      <p className="text-center text-sm text-muted-foreground mb-7 px-4">
        Master pripremljen za objavu na striming servisima
      </p>
      <div className="max-w-5xl mx-auto px-4 [&_ul]:flex-wrap [&_ul]:justify-center [&_ul]:gap-x-10 [&_ul]:gap-y-5 [&_ul]:pr-0 [&_ul]:shrink">
        <Row />
      </div>
    </section>
  );
}
