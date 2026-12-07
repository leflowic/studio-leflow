import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { format } from "date-fns";
import { AudioLines, Download, Headphones, ArrowRight } from "lucide-react";
import { PanelCard } from "@/components/ui/panel-card";
import { Button } from "@/components/ui/button";
import { Status } from "@/components/ui/status";
import { useAuth } from "@/hooks/use-auth";

// Dashboard "Flowline" (2026-12-07). Two sides of the plugin in one panel:
// - producer: licence / trial state, installer download, renew link when it runs out
// - client: live streams this account is invited to right now, with a Listen button
// Hidden for accounts that never had a licence and have no live invite.

type FlowlineMe = {
  license: { active: boolean; until: string | null; daysLeft: number; minutesLeft: number; trial: boolean } | null;
  live: { path: string; listeners: number } | null;
  invites: Array<{ id: string; host: string; startedAt: string; path: string }>;
};

const INSTALLER = "/downloads/Flowline-Setup.exe";

function licenceLine(l: NonNullable<FlowlineMe["license"]>) {
  if (!l.active) return l.trial ? "Probni period je istekao." : "Licenca je istekla.";
  if (l.trial) return l.minutesLeft >= 120 ? `Probni period - još ${Math.ceil(l.minutesLeft / 60)} h` : `Probni period - još ${l.minutesLeft} min`;
  const until = l.until ? format(new Date(l.until), "dd.MM.yyyy.") : "";
  return `Važi do ${until} - još ${l.daysLeft} ${l.daysLeft === 1 ? "dan" : "dana"}`;
}

export function FlowlinePanel() {
  const { user } = useAuth();
  const { data } = useQuery<FlowlineMe>({
    queryKey: ["/api/me/flowline"],
    enabled: !!user?.emailVerified,
    refetchInterval: 30_000, // invites appear while a stream is live
  });
  const license = data && !Array.isArray(data) ? data.license : null;
  const invites = data && Array.isArray(data.invites) ? data.invites : [];
  const live = data && !Array.isArray(data) ? data.live : null;
  if (!license && invites.length === 0) return null;

  const endingSoon = !!license?.active && !license.trial && license.daysLeft <= 7;

  return (
    <section id="flowline" className="scroll-mt-24">
      <PanelCard
        icon={AudioLines} iconBg="bg-primary/10" iconColor="text-primary"
        title="Flowline" desc={license ? "Vaš plugin za slušanje uživo" : "Slušanje uživo iz studija"}
        action={<Link href="/flowline" className="text-xs text-primary hover:underline underline-offset-4">O pluginu</Link>}
      >
        <div className="divide-y divide-border/60">
          {invites.map(inv => (
            <div key={inv.id} className="flex items-center gap-4 py-4 first:pt-0 last:pb-0">
              <Headphones className="w-5 h-5 text-primary shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium truncate">{inv.host} vas poziva da slušate</p>
                <Status tone="live" className="mt-1">Uživo</Status>
              </div>
              <Button asChild size="sm">
                <Link href={inv.path}>Slušaj</Link>
              </Button>
            </div>
          ))}

          {license && (
            <div className="flex flex-col sm:flex-row sm:items-center gap-4 py-4 first:pt-0 last:pb-0">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-3 flex-wrap">
                  <p className="text-sm font-medium">{license.trial ? "Probna licenca" : "Licenca"}</p>
                  {live
                    ? <Status tone="live">Prenos je uživo</Status>
                    : <Status tone={license.active ? (endingSoon ? "pending" : "positive") : "neutral"}>{license.active ? "Aktivna" : "Istekla"}</Status>}
                </div>
                <p className="text-xs text-muted-foreground mt-1">
                  {licenceLine(license)}
                  {live && <> · slušalaca: <span className="font-mono text-foreground">{live.listeners}</span></>}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                {(!license.active || license.trial || endingSoon) && (
                  <Button asChild size="sm" variant={license.active ? "outline" : "default"}>
                    <Link href="/flowline#cena">{license.active ? "Produžite" : "Nabavite licencu"} <ArrowRight className="w-4 h-4" /></Link>
                  </Button>
                )}
                <Button asChild size="sm" variant="outline">
                  <a href={INSTALLER} download><Download className="w-4 h-4" /> Installer</a>
                </Button>
              </div>
            </div>
          )}
        </div>
      </PanelCard>
    </section>
  );
}
