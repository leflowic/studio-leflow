import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ShieldCheck, Download, ExternalLink, Loader2 } from "lucide-react";
import { PanelCard } from "@/components/ui/panel-card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useToast } from "@/hooks/use-toast";
import { getAuthToken } from "@/lib/queryClient";

// Dashboard "Sertifikati" (2026-12-07): "Zaštita prava" certificates the studio
// assigned to this account in admin. Same actions as licences: PDF + public check.

type Certificate = { id: number; certificateNumber: string; assetType: string; title: string; creatorName: string; verificationHash: string; createdAt: string };

export function CertificatesPanel() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [downloading, setDownloading] = useState<number | null>(null);
  const { data } = useQuery<Certificate[]>({ queryKey: ["/api/user/certificates"], enabled: !!user?.emailVerified });
  const certs = Array.isArray(data) ? data : [];
  if (certs.length === 0) return null;

  async function download(c: Certificate) {
    setDownloading(c.id);
    try {
      const token = getAuthToken();
      const r = await fetch(`/api/user/certificates/${c.id}/download`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      if (!r.ok) throw new Error();
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `sertifikat_${c.certificateNumber.replace(/-/g, "_")}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      toast({ variant: "destructive", title: "Greška", description: "Sertifikat trenutno ne može da se preuzme." });
    } finally {
      setDownloading(null);
    }
  }

  return (
    <PanelCard icon={ShieldCheck} iconBg="bg-primary/10" iconColor="text-primary" title="Sertifikati" desc="Zaštita prava za vaše pesme i brend">
      <div className="space-y-2">
        {certs.map(c => (
          <div key={c.id} className="flex items-center gap-3 p-3 rounded-xl border border-border/40 hover:border-border hover:bg-muted/30 transition-colors">
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium truncate">{c.title}</p>
              <p className="text-xs text-muted-foreground truncate">
                <span className="font-mono">{c.certificateNumber}</span> · {c.assetType === "audio" ? "pesma" : "logo i brend"} · <span className="font-mono">{format(new Date(c.createdAt), "dd.MM.yyyy.")}</span>
              </p>
            </div>
            <div className="flex gap-1 shrink-0">
              <Button variant="ghost" size="icon" className="w-8 h-8" asChild>
                <a href={`/proveri/${c.verificationHash}`} target="_blank" rel="noopener noreferrer" title="Proveri autentičnost" aria-label="Proveri autentičnost">
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </Button>
              <Button variant="ghost" size="icon" className="w-8 h-8" title="Preuzmi PDF" aria-label="Preuzmi PDF" disabled={downloading === c.id} onClick={() => download(c)}>
                {downloading === c.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              </Button>
            </div>
          </div>
        ))}
      </div>
    </PanelCard>
  );
}
