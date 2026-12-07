import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { Status, type StatusTone } from "@/components/ui/status";
import { StatTile } from "@/components/ui/stat-tile";
import { PanelCard } from "@/components/ui/panel-card";
import { EmptyState } from "@/components/ui/empty-state";
import { AudioLines, Headphones, KeyRound, Radio, Search, ShieldAlert, SlidersHorizontal, Timer, UserPlus } from "lucide-react";
import { format, formatDistanceToNow } from "date-fns";
import { srLatn } from "date-fns/locale";

// Admin "Flowline" (Super Admin): live streams, licences and trials, and the
// settings server/live-stream.ts reads from the "flowline_config" setting.
// forceMount in admin.tsx: the settings form and date inputs hold local state.
// Every field is guarded - a malformed response must not take the panel down.

type Config = { streaming: boolean; trialEnabled: boolean; trialMinutes: number; trialsPerNetwork: number; maxListeners: number; deviceMoveDays: number };
type Session = { id: string; ownerId: number; ownerName: string; startedAt: string; online: boolean; listeners: string[]; allowed: number; note: string; muted: boolean; url: string };
type Account = {
  id: number; username: string; email: string | null; until: string | null; active: boolean; trial: boolean;
  daysLeft: number; minutesLeft: number; trialStartedAt: string | null; deviceBoundAt: string | null;
};
type Refusal = { at: string; userId: number; username: string; reason: string };
type Overview = {
  config: Config;
  stats: { licences: number; trials: number; expiringSoon: number; trials7: number; trials30: number; live: number; listeners: number };
  sessions: Session[]; accounts: Account[]; refusals: Refusal[];
};
type SiteUser = { id: number; username: string; email?: string | null };

const KEY = ["/api/admin/flowline"];

const REASONS: Record<string, string> = {
  device: "Ovaj računar je već imao probu",
  taken: "Isti hardver ili email je već imao probu",
  network: "Previše proba sa iste mreže",
  email: "Jednokratna email adresa",
  account: "Nalog je već imao probu ili licencu",
  update: "Stara verzija plugina",
  off: "Probe su bile isključene",
};

const day = (iso: string) => format(new Date(iso), "d. M. yyyy.", { locale: srLatn });
const dayTime = (iso: string) => format(new Date(iso), "d. M. 'u' HH:mm", { locale: srLatn });
const isoDay = (d: Date) => d.toLocaleDateString("sv-SE");

function licenceStatus(a: Account): { tone: StatusTone; label: string } {
  if (a.active && a.trial) return { tone: "progress", label: `Proba, još ${a.minutesLeft} min` };
  if (a.active && a.daysLeft <= 7) return { tone: "pending", label: `Ističe za ${a.daysLeft} ${a.daysLeft === 1 ? "dan" : "dana"}` };
  if (a.active) return { tone: "positive", label: "Licenca aktivna" };
  if (a.trial) return { tone: "neutral", label: "Proba istekla" };
  if (a.until) return { tone: "neutral", label: "Licenca istekla" };
  return { tone: "neutral", label: "Bez licence" };
}

