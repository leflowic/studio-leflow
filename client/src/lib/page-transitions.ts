// Page-to-page transitions (owner, 2026-12-06), built on the View Transitions
// API. Motion here carries information, per the "useful motion only" rule:
//
// - the header never moves, so it reads as the frame, not part of the page
// - the direction says where you went in the site's hierarchy, counted by
//   path depth: deeper (/news -> /news/x) slides in from the right, up a
//   level slides in from the left, a sibling section just crossfades
// - a cover image the user clicked (news cards: data-vt-cover) morphs into
//   the cover of the page it opens (data-vt-cover-target)
//
// Only link/navigate() pushes animate. Back/forward stays instant: mobile
// browsers run their own swipe animation there, and two at once looks broken.
// Browsers without the API, and prefers-reduced-motion, get the old plain
// switch (the .page-transition fade in index.css).
import { flushSync } from "react-dom";
import { navigate as browserNavigate, useBrowserLocation } from "wouter/use-browser-location";

type NavOpts = Parameters<typeof browserNavigate>[1];

let lastClick: { el: Element; at: number } | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "click",
    e => { if (e.target instanceof Element) lastClick = { el: e.target, at: Date.now() }; },
    true,
  );
}

const depth = (path: string) => (path.split(/[?#]/)[0] ?? "").split("/").filter(Boolean).length;

const waitFor = (ok: () => boolean, ms: number) =>
  new Promise<void>(resolve => {
    const start = Date.now();
    const tick = () => (ok() || Date.now() - start > ms ? resolve() : setTimeout(tick, 25));
    tick();
  });

function canAnimate() {
  return (
    typeof document !== "undefined" &&
    "startViewTransition" in document &&
    document.visibilityState === "visible" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function transitionNavigate(to: string | URL, opts?: NavOpts) {
  const target = new URL(String(to), window.location.href);
  const from = window.location.pathname;
  if (!canAnimate() || target.pathname === from || target.origin !== window.location.origin) {
    browserNavigate(to, opts);
    return;
  }

  const root = document.documentElement;
  const d = depth(target.pathname) - depth(from);
  root.dataset.vt = d > 0 ? "forward" : d < 0 ? "back" : "lateral";

  // the clicked cover, if the click was on a link that has one
  const click = lastClick && Date.now() - lastClick.at < 1000 ? lastClick.el : null;
  const source = click?.closest("a")?.querySelector<HTMLElement>("[data-vt-cover]") ?? null;
  if (source) source.style.viewTransitionName = "vt-cover";

  let morphTarget: HTMLElement | null = null;
  const transition = (document as Document & { startViewTransition: (cb: () => Promise<void>) => { finished: Promise<void> } })
    .startViewTransition(async () => {
      if (source) source.style.viewTransitionName = "";
      flushSync(() => browserNavigate(to, opts));
      // let a lazy route chunk (and, for a morph, the cover) arrive before the
      // new state is captured; the old page stays on screen meanwhile
      await waitFor(
        () => !document.querySelector("[data-route-loading]") && (!source || !!document.querySelector("[data-vt-cover-target]")),
        source ? 800 : 600,
      );
      morphTarget = source ? document.querySelector<HTMLElement>("[data-vt-cover-target]") : null;
      if (morphTarget) morphTarget.style.viewTransitionName = "vt-cover";
    });

  transition.finished.finally(() => {
    delete root.dataset.vt;
    if (morphTarget) morphTarget.style.viewTransitionName = "";
  });
}

/** wouter location hook: the browser location, with animated navigation. */
export function useTransitionLocation(): [string, typeof transitionNavigate] {
  const [location] = useBrowserLocation();
  return [location, transitionNavigate];
}
