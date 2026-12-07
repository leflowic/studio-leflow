import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Music2 } from "lucide-react";
import { Button } from "@/components/ui/button";

// "Odabrani radovi" (owner, 2026-12-06, from leflow-selected-works.html): a 3D
// cover-flow of songs made in the studio. Staff pick the songs, their order
// and the studio credit in admin Smart Links -> "Odabrani radovi na početnoj"
// (GET /api/smart-links/showcase). The motion carries the selection: the
// chosen cover comes to the front, its neighbours turn away to the sides.
// Arrows, side-cover click, swipe and the keyboard all move it; nothing
// rotates on its own. "Poslušajte" opens the song's smart link. No songs
// picked = no section. CSS: .works-* in index.css.
// Cursor tilt (owner asked for it, 2026-12-07 - an explicit exception to the
// "no 3D tilt" rule, this carousel only): the whole rig leans a few degrees
// toward the pointer. Mouse/trackpad only, off for reduced motion; written
// straight to CSS variables so moving the pointer never re-renders React.
// "Next level" (owner, 2026-12-07): the selected cover slides its vinyl out
// (the cover art is the record label; hovering pulls it further and the
// pointer spins it), a light sheen follows the pointer across the front
// cover, and the covers stand on a faint floor reflection.
// Cardboard sleeves (owner, 2026-12-07): each cover is a real 3D box (front,
// back, four edges, opening on the right) with the record inside it. See the
// .works-* comment in index.css for why nothing on it may use opacity/filter.

type Work = { slug: string; title: string; artist: string; coverUrl: string | null; credit: string | null };

const pad = (n: number) => String(n).padStart(2, "0");