export function FlowlineTab() {
  const { toast } = useToast();
  const { data, isLoading, isError } = useQuery<Overview>({
    queryKey: KEY,
    queryFn: async () => (await apiRequest("GET", "/api/admin/flowline")).json(),
    refetchInterval: 10_000,
  });
  const sessions = Array.isArray(data?.sessions) ? data!.sessions : [];
  const accounts = Array.isArray(data?.accounts) ? data!.accounts : [];
  const refusals = Array.isArray(data?.refusals) ? data!.refusals : [];
  const stats = data?.stats;

  const fail = (title: string) => (e: Error) => toast({ title, description: e.message || undefined, variant: "destructive" });
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: KEY });
    queryClient.invalidateQueries({ queryKey: ["/api/admin/users"] });
  };

  // ---- live streams
  const [confirmStop, setConfirmStop] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmStop) return;
    const t = setTimeout(() => setConfirmStop(null), 4000);
    return () => clearTimeout(t);
  }, [confirmStop]);
  const stop = useMutation({
    mutationFn: (id: string) => apiRequest("POST", `/api/admin/flowline/sessions/${id}/stop`),
    onSuccess: () => { setConfirmStop(null); refresh(); toast({ title: "Prenos je zaustavljen", description: "Slušaoci vide da je prenos završen." }); },
    onError: fail("Prenos nije zaustavljen"),
  });

  // ---- licences
  const setLicence = useMutation({
    mutationFn: ({ id, until }: { id: number; until: string | null }) => apiRequest("PATCH", `/api/admin/users/${id}/live-license`, { until }),
    onSuccess: (_d, v) => { refresh(); toast({ title: v.until ? `Licenca važi do ${day(v.until + "T12:00:00")}` : "Licenca je uklonjena" }); },
    onError: fail("Licenca nije sačuvana"),
  });
  const unbind = useMutation({
    mutationFn: (id: number) => apiRequest("DELETE", `/api/admin/users/${id}/live-device`),
    onSuccess: () => { refresh(); toast({ title: "Računar je odvezan", description: "Licenca se vezuje za prvi računar na kom se pokrene prenos." }); },
    onError: fail("Računar nije odvezan"),
  });
  const resetTrial = useMutation({
    mutationFn: (id: number) => apiRequest("POST", `/api/admin/users/${id}/live-trial-reset`),
    onSuccess: () => { refresh(); toast({ title: "Proba je vraćena", description: "Nalog može ponovo da pokrene besplatnu probu." }); },
    onError: fail("Proba nije vraćena"),
  });
  const extend = (a: Account, months: number) => {
    const from = a.until && new Date(a.until).getTime() > Date.now() && !a.trial ? new Date(a.until) : new Date();
    from.setMonth(from.getMonth() + months);
    setLicence.mutate({ id: a.id, until: isoDay(from) });
  };

  const [search, setSearch] = useState("");
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? accounts.filter(a => a.username.toLowerCase().includes(q) || (a.email ?? "").toLowerCase().includes(q)) : accounts;
  }, [accounts, search]);

  // ---- grant to someone new
  const { data: allUsers } = useQuery<SiteUser[]>({ queryKey: ["/api/admin/users"] });
  const [grantQuery, setGrantQuery] = useState("");
  const [grantUser, setGrantUser] = useState<SiteUser | null>(null);
  const [grantDate, setGrantDate] = useState(() => { const d = new Date(); d.setMonth(d.getMonth() + 1); return isoDay(d); });
  const candidates = useMemo(() => {
    const q = grantQuery.trim().toLowerCase();
    if (q.length < 2 || !Array.isArray(allUsers)) return [];
    const have = new Set(accounts.map(a => a.id));
    return allUsers.filter(u => !have.has(u.id) && (u.username.toLowerCase().includes(q) || (u.email ?? "").toLowerCase().includes(q))).slice(0, 6);
  }, [allUsers, accounts, grantQuery]);

  // ---- settings
  const [form, setForm] = useState<Config | null>(null);
  useEffect(() => { if (data?.config && !form) setForm(data.config); }, [data?.config, form]);
  const dirty = !!form && !!data?.config && JSON.stringify(form) !== JSON.stringify(data.config);
  const saveConfig = useMutation({
    mutationFn: async (c: Config) => (await apiRequest("PATCH", "/api/admin/flowline/config", c)).json(),
    onSuccess: (r: { config: Config }) => {
      setForm(r.config);
      refresh();
      toast({ title: "Podešavanja su sačuvana", description: r.config.streaming ? "Važe odmah." : "Prenosi su isključeni, oni koji su trajali su zaustavljeni." });
    },
    onError: fail("Podešavanja nisu sačuvana"),
  });
  const num = (k: keyof Config) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => (f ? { ...f, [k]: Number(e.target.value) } : f));

  if (isLoading) return <div className="space-y-3">{[1, 2, 3].map(i => <Skeleton key={i} className="h-24 rounded-xl" />)}</div>;
  if (isError || !data) return <p className="text-sm text-destructive">Flowline podaci nisu učitani. Osvežite stranicu.</p>;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl font-semibold">Flowline</h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-2xl">
          Prenosi uživo, licence i besplatne probe za plugin. Podaci se osvežavaju na 10 sekundi.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile icon={Radio} iconBg="bg-primary/10" iconColor="text-primary" label="Prenosi uživo" value={stats?.live ?? 0} sub={`${sessions.length - (stats?.live ?? 0)} sa prekinutom vezom`} />
        <StatTile icon={Headphones} iconBg="bg-primary/10" iconColor="text-primary" label="Slušaoci sada" value={stats?.listeners ?? 0} />
        <StatTile icon={KeyRound} iconBg="bg-primary/10" iconColor="text-primary" label="Aktivne licence" value={stats?.licences ?? 0} sub={`${stats?.expiringSoon ?? 0} ističe za 7 dana`} />
        <StatTile icon={Timer} iconBg="bg-primary/10" iconColor="text-primary" label="Probe u toku" value={stats?.trials ?? 0} sub={`${stats?.trials7 ?? 0} za 7 dana, ${stats?.trials30 ?? 0} za 30`} />
      </div>

      {/* live now */}
      <PanelCard title="Uživo sada" desc="Prenosi koji upravo traju" icon={Radio} iconBg="bg-primary/10" iconColor="text-primary" bodyClassName="p-0">
        {sessions.length === 0 ? (
          <div className="p-6"><EmptyState compact icon={AudioLines} text="Trenutno niko ne prenosi" sub="Kad neko pokrene prenos, pojaviće se ovde." /></div>
        ) : (
          <ul className="divide-y divide-border">
            {sessions.map(s => (
              <li key={s.id} className="px-6 py-4 flex flex-wrap items-start gap-x-6 gap-y-3">
                <div className="min-w-[10rem]">
                  <p className="font-semibold">{s.ownerName}</p>
                  <div className="mt-1.5"><Status tone={s.online ? "live" : "pending"}>{s.online ? (s.muted ? "Uživo, utišano" : "Uživo") : "Veza prekinuta"}</Status></div>
                </div>
                <div className="flex-1 min-w-[14rem] text-sm">
                  <p className="text-muted-foreground">
                    Počeo {formatDistanceToNow(new Date(s.startedAt), { addSuffix: true, locale: srLatn })}
                    {" · "}<span className="font-mono text-foreground">{s.listeners.length}</span> sluša od <span className="font-mono text-foreground">{s.allowed}</span> pozvanih
                  </p>
                  {s.listeners.length > 0 && <p className="mt-1">{s.listeners.join(", ")}</p>}
                  {s.note && <p className="mt-1 text-muted-foreground">Poruka: „{s.note}“</p>}
                </div>
                <Button
                  size="sm"
                  variant={confirmStop === s.id ? "destructive" : "outline"}
                  loading={stop.isPending && stop.variables === s.id}
                  onClick={() => (confirmStop === s.id ? stop.mutate(s.id) : setConfirmStop(s.id))}
                  data-testid={`button-flowline-stop-${s.id}`}
                >
                  {confirmStop === s.id ? "Potvrdi zaustavljanje" : "Zaustavi"}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PanelCard>

      {/* licences and trials */}
      <PanelCard
        title="Licence i probe"
        desc={`${accounts.length} naloga`}
        icon={KeyRound}
        iconBg="bg-primary/10"
        iconColor="text-primary"
        bodyClassName="p-0"
        action={
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
            <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Pretraga" className="h-8 w-40 sm:w-56 pl-8 text-sm" />
          </div>
        }
      >
        {/* grant */}
        <div className="px-6 py-4 border-b border-border bg-muted/30">
          <p className="text-sm font-medium flex items-center gap-2"><UserPlus className="w-4 h-4" /> Dodaj licencu</p>
          {grantUser ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">{grantUser.username}</span>
              <span className="text-sm text-muted-foreground">važi do</span>
              <Input type="date" value={grantDate} onChange={e => setGrantDate(e.target.value)} className="w-[160px] h-8" />
              <Button
                size="sm"
                disabled={!grantDate}
                loading={setLicence.isPending && setLicence.variables?.id === grantUser.id}
                onClick={() => setLicence.mutate({ id: grantUser.id, until: grantDate }, { onSuccess: () => { setGrantUser(null); setGrantQuery(""); } })}
              >
                Sačuvaj
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setGrantUser(null)}>Otkaži</Button>
            </div>
          ) : (
            <div className="mt-3">
              <Input value={grantQuery} onChange={e => setGrantQuery(e.target.value)} placeholder="Korisničko ime ili email" className="h-9 max-w-sm" data-testid="input-flowline-grant" />
              {candidates.length > 0 && (
                <ul className="mt-2 max-w-sm rounded-lg border border-border bg-card divide-y divide-border">
                  {candidates.map(u => (
                    <li key={u.id}>
                      <button type="button" onClick={() => setGrantUser(u)} className="w-full text-left px-3 py-2 text-sm hover:bg-muted/60">
                        <span className="font-medium">{u.username}</span>
                        {u.email && <span className="text-muted-foreground"> · {u.email}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {shown.length === 0 ? (
          <div className="p-6"><EmptyState compact icon={KeyRound} text={search ? "Nema naloga za tu pretragu" : "Još niko nema licencu ni probu"} /></div>
        ) : (
          <ul className="divide-y divide-border">
            {shown.map(a => <AccountRow key={a.id} a={a} busy={setLicence.isPending || unbind.isPending || resetTrial.isPending}
              onDate={until => setLicence.mutate({ id: a.id, until })}
              onExtend={m => extend(a, m)}
              onRemove={() => setLicence.mutate({ id: a.id, until: null })}
              onUnbind={() => unbind.mutate(a.id)}
              onResetTrial={() => resetTrial.mutate(a.id)} />)}
          </ul>
        )}
      </PanelCard>

      <div className="grid lg:grid-cols-2 gap-6 items-start">
        {/* settings */}
        <PanelCard title="Podešavanja" desc="Važe odmah, bez novog izdanja" icon={SlidersHorizontal} iconBg="bg-primary/10" iconColor="text-primary">
          {form && (
            <div className="space-y-5">
              <SwitchRow label="Prenosi" hint="Isključeno: niko ne može da pokrene prenos, a oni koji traju se odmah zaustavljaju." checked={form.streaming} onChange={v => setForm({ ...form, streaming: v })} testId="switch-flowline-streaming" />
              <SwitchRow label="Besplatna proba" hint="Isključeno: nove probe se ne daju, one u toku traju do kraja." checked={form.trialEnabled} onChange={v => setForm({ ...form, trialEnabled: v })} testId="switch-flowline-trial" />
              <div className="grid sm:grid-cols-2 gap-4 pt-1">
                <NumberField label="Trajanje probe" unit="min" value={form.trialMinutes} min={5} max={10080} onChange={num("trialMinutes")} />
                <NumberField label="Proba po mreži, 30 dana" unit="" value={form.trialsPerNetwork} min={1} max={50} onChange={num("trialsPerNetwork")} />
                <NumberField label="Slušalaca po prenosu" unit="" value={form.maxListeners} min={1} max={20} onChange={num("maxListeners")} />
                <NumberField label="Prebacivanje računara" unit="dana" value={form.deviceMoveDays} min={0} max={365} onChange={num("deviceMoveDays")} />
              </div>
              <p className="text-xs text-muted-foreground">
                Svaki slušalac troši oko 0,3 Mb/s upload-a studija (oko 2,3 Mb/s na lossless-u). Trajanje probe važi za nove probe.
              </p>
              <div className="flex gap-2">
                <Button size="sm" disabled={!dirty} loading={saveConfig.isPending} onClick={() => form && saveConfig.mutate(form)} data-testid="button-flowline-save-config">Sačuvaj</Button>
                {dirty && <Button size="sm" variant="ghost" onClick={() => setForm(data.config)}>Vrati</Button>}
              </div>
            </div>
          )}
        </PanelCard>

        {/* refused trials */}
        <PanelCard title="Odbijene probe" desc="Od poslednjeg pokretanja servera" icon={ShieldAlert} iconBg="bg-primary/10" iconColor="text-primary" bodyClassName="p-0">
          {refusals.length === 0 ? (
            <div className="p-6"><EmptyState compact icon={ShieldAlert} text="Nema odbijenih proba" /></div>
          ) : (
            <ul className="divide-y divide-border max-h-[26rem] overflow-y-auto">
              {refusals.map((r, i) => (
                <li key={`${r.at}-${i}`} className="px-6 py-3 text-sm flex items-baseline justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-medium truncate">{r.username}</p>
                    <p className="text-muted-foreground">{REASONS[r.reason] ?? r.reason}</p>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground shrink-0">{dayTime(r.at)}</span>
                </li>
              ))}
            </ul>
          )}
        </PanelCard>
      </div>
    </div>
  );
}

function AccountRow({ a, busy, onDate, onExtend, onRemove, onUnbind, onResetTrial }: {
  a: Account; busy: boolean;
  onDate: (until: string) => void; onExtend: (months: number) => void; onRemove: () => void; onUnbind: () => void; onResetTrial: () => void;
}) {
  const [date, setDate] = useState(a.until && !a.trial ? isoDay(new Date(a.until)) : "");
  const st = licenceStatus(a);
  return (
    <li className="px-6 py-4">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-[12rem]">
          <p className="font-semibold">{a.username}</p>
          {a.email && <p className="text-xs text-muted-foreground">{a.email}</p>}
          <div className="mt-2"><Status tone={st.tone}>{st.label}</Status></div>
        </div>
        <div className="text-sm text-muted-foreground space-y-0.5 flex-1 min-w-[14rem]">
          {a.until && <p>{a.trial ? "Proba do" : "Važi do"} <span className="text-foreground">{a.trial ? dayTime(a.until) : day(a.until)}</span></p>}
          <p>{a.deviceBoundAt ? <>Vezana za računar od <span className="text-foreground">{day(a.deviceBoundAt)}</span></> : "Nije vezana za računar"}</p>
          {a.trialStartedAt && <p>Proba pokrenuta {dayTime(a.trialStartedAt)}</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onExtend(1)}>+1 mesec</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onExtend(6)}>+6 meseci</Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => onExtend(12)}>+12 meseci</Button>
        <Input type="date" value={date} onChange={e => setDate(e.target.value)} className="w-[150px] h-8 text-sm" aria-label={`Licenca za ${a.username} važi do`} />
        <Button size="sm" variant="secondary" disabled={busy || !date} onClick={() => onDate(date)}>Postavi datum</Button>
        <span className="flex-1" />
        {a.deviceBoundAt && <Button size="sm" variant="ghost" disabled={busy} onClick={onUnbind}>Odveži računar</Button>}
        {a.trialStartedAt && <Button size="sm" variant="ghost" disabled={busy} onClick={onResetTrial}>Vrati probu</Button>}
        {a.until && a.active && <Button size="sm" variant="ghost" className="text-destructive" disabled={busy} onClick={onRemove}>Ukloni licencu</Button>}
      </div>
    </li>
  );
}

function SwitchRow({ label, hint, checked, onChange, testId }: { label: string; hint: string; checked: boolean; onChange: (v: boolean) => void; testId: string }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{hint}</p>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} data-testid={testId} />
    </div>
  );
}

function NumberField({ label, unit, value, min, max, onChange }: { label: string; unit: string; value: number; min: number; max: number; onChange: (e: React.ChangeEvent<HTMLInputElement>) => void }) {
  return (
    <label className="block">
      <span className="text-sm font-medium">{label}</span>
      <div className="mt-1.5 flex items-center gap-2">
        <Input type="number" inputMode="numeric" value={Number.isFinite(value) ? value : ""} min={min} max={max} onChange={onChange} className="font-mono w-28" />
        {unit && <span className="text-sm text-muted-foreground">{unit}</span>}
      </div>
    </label>
  );
}
