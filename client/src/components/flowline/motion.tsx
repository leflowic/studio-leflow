import { useEffect, useLayoutEffect, type ElementType, type ReactNode, type RefObject } from "react";

// Motion for /flowline and the homepage Flowline section (owner asked, 2026-12-07:
// "komercijalno, profesionalno, bez jeftinih gifova"), and /mixprep through the
// MixPrep bridge (owner, 2026-12-07: "prelepa kao /flowline"). The rest of the site keeps
// the "useful motion only" rule.
//
// How it works: the page root gets `.fl-motion` before first paint (so nothing is
// hidden if this never runs), every `[data-reveal]` element gets `data-in` once it
// scrolls into view, and the CSS in index.css (search "/flowline motion") animates
// `.fl-w` words, `.fl-up` blocks, `.fl-draw` hairlines, `.fl-clip` images, the
// `.fl-seq` step line and the `.fl-print` receipt. Everything runs once, transform /
// opacity / clip-path only, and is off with prefers-reduced-motion.

export function useFlowlineMotion(root: RefObject<HTMLElement>) {
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    el.classList.add("fl-motion");
  }, [root]);

  useEffect(() => {
    const el = root.current;
    if (!el || !el.classList.contains("fl-motion")) return;
    const targets = Array.from(el.querySelectorAll<HTMLElement>("[data-reveal]"));
    const io = new IntersectionObserver(
      entries => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          const t = e.target as HTMLElement;
          // two frames, so the hidden state is painted before it animates in
          requestAnimationFrame(() => requestAnimationFrame(() => t.setAttribute("data-in", "")));
          io.unobserve(t);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.12 },
    );
    targets.forEach(t => io.observe(t));
    return () => io.disconnect();
  }, [root]);
}

/** Hero phone drifts a little slower than the page (depth, md+ only). */
export function useParallax(ref: RefObject<HTMLElement>, factor = 0.08, max = 48) {
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const y = Math.min(max, window.scrollY * factor);
      el.style.transform = `translate3d(0, ${-y.toFixed(1)}px, 0)`;
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    update();
    return () => { window.removeEventListener("scroll", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [ref, factor, max]);
}

/** Parallax measured against the element's own position (for sections far down a page):
 *  0 when its centre is at the middle of the screen, up to `max` px either way. */
export function useRelativeParallax(ref: RefObject<HTMLElement>, factor = 0.08, max = 32) {
  useEffect(() => {
    const el = ref.current;
    if (!el || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const r = el.parentElement?.getBoundingClientRect();
      if (!r) return;
      const off = (r.top + r.height / 2 - window.innerHeight / 2) * factor;
      el.style.transform = `translate3d(0, ${Math.max(-max, Math.min(max, off)).toFixed(1)}px, 0)`;
    };
    const onScroll = () => { if (!frame) frame = requestAnimationFrame(update); };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    update();
    return () => { window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll); if (frame) cancelAnimationFrame(frame); };
  }, [ref, factor, max]);
}

/** A heading whose words rise from behind a mask, one after another. */
export function Words({ text, as: Tag = "span", className, delay = 0, ...rest }: {
  text: string; as?: ElementType; className?: string; delay?: number; [k: string]: unknown;
}) {
  const words = text.split(" ");
  return (
    <Tag className={className} style={{ "--d": `${delay}ms` } as React.CSSProperties} {...rest}>
      {words.map((w, i) => (
        <span key={`${i}-${w}`}>
          <span className="fl-w"><span style={{ "--i": i } as React.CSSProperties}>{w}</span></span>
          {i < words.length - 1 ? " " : null}
        </span>
      ))}
    </Tag>
  );
}

/** Shorthand for a fade-up block with a delay (ms). */
export function Up({ children, delay = 0, className = "", as: Tag = "div", ...rest }: {
  children: ReactNode; delay?: number; className?: string; as?: ElementType; [k: string]: unknown;
}) {
  return (
    <Tag className={`fl-up ${className}`} style={{ "--d": `${delay}ms` } as React.CSSProperties} {...rest}>
      {children}
    </Tag>
  );
}
