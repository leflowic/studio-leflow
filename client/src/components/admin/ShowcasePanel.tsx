import { useEffect, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Music2, Plus, X } from "lucide-react";
import type { SmartLink } from "@shared/schema";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

// "Odabrani radovi na početnoj" (owner, 2026-12-06): staff pick which smart
// links appear in the homepage carousel, in what order, and the studio credit
// shown under each ("Snimanje / Mix"). Saved as one ordered list
// (PUT /api/admin/smart-links/showcase), so the draft here is local until
// "Sačuvaj". Lives inside SmartLinksTab (forceMount), so the draft survives
// tab switches.

type Item = { id: number; credit: string };
const MAX = 12;

function fromLinks(links: SmartLink[]): Item[] {
  return links
    .filter(l => l.showcaseOrder != null)
    .sort((a, b) => (a.showcaseOrder ?? 0) - (b.showcaseOrder ?? 0))
    .map(l => ({ id: l.id, credit: l.showcaseCredit ?? "" }));
}

export function ShowcasePanel({ links }: { links: SmartLink[] }) {
  const { toast } = useToast();
  const saved = useMemo(() => fromLinks(links), [links]);
  const [items, setItems] = useState<Item[]>(saved);
  const [dirty, setDirty] = useState(false);
  const [adding, setAdding] = useState<string>("");

  // follow the server until the user starts editing
  useEffect(() => { if (!dirty) setItems(saved); }, [saved, dirty]);

  const byId = useMemo(() => new Map(links.map(l => [l.id, l])), [links]);
  const available = links.filter(l => !items.some(i => i.id === l.id));

  const update = (next: Item[]) => { setItems(next); setDirty(true); };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    update(next);
  };

  const save = useMutation({
    mutationFn: () => apiRequest("PUT", "/api/admin/smart-links/showcase", {
      items: items.map(i => ({ id: i.id, credit: i.credit.trim() || null })),
    }),
    onSuccess: () => {
      setDirty(false);
      queryClient.invalidateQueries({ queryKey: ["/api/admin/smart-links"] });
      queryClient.invalidateQueries({ queryKey: ["/api/smart-links/showcase"] });
      toast({ title: "Sačuvano", description: "Odabrani radovi na početnoj su ažurirani." });
    },
    onError: (e: Error) => toast({ title: "Greška", description: e.message, variant: "destructive" }),
  });

  return (
    <section className="rounded-xl border border-border/70 bg-card">
      <header className="flex flex-wrap items-start justify-between gap-3 px-5 py-4 border-b border-border/60">
        <div>
          <h3 className="text-sm font-semibold">Odabrani radovi na početnoj</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Pesme u karuselu na početnoj strani, ovim redom. Prva je u sredini. Bez izabranih pesama sekcija se ne prikazuje.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => { setItems(saved); setDirty(false); }}>
              Poništi
            </Button>
          )}
          <Button size="sm" onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>
            Sačuvaj
          </Button>
        </div>
      </header>

      <ol className="divide-y divide-border/60">
        {items.map((it, i) => {
          const l = byId.get(it.id);
          if (!l) return null;
          return (
            <li key={it.id} className="flex items-center gap-3 px-5 py-3">
              <span className="font-mono text-xs text-primary w-5 shrink-0">{String(i + 1).padStart(2, "0")}</span>
              {l.coverUrl
                ? <img src={l.coverUrl} alt="" className="w-10 h-10 rounded-md object-cover shrink-0" />
                : <span className="w-10 h-10 rounded-md bg-muted flex items-center justify-center shrink-0"><Music2 className="w-4 h-4 text-muted-foreground" /></span>}
              <div className="min-w-0 flex-1 sm:flex-none sm:w-56">
                <p className="text-sm font-medium truncate">{l.title}</p>
                <p className="text-xs text-muted-foreground truncate">{l.artist}</p>
              </div>
              <Input
                value={it.credit}
                onChange={e => update(items.map(x => (x.id === it.id ? { ...x, credit: e.target.value } : x)))}
                placeholder="Kredit, npr. Snimanje / Mix"
                maxLength={60}
                className="hidden sm:block flex-1 h-9"
                aria-label={`Kredit za ${l.title}`}
              />
              <div className="flex items-center gap-1 shrink-0">
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Pomeri gore"><ArrowUp /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label="Pomeri dole"><ArrowDown /></Button>
                <Button variant="ghost" size="icon-sm" onClick={() => update(items.filter(x => x.id !== it.id))} aria-label="Ukloni sa početne"><X /></Button>
              </div>
            </li>
          );
        })}
        {items.length === 0 && (
          <li className="px-5 py-6 text-sm text-muted-foreground">Nijedna pesma još nije izabrana.</li>
        )}
      </ol>

      {items.length < MAX && available.length > 0 && (
        <div className="flex items-center gap-2 px-5 py-4 border-t border-border/60">
          <Select value={adding} onValueChange={setAdding}>
            <SelectTrigger className="h-9 max-w-sm"><SelectValue placeholder="Izaberite pesmu" /></SelectTrigger>
            <SelectContent>
              {available.map(l => (
                <SelectItem key={l.id} value={String(l.id)}>{l.title} - {l.artist}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            variant="outline" size="sm" disabled={!adding}
            onClick={() => { update([...items, { id: Number(adding), credit: "" }]); setAdding(""); }}
          >
            <Plus /> Dodaj
          </Button>
        </div>
      )}
    </section>
  );
}
