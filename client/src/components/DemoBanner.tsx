import { isDemoMode, exitDemoMode } from "@/lib/demo/mode";

/** Fixed notice while demo mode is on: says the data is invented and offers a way out. */
export function DemoBanner() {
  if (!isDemoMode()) return null;
  return (
    <div
      role="status"
      style={{ viewTransitionName: "demo-banner" }}
      className="fixed left-1/2 -translate-x-1/2 bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[60] flex items-center gap-3 rounded-lg border border-border bg-card px-4 py-2.5 text-sm shadow-lg"
    >
      <span className="font-medium">Demo</span>
      <span className="text-muted-foreground hidden sm:inline">Podaci su izmišljeni, izmene se ne čuvaju.</span>
      <button type="button" onClick={exitDemoMode} className="font-medium text-primary hover:underline underline-offset-4">
        Izađi
      </button>
    </div>
  );
}