export function SelectedWorks() {
  const { data } = useQuery<Work[]>({ queryKey: ["/api/smart-links/showcase"], staleTime: 5 * 60_000 });
  const works = Array.isArray(data) ? data : [];
  const [index, setIndex] = useState(0);
  const [changed, setChanged] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);

  if (works.length === 0) return null;
  const n = works.length;
  const current = Math.min(index, n - 1);
  const w = works[current]!;

  const select = (i: number) => {
    const next = ((i % n) + n) % n;
    if (next === current) return;
    setIndex(next);
    setChanged(c => c + 1);
  };

  // shortest signed distance from the selected cover, so the list wraps around
  const offset = (j: number) => {
    let d = j - current;
    if (n > 2) {
      if (d > n / 2) d -= n;
      if (d < -n / 2) d += n;
    }
    return d;
  };

  return (
    <section
      className="py-20 md:py-28 bg-background relative z-10"
      aria-roledescription="carousel"
      aria-labelledby="works-title"
      onKeyDown={e => {
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          select(current + (e.key === "ArrowRight" ? 1 : -1));
        }
      }}
    >
      <div className="max-w-6xl mx-auto px-4 md:px-6">
        <div className="flex justify-between gap-4 border-t border-border/70 pt-4 font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
          <span className="text-primary"><span className="hidden sm:inline">Studio LeFlow / </span>Portfolio</span>
          <span>Odabrani radovi</span>
        </div>
        <h2 id="works-title" className="display-lg mt-8 max-w-3xl">Zvuk iza kojeg stojimo.</h2>
        <p className="mt-4 text-lg text-muted-foreground max-w-xl">Odabrani muzički projekti nastali u našem studiju.</p>

        <div
          ref={stageRef}
          className="works-stage"
          aria-label="Omoti projekata"
          onPointerMove={e => {
            if (e.pointerType !== "mouse" || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
            const el = stageRef.current;
            if (!el) return;
            const r = el.getBoundingClientRect();
            el.style.setProperty("--mx", (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
            el.style.setProperty("--my", (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
          }}
          onPointerLeave={() => {
            stageRef.current?.style.setProperty("--mx", "0");
            stageRef.current?.style.setProperty("--my", "0");
          }}
          onPointerDown={e => { start.current = { x: e.clientX, y: e.clientY }; swiped.current = false; }}
          onPointerUp={e => {
            if (!start.current) return;
            const dx = e.clientX - start.current.x;
            const dy = e.clientY - start.current.y;
            start.current = null;
            if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
              swiped.current = true;
              select(current + (dx < 0 ? 1 : -1));
            }
          }}
          onPointerCancel={() => { start.current = null; }}
          onClickCapture={e => {
            if (swiped.current) { e.preventDefault(); e.stopPropagation(); swiped.current = false; }
          }}
        >
          <div className="works-rig">
          {works.map((work, j) => {
            const d = offset(j);
            const pos = Math.abs(d) > 1 ? (d < 0 ? "far-left" : "far-right") : String(d);
            return (
              <button
                key={work.slug}
                type="button"
                className="works-cover"
                data-pos={pos}
                tabIndex={Math.abs(d) <= 1 ? 0 : -1}
                aria-hidden={Math.abs(d) > 1 || undefined}
                aria-pressed={d === 0}
                aria-label={d === 0 ? `${work.title}, ${work.artist}` : `Prikaži ${work.title}`}
                onClick={() => select(j)}
              >
                <span className="works-shadow" aria-hidden="true" />
                {work.coverUrl && (
                  <span className="works-reflection" aria-hidden="true" style={{ backgroundImage: `url("${work.coverUrl}")` }} />
                )}
                <span className="works-back" aria-hidden="true" />
                <span className="works-edge works-edge-l" aria-hidden="true" />
                <span className="works-edge works-edge-t" aria-hidden="true" />
                <span className="works-edge works-edge-b" aria-hidden="true" />
                <span className="works-vinyl" aria-hidden="true">
                  <span
                    className="works-vinyl-label"
                    style={work.coverUrl ? { backgroundImage: `url("${work.coverUrl}")` } : undefined}
                  />
                </span>
                <span className="works-edge works-edge-r" aria-hidden="true" />
                <span className="works-art">
                  {work.coverUrl
                    ? <img src={work.coverUrl} alt="" loading="lazy" decoding="async" draggable={false} onError={e => { e.currentTarget.style.visibility = "hidden"; }} />
                    : <span className="flex w-full h-full items-center justify-center bg-muted"><Music2 className="w-10 h-10 text-muted-foreground/60" /></span>}
                  <span className="works-paper absolute" aria-hidden="true" />
                  <span className="works-sheen absolute" aria-hidden="true" />
                  <span className="works-dim absolute" aria-hidden="true" />
                </span>
              </button>
            );
          })}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-[1fr_auto_1fr] items-center gap-5 md:gap-6 min-h-[130px]">
          <div className="order-2 md:order-1">
            <p className="font-mono text-sm text-muted-foreground">
              <span className="text-foreground">{pad(current + 1)}</span> / {pad(n)}
            </p>
            {n > 1 && (
              <div className="mt-3 flex gap-1.5" aria-hidden="true">
                {works.map((_, j) => (
                  <i key={j} className={`h-[2px] w-6 transition-colors duration-300 ${j === current ? "bg-primary" : "bg-border"}`} />
                ))}
              </div>
            )}
          </div>

          <div key={changed} className="works-meta col-span-2 md:col-span-1 order-1 md:order-2 text-center min-w-0" aria-live="polite">
            <h3 className="display-md truncate">{w.title}</h3>
            <p className="mt-1.5 text-muted-foreground">{w.artist}</p>
            {w.credit && <p className="mt-0.5 text-[13px] text-primary">{w.credit}</p>}
          </div>

          {n > 1 && (
            <div className="order-3 flex justify-end gap-2">
              <Button variant="outline" size="icon-lg" onClick={() => select(current - 1)} aria-label="Prethodni projekat"><ArrowLeft /></Button>
              <Button variant="outline" size="icon-lg" onClick={() => select(current + 1)} aria-label="Sledeći projekat"><ArrowRight /></Button>
            </div>
          )}
        </div>

        <div className="mt-6 pt-6 border-t border-border/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <a href={`https://music.studioleflow.com/${w.slug}`} target="_blank" rel="noopener noreferrer">
            <Button size="lg" rollTo="Sve platforme">
              Poslušajte pesmu
              <ArrowRight className="ml-2 w-5 h-5" />
            </Button>
          </a>
          <p className="text-xs text-muted-foreground">Strelice na tastaturi ili prevlačenje menjaju projekat.</p>
        </div>
      </div>
    </section>
  );
}
