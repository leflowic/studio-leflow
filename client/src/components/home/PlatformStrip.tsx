import { PLATFORM_ICONS } from "@/lib/platform-icons";

// Streaming platforms as one slowly scrolling line (owner asked for it back,
// 2026-12-06). Muted monochrome logos, pauses on hover, edges fade out,
// stands still under prefers-reduced-motion. The list is rendered twice so
// the -50% translate loops seamlessly.

const SLUGS = ["spotify", "applemusic", "youtubemusic", "deezer", "tidal", "amazonmusic", "soundcloud", "bandcamp", "audiomack", "pandora"];
const PLATFORMS = SLUGS.map(s => PLATFORM_ICONS.find(i => i.slug === s)).filter(Boolean) as typeof PLATFORM_ICONS;

function Row({ hidden = false }: { hidden?: boolean }) {
  return (
    <ul className="flex shrink-0 items-center gap-14 pr-14" aria-hidden={hidden || undefined}>
      {PLATFORMS.map(p => (
        <li key={p.slug} className="flex items-center gap-2.5 text-muted-foreground/70 transition-colors duration-150 hover:text-foreground">
          <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" fill="currentColor" role={hidden ? undefined : "img"} aria-label={hidden ? undefined : p.name}>
            <path d={p.path} />
          </svg>
          <span className="text-[15px] font-medium whitespace-nowrap">{p.name}</span>
        </li>
      ))}
    </ul>
  );
}

export function PlatformStrip() {
  return (
    <section className="relative z-10 bg-background border-b border-border/40 py-10" aria-label="Striming servisi">
      <div className="group relative overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_8%,black_92%,transparent)]">
        <div className="flex w-max animate-platform-marquee group-hover:[animation-play-state:paused] motion-reduce:animate-none">
          <Row />
          <Row hidden />
        </div>
      </div>
    </section>
  );
}
