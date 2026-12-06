import { useEffect, useState } from "react";
import { PLATFORM_ICONS } from "@/lib/platform-icons";
import { cn } from "@/lib/utils";

// Streaming platforms the master is prepared for, as a hairline grid of
// muted logos. One cell at a time lights up (like a channel indicator on a
// desk) and its name shows in the caption; hovering a cell holds it there.
// No sliding marquee (owner, 2026-12). Static under prefers-reduced-motion.

const SLUGS = ["spotify", "applemusic", "youtubemusic", "deezer", "tidal", "amazonmusic", "soundcloud", "bandcamp"];
const PLATFORMS = SLUGS.map(s => PLATFORM_ICONS.find(i => i.slug === s)).filter(Boolean) as typeof PLATFORM_ICONS;
const STEP_MS = 2200;

export function PlatformStrip() {
  const [active, setActive] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setReduced(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  }, []);

  useEffect(() => {
    if (reduced || hover !== null) return;
    const id = window.setInterval(() => {
      if (!document.hidden) setActive(a => (a + 1) % PLATFORMS.length);
    }, STEP_MS);
    return () => window.clearInterval(id);
  }, [reduced, hover]);

  const lit = hover ?? (reduced ? null : active);

  return (
    <section className="relative z-10 bg-background border-b border-border/40 py-14 md:py-16" aria-label="Striming servisi">
      <div className="max-w-6xl mx-auto px-4 sm:px-6">
        <div className="flex items-baseline justify-between gap-4 mb-6">
          <p className="text-sm text-muted-foreground">Master pripremljen za objavu na</p>
          <p className="h-5 overflow-hidden text-sm font-medium text-foreground">
            <span key={lit ?? "all"} className="block animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
              {lit !== null ? PLATFORMS[lit]?.name : "svim servisima"}
            </span>
          </p>
        </div>

        <ul className="grid grid-cols-4 lg:grid-cols-8 border-l border-t border-border/60" onMouseLeave={() => setHover(null)}>
          {PLATFORMS.map((p, i) => (
            <li
              key={p.slug}
              onMouseEnter={() => setHover(i)}
              className="flex h-20 md:h-24 items-center justify-center border-r border-b border-border/60"
            >
              <svg
                viewBox="0 0 24 24"
                className={cn(
                  "h-7 w-7 md:h-8 md:w-8 transition-colors duration-500",
                  lit === i ? "text-foreground" : "text-muted-foreground/45",
                )}
                fill="currentColor"
                role="img"
                aria-label={p.name}
              >
                <path d={p.path} />
              </svg>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
