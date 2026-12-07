import { useEffect, useRef, useState } from "react";
import { useRoute } from "wouter";
import { Headphones, LogIn, Play, Square } from "lucide-react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { Status, type StatusTone } from "@/components/ui/status";
import leflowLogo from "@/assets/leflow-logo.png";
import { getAuthToken } from "@/lib/queryClient";

// LeFlow Live listener (2026-12-07): the page behind the link the studio's
// master-bus plugin copies (studioleflow.com/plugin/id/<id>). Standalone
// layout (no header/footer, see App.tsx). "Slušaj" unlocks audio in the
// click (mobile browsers need a gesture), joins the session over
// WS /api/live and plays the plugin's stereo Opus stream, peer-to-peer.
// Protocol and server side: server/live-stream.ts, docs/features/live-stream.md.
// Only signed-in users the producer invited (plus the producer) can listen:
// the JWT goes with the "listen" message, a missing one sends them to /prijava
// and back here via ?next=.

type Phase = "idle" | "connecting" | "live" | "paused" | "ended" | "error" | "login";

const PHASE: Record<Phase, { tone: StatusTone; label: string }> = {
  idle: { tone: "neutral", label: "Spremno" },
  connecting: { tone: "pending", label: "Povezivanje" },
  live: { tone: "live", label: "Uživo" },
  paused: { tone: "pending", label: "Pauzirano" },
  ended: { tone: "neutral", label: "Prenos je završen" },
  error: { tone: "negative", label: "Greška" },
  login: { tone: "neutral", label: "Potrebna je prijava" },
};

type Stats = { latencyMs: number | null; kbps: number | null; channels: number | null };

/** Chrome only decodes Opus in stereo when the answer asks for it. */
function forceStereo(sdp: string): string {
  const pt = sdp.match(/a=rtpmap:(\d+) opus\/48000\/2/i)?.[1];
  if (!pt) return sdp;
  const fmtp = new RegExp(`a=fmtp:${pt} ([^\\r\\n]*)`);
  const m = sdp.match(fmtp);
  if (m) {
    let params = m[1]!;
    if (!/stereo=1/.test(params)) params += ";stereo=1";
    if (!/sprop-stereo=1/.test(params)) params += ";sprop-stereo=1";
    return sdp.replace(fmtp, `a=fmtp:${pt} ${params}`);
  }
  return sdp.replace(new RegExp(`(a=rtpmap:${pt} opus/48000/2\\r?\\n)`, "i"), `$1a=fmtp:${pt} stereo=1;sprop-stereo=1\r\n`);
}

function waitForIce(pc: RTCPeerConnection, ms: number) {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>(resolve => {
    const done = () => { pc.removeEventListener("icegatheringstatechange", check); resolve(); };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    pc.addEventListener("icegatheringstatechange", check);
    setTimeout(done, ms);
  });
}

