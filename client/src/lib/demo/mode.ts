// Demo mode: /demo opens the admin panel and dashboard as a fictional Super
// Admin, for showing the platform to someone outside the studio.
//
// How it stays safe:
// - it lives in sessionStorage, so it ends when the tab closes
// - every /api request is answered here first: private areas come only from
//   lib/demo/data.ts (invented data), never from the server
// - writes (POST/PUT/PATCH/DELETE) never leave the browser; they get a
//   Serbian "nothing is saved" error that the UI shows as a toast
// - the few public GETs that do reach the server go without the JWT or
//   cookies, so even on the owner's own browser nothing private comes back
// - the WebSocket never connects (WebSocketContext checks isDemoMode)
import { demoGet, PRIVATE_PREFIXES } from "./data";

const KEY = "leflow_demo";
export const DEMO_BLOCKED = "Ovo je demo. Izmene se ne čuvaju.";

export function isDemoMode(): boolean {
  try {
    return sessionStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function exitDemoMode() {
  try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
  window.location.href = "/";
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** Call once, before the app renders. */
export function installDemoMode() {
  if (window.location.pathname === "/demo") {
    try { sessionStorage.setItem(KEY, "1"); } catch { return; }
    window.history.replaceState(null, "", "/admin");
  }
  if (!isDemoMode()) return;

  const realFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, window.location.origin);
    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) return realFetch(input, init);

    const method = (init?.method || (input instanceof Request ? input.method : "GET")).toUpperCase();

    if (method !== "GET") {
      if (url.pathname === "/api/logout") {
        try { sessionStorage.removeItem(KEY); } catch { /* ignore */ }
        return json(200, { success: true });
      }
      return json(403, { error: DEMO_BLOCKED });
    }

    const fixture = demoGet(url.pathname, url.searchParams);
    if (fixture) return json(fixture.status, fixture.body);

    // private area without a fixture: an empty list, never the real server
    if (PRIVATE_PREFIXES.some(p => url.pathname.startsWith(p))) return json(200, []);

    // public data (CMS, maintenance flag, public news...) without credentials
    const headers = new Headers(init?.headers);
    headers.delete("Authorization");
    return realFetch(url.pathname + url.search, { method: "GET", headers, credentials: "omit" });
  };
}
