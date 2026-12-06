import { useEffect, useRef, useState } from "react";
import { PLATFORM_ICONS } from "@/lib/platform-icons";
import { cn } from "@/lib/utils";

// Loudness map (owner, 2026-12-06: "a rare but professional animation").
// Every streaming service plays music at its own reference loudness and turns
// louder masters down. When the section scrolls into view each service's
// marker slides from the master's level down to where that service plays it,
// and the dB it was turned down counts with it - the motion IS the information.
// Targets are the commonly cited normalization references (integrated LUFS);
// Amazon publishes no number, so it's left out rather than guessed.

const SERVICES: { slug: string; target: number }[] = [
  { slug: "spotify", target: -14 },
  { slug: "youtubemusic", target: -14 },
  { slug: "tidal", target: -14 },
  { slug: "deezer", target: -15 },
  { slug: "applemusic", target: -16 },
];

const MASTERS = [
  { id: "loud", label: "Glasan master", lufs: -8 },
  { id: "ready", label: "Pripremljen master", lufs: -14 },
] as const;

const MIN = -20;
const MAX = -6;
const AXIS = [-20, -18, -16, -14, -12, -10, -8, -6];
const pos = (v: number) => `${((v - MIN) / (MAX - MIN)) * 100}%`;
const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

/** Counts a number toward `to`, in step with the marker's slide. */
function useCountTo(to: number, delay: number) {
  const [value, setValue] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    if (prefersReducedMotion()) {
      from.current = to;
      setValue(to);
      return;
    }
    const start = from.current;
    let raf = 0;
    const t0 = performance.now() + delay;
    const tick = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - t0) / 900));
      const eased = 1 - Math.pow(1 - p, 3);
      const v = start + (to - start) * eased;
      from.current = v;
      setValue(v);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, delay]);
  return value;
}

function ServiceRow({ slug, target, master, live, index }: { slug: string; target: number; master: number; live: boolean; index: number }) {
  const icon = PLATFORM_ICONS.find(i => i.slug === slug);
  // services only turn loud masters down here; a quieter one plays as it is
  const out = live ? Math.min(master, target) : master;
  const delay = index * 70;
  const cut = useCountTo(out - master, delay);
  const transition = { transitionDuration: "900ms", transitionTimingFunction: EASE, transitionDelay: `${delay}ms` };
  const rounded = Math.round(cut * 10) / 10;

  return (
    <li className="grid grid-cols-[8.75rem_1fr_4rem] sm:grid-cols-[10rem_1fr_5.5rem] items-center gap-3 sm:gap-5 py-3.5">
      <div className="flex items-center gap-2.5 min-w-0">
        {icon && (
          <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-muted-foreground" fill="currentColor" aria-hidden="true">
            <path d={icon.path} />
          </svg>
        )}
        <span className="text-sm font-medium truncate">{icon?.name ?? slug}</span>
      </div>

      <div className="relative h-6" aria-hidden="true">
        <div className="absolute inset-x-0 top-1/2 h-px bg-border" />
        {/* the service's reference level */}
        <div className="absolute top-0.5 bottom-0.5 w-px bg-foreground/35" style={{ left: pos(target) }} />
        {/* how far the master gets turned down */}
        <div
          className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-sm bg-primary/25 transition-[left,width] motion-reduce:transition-none"
          style={{ left: pos(out), width: `calc(${pos(master)} - ${pos(out)})`, ...transition }}
        />
        {/* the master as delivered */}
        <div
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border border-muted-foreground/60 bg-background transition-[left] duration-300 motion-reduce:transition-none"
          style={{ left: pos(master) }}
        />
        {/* where the service plays it */}
        <div
          className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary transition-[left] motion-reduce:transition-none"
          style={{ left: pos(out), ...transition }}
        />
      </div>

      <span className={cn("font-mono text-sm text-right", rounded < 0 ? "text-foreground" : "text-muted-foreground")}>
        {rounded < 0 ? `${rounded.toFixed(1)} dB` : "0 dB"}
      </span>
    </li>
  );
}

export function PlatformStrip() {
  const [masterId, setMasterId] = useState<(typeof MASTERS)[number]["id"]>("loud");
  const [live, setLive] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const master = MASTERS.find(m => m.id === masterId)!.lufs;

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!("IntersectionObserver" in window)) { setLive(true); return; }
    const io = new IntersectionObserver(([e]) => {
      if (e?.isIntersecting) { setLive(true); io.disconnect(); }
    }, { threshold: 0.45 });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <section className="relative z-10 bg-background border-b border-border/40 py-20 md:py-28" aria-labelledby="loudness-title">
      <div className="max-w-5xl mx-auto px-4 sm:px-6">
        <div className="grid gap-6 md:grid-cols-[1fr_auto] md:items-end mb-10">
          <div className="max-w-2xl">
            <h2 id="loudness-title" className="heading-md">Svaki servis pušta pesmu na svojoj jačini</h2>
            <p className="mt-4 text-muted-foreground leading-relaxed">
              Preglasan master striming servis samo stiša, a kompresija kojom je postao glasan ostaje u zvuku.
              Zato svaki master pripremamo za objavu.
            </p>
          </div>
          <div role="radiogroup" aria-label="Jačina mastera" className="inline-flex self-start md:self-end rounded-lg border border-border p-1 gap-1">
            {MASTERS.map(m => (
              <button
                key={m.id}
                type="button"
                role="radio"
                aria-checked={masterId === m.id}
                onClick={() => setMasterId(m.id)}
                className={cn(
                  "h-8 rounded-md px-3 text-[13px] font-medium transition-colors duration-150",
                  masterId === m.id ? "bg-muted text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {m.label} <span className="font-mono text-muted-foreground ml-1">{m.lufs}</span>
              </button>
            ))}
          </div>
        </div>

        <div ref={ref}>
          <ul className="divide-y divide-border/60 border-y border-border/60">
            {SERVICES.map((s, i) => (
              <ServiceRow key={s.slug} {...s} master={master} live={live} index={i} />
            ))}
          </ul>

          {/* LUFS axis, aligned with the track column */}
          <div className="grid grid-cols-[8.75rem_1fr_4rem] sm:grid-cols-[10rem_1fr_5.5rem] gap-3 sm:gap-5 pt-3" aria-hidden="true">
            <span className="font-mono text-[11px] text-muted-foreground">LUFS</span>
            <div className="relative h-4">
              {AXIS.map(v => (
                <span
                  key={v}
                  className={cn("absolute -translate-x-1/2 font-mono text-[11px] text-muted-foreground", v % 4 !== 0 && "hidden sm:inline")}
                  style={{ left: pos(v) }}
                >
                  {v}
                </span>
              ))}
            </div>
            <span className="font-mono text-[11px] text-muted-foreground text-right">stišano</span>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full border border-muted-foreground/60" />Master kakav je predat</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-3 rounded-full bg-primary" />Kako ga servis pušta</span>
          <span className="inline-flex items-center gap-2"><span className="h-3 w-px bg-foreground/35" />Referentna jačina servisa</span>
          <span className="sm:ml-auto">Približne vrednosti, servisi ih povremeno menjaju.</span>
        </div>
      </div>
    </section>
  );
}