export default function LiveListenPage() {
  const [, params] = useRoute("/plugin/id/:id");
  const id = params?.id ?? "";
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats>({ latencyMs: null, kbps: null, channels: null });
  const [host, setHost] = useState<string | null>(null);
  const signedIn = !!getAuthToken();

  const audioRef = useRef<HTMLAudioElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<RTCIceServer[]>([]);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const activeRef = useRef(false);

  useEffect(() => {
    document.title = "Slušanje uživo - Studio LeFlow";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => { meta.remove(); stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // live stats: playout delay + half the round trip, bitrate, channel count
  useEffect(() => {
    if (phase !== "live") return;
    let lastBytes = 0;
    let lastTs = 0;
    const t = setInterval(async () => {
      const pc = pcRef.current;
      if (!pc) return;
      const report = await pc.getStats();
      let jitterMs: number | null = null;
      let rttMs: number | null = null;
      let kbps: number | null = null;
      let codecId: string | undefined;
      let channels: number | null = null;
      report.forEach((s: any) => {
        if (s.type === "inbound-rtp" && s.kind === "audio") {
          if (s.jitterBufferEmittedCount > 0) jitterMs = (s.jitterBufferDelay / s.jitterBufferEmittedCount) * 1000;
          if (lastTs && s.timestamp > lastTs) kbps = ((s.bytesReceived - lastBytes) * 8) / (s.timestamp - lastTs);
          lastBytes = s.bytesReceived;
          lastTs = s.timestamp;
          codecId = s.codecId;
        }
        if (s.type === "candidate-pair" && s.nominated && s.currentRoundTripTime != null) rttMs = s.currentRoundTripTime * 1000;
      });
      if (codecId) channels = (report.get(codecId) as any)?.channels ?? null;
      const latencyMs = jitterMs != null ? Math.round(jitterMs + (rttMs ?? 0) / 2 + 10) : null; // +10 ms frame
      setStats({ latencyMs, kbps: kbps != null ? Math.round(kbps) : null, channels });
    }, 1000);
    return () => clearInterval(t);
  }, [phase]);

  function closePeer() {
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach(t => streamRef.current?.removeTrack(t));
  }

  async function handleOffer(sdp: string) {
    closePeer();
    const pc = new RTCPeerConnection({ iceServers: iceRef.current });
    pcRef.current = pc;
    pc.ontrack = e => {
      // as little buffering as the browser allows: the point is to hear changes now
      const r = e.receiver as RTCRtpReceiver & { jitterBufferTarget?: number; playoutDelayHint?: number };
      try { r.jitterBufferTarget = 0; } catch { /* not supported */ }
      try { r.playoutDelayHint = 0; } catch { /* not supported */ }
      streamRef.current?.addTrack(e.track);
      audioRef.current?.play().catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (!activeRef.current || pcRef.current !== pc) return;
      if (pc.connectionState === "connected") { setPhase("live"); setMessage(null); }
      if (pc.connectionState === "failed") {
        setPhase("connecting");
        setMessage("Veza je prekinuta, pokušavamo ponovo.");
        setTimeout(() => wsRef.current?.send(JSON.stringify({ type: "retry" })), 1000);
      }
    };
    await pc.setRemoteDescription({ type: "offer", sdp });
    const answer = await pc.createAnswer();
    await pc.setLocalDescription({ type: "answer", sdp: forceStereo(answer.sdp ?? "") });
    await waitForIce(pc, 2500);
    wsRef.current?.send(JSON.stringify({ type: "answer", sdp: forceStereo(pc.localDescription?.sdp ?? "") }));
  }

  async function start() {
    if (!id) return;
    const token = getAuthToken();
    if (!token) {
      setPhase("login");
      setMessage(null);
      return;
    }
    activeRef.current = true;
    setPhase("connecting");
    setMessage(null);

    // unlock playback inside the click: mobile browsers refuse it later
    const stream = new MediaStream();
    streamRef.current = stream;
    if (audioRef.current) {
      audioRef.current.srcObject = stream;
      audioRef.current.play().catch(() => {});
    }
    try {
      wakeRef.current = await (navigator as any).wakeLock?.request("screen");
    } catch { /* screen may sleep, fine */ }

    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/api/live`);
    wsRef.current = ws;
    ws.onopen = () => ws.send(JSON.stringify({ type: "listen", id, token }));
    ws.onmessage = ev => {
      let msg: any;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.type === "login-required") {
        stop();
        setPhase("login");
        setMessage("Prijava je istekla. Prijavite se ponovo.");
      } else if (msg.type === "joined") {
        iceRef.current = msg.iceServers ?? [];
        if (typeof msg.host === "string") setHost(msg.host);
        if (!msg.live) { setPhase("paused"); setMessage("Studio je trenutno van mreže. Slušanje se nastavlja čim se vrati."); }
      } else if (msg.type === "offer") {
        handleOffer(msg.sdp).catch(err => {
          console.error("[Live] offer failed", err);
          setPhase("error");
          setMessage("Ovaj pregledač ne može da pusti prenos. Probajte noviji Chrome ili Safari.");
        });
      } else if (msg.type === "paused") {
        closePeer();
        setPhase("paused");
        setMessage("Studio je trenutno van mreže. Slušanje se nastavlja čim se vrati.");
      } else if (msg.type === "resumed") {
        setPhase("connecting");
        setMessage(null);
      } else if (msg.type === "ended") {
        activeRef.current = false;
        closePeer();
        setPhase("ended");
        setMessage("Studio je zaustavio prenos.");
      } else if (msg.type === "error") {
        activeRef.current = false;
        setPhase("error");
        setMessage(msg.error || "Povezivanje nije uspelo.");
      }
    };
    ws.onclose = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      closePeer();
      setPhase("error");
      setMessage("Veza sa serverom je prekinuta. Pritisnite Slušaj da se ponovo povežete.");
    };
  }

  function stop() {
    activeRef.current = false;
    closePeer();
    wsRef.current?.close();
    wsRef.current = null;
    audioRef.current?.pause();
    wakeRef.current?.release().catch(() => {});
    wakeRef.current = null;
  }

  const listening = phase === "connecting" || phase === "live" || phase === "paused";
  const { tone, label } = PHASE[phase];

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="px-6 py-5 border-b border-border/60 flex items-center gap-2.5">
        <img src={leflowLogo} alt="" className="h-7 w-auto dark:invert select-none" draggable={false} />
        <span className="font-semibold">Studio LeFlow</span>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <p className="font-mono text-xs tracking-[0.2em] text-primary uppercase">Iz studija</p>
          <h1 className="display-md mt-3">Slušanje uživo</h1>
          <p className="mt-4 text-muted-foreground leading-relaxed">
            Čujete miks direktno iz studija, dok se radi. Svaka izmena u miksu stiže do vas za tren.
            {host && <> Prenos vodi <span className="text-foreground font-medium">{host}</span>.</>}
          </p>
          {!signedIn && phase === "idle" && (
            <p className="mt-3 text-sm text-muted-foreground">Prenos je samo za pozvane, pa je potrebna prijava na nalog.</p>
          )}
          <p className="mt-3 text-sm text-muted-foreground inline-flex items-center gap-2">
            <Headphones className="w-4 h-4 text-primary" /> Za pravu stereo sliku koristite slušalice.
          </p>

          <div className="mt-10 border-y border-border/70 py-6 flex items-center justify-between gap-4">
            <Status tone={tone} className="text-sm">{label}</Status>
            {listening ? (
              <Button variant="outline" size="lg" onClick={() => { stop(); setPhase("idle"); setMessage(null); }}>
                <Square className="w-4 h-4" /> Zaustavi
              </Button>
            ) : phase === "login" ? (
              <Button asChild size="lg" data-testid="button-login">
                <Link href={`/prijava?next=${encodeURIComponent(`/plugin/id/${id}`)}`}>
                  <LogIn className="w-4 h-4" /> Prijavite se
                </Link>
              </Button>
            ) : (
              <Button size="lg" onClick={start} disabled={!id} data-testid="button-listen">
                <Play className="w-4 h-4" /> Slušaj
              </Button>
            )}
          </div>

          {message && <p className="mt-4 text-sm text-muted-foreground" role="status">{message}</p>}

          {phase === "live" && (
            <dl className="mt-6 grid grid-cols-3 gap-4 text-sm">
              <div>
                <dt className="text-muted-foreground text-xs">Kašnjenje</dt>
                <dd className="font-mono mt-1">{stats.latencyMs != null ? `~${stats.latencyMs} ms` : "-"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Protok</dt>
                <dd className="font-mono mt-1">{stats.kbps != null ? `${stats.kbps} kb/s` : "-"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">Zvuk</dt>
                <dd className="font-mono mt-1">{stats.channels === 2 ? "Stereo" : stats.channels === 1 ? "Mono" : "-"}</dd>
              </div>
            </dl>
          )}

          <audio ref={audioRef} playsInline autoPlay className="hidden" />
        </div>
      </main>
    </div>
  );
}
