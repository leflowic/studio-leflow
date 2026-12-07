import { useEffect, useRef, useState } from "react";
import { Link, useRoute } from "wouter";
import { Headphones, LogIn, MessageSquare, Play, Send, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { Button, RollLabel } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Status, type StatusTone } from "@/components/ui/status";
import leflowLogo from "@/assets/leflow-logo.png";
import { getAuthToken } from "@/lib/queryClient";

// Flowline listener (2026-12-07): the page behind the link the studio's
// master-bus plugin copies (studioleflow.com/plugin/id/<id>). Standalone
// layout (no header/footer, see App.tsx). "Slušaj" unlocks audio in the
// click (mobile browsers need a gesture), joins the session over
// WS /api/live and plays the plugin's stereo Opus stream, peer-to-peer.
// Protocol and server side: server/live-stream.ts, docs/features/live-stream.md.
// Only signed-in users the producer invited (plus the producer) can listen:
// the JWT goes with the "listen" message, a missing one sends them to /prijava
// and back here via ?next=.
// Player (0.4): volume + mute (remembered), L/R level meter of what actually
// arrives, session timer, the studio's note, and comments back to the studio.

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

const VOLUME_KEY = "flowline_volume";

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

/** iOS ignores audio.volume (hardware buttons only). */
function canSetVolume(): boolean {
  try {
    const a = document.createElement("audio");
    a.volume = 0.5;
    return a.volume === 0.5;
  } catch {
    return false;
  }
}

function formatElapsed(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}

function formatClock(at: number) {
  return new Date(at).toLocaleTimeString("sr-Latn", { hour: "2-digit", minute: "2-digit" });
}

export default function LiveListenPage() {
  const [, params] = useRoute("/plugin/id/:id");
  const id = params?.id ?? "";
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats>({ latencyMs: null, kbps: null, channels: null });
  const [host, setHost] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [note, setNote] = useState("");
  const [studioMuted, setStudioMuted] = useState(false);
  const [volume, setVolume] = useState(() => {
    const v = Number(localStorage.getItem(VOLUME_KEY));
    return Number.isFinite(v) && v > 0 && v <= 100 ? v : 100;
  });
  const [muted, setMuted] = useState(false);
  const [volumeSupported] = useState(canSetVolume);
  const [comment, setComment] = useState("");
  const [sentAt, setSentAt] = useState(0);
  const [sentLog, setSentLog] = useState<Array<{ text: string; at: number }>>([]);
  const signedIn = !!getAuthToken();

  const audioRef = useRef<HTMLAudioElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const iceRef = useRef<RTCIceServer[]>([]);
  const wakeRef = useRef<{ release: () => Promise<void> } | null>(null);
  const activeRef = useRef(false);
  const ctxRef = useRef<AudioContext | null>(null);
  const analysersRef = useRef<AnalyserNode[] | null>(null);
  const meterRefs = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];

  useEffect(() => {
    document.title = "Flowline - Studio LeFlow";
    const meta = document.createElement("meta");
    meta.name = "robots";
    meta.content = "noindex";
    document.head.appendChild(meta);
    return () => { meta.remove(); stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // volume / mute go straight to the element (instant, no extra processing)
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    a.muted = muted;
    if (volumeSupported) a.volume = volume / 100;
    localStorage.setItem(VOLUME_KEY, String(volume));
  }, [volume, muted, volumeSupported]);

  // session timer (a real live value)
  const listening = phase === "connecting" || phase === "live" || phase === "paused";
  useEffect(() => {
    if (!listening || !startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [listening, startedAt]);

  // L/R level of what actually arrives (shows the client the mix is moving)
  useEffect(() => {
    if (phase !== "live") return;
    let raf = 0;
    const levels = [0, 0];
    const buf = new Float32Array(1024);
    const tick = () => {
      const an = analysersRef.current;
      if (an) {
        an.forEach((node, i) => {
          node.getFloatTimeDomainData(buf);
          let peak = 0;
          for (let k = 0; k < buf.length; k++) peak = Math.max(peak, Math.abs(buf[k]!));
          const db = peak > 0 ? 20 * Math.log10(peak) : -60;
          const target = Math.min(1, Math.max(0, (db + 60) / 60));
          levels[i] = target > levels[i]! ? target : levels[i]! * 0.92; // fast up, smooth fall
          const el = meterRefs[i]!.current;
          if (el) el.style.transform = `scaleX(${levels[i]})`;
        });
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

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
    analysersRef.current = null;
  }

  function attachMeter(stream: MediaStream) {
    const ctx = ctxRef.current;
    if (!ctx) return;
    try {
      const src = ctx.createMediaStreamSource(stream);
      const split = ctx.createChannelSplitter(2);
      src.connect(split);
      analysersRef.current = [0, 1].map(ch => {
        const an = ctx.createAnalyser();
        an.fftSize = 2048;
        split.connect(an, ch);
        return an;
      });
    } catch { /* meter is optional */ }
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
      attachMeter(new MediaStream([e.track]));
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
      audioRef.current.muted = muted;
      if (volumeSupported) audioRef.current.volume = volume / 100;
      audioRef.current.play().catch(() => {});
    }
    try {
      const Ctx = window.AudioContext ?? (window as any).webkitAudioContext;
      ctxRef.current ??= new Ctx();
      await ctxRef.current!.resume();
    } catch { /* no meter */ }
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
        if (typeof msg.startedAt === "number") setStartedAt(msg.startedAt);
        setNote(typeof msg.note === "string" ? msg.note : "");
        setStudioMuted(msg.muted === true);
        if (!msg.live) { setPhase("paused"); setMessage("Studio je trenutno van mreže. Slušanje se nastavlja čim se vrati."); }
      } else if (msg.type === "offer") {
        handleOffer(msg.sdp).catch(err => {
          console.error("[Live] offer failed", err);
          setPhase("error");
          setMessage("Ovaj pregledač ne može da pusti prenos. Probajte noviji Chrome ili Safari.");
        });
      } else if (msg.type === "note") {
        setNote(typeof msg.text === "string" ? msg.text : "");
      } else if (msg.type === "muted") {
        setStudioMuted(msg.on === true);
      } else if (msg.type === "comment-sent") {
        setSentAt(Date.now());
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
        closePeer();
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

  function sendComment(e: React.FormEvent) {
    e.preventDefault();
    const text = comment.trim();
    const ws = wsRef.current;
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "comment", text }));
    setSentLog(log => [{ text, at: Date.now() }, ...log].slice(0, 5));
    setComment("");
  }

  // "Poslato" for 2 s after the server confirms
  const [, force] = useState(0);
  useEffect(() => {
    if (!sentAt) return;
    const t = setTimeout(() => force(x => x + 1), 2000);
    return () => clearTimeout(t);
  }, [sentAt]);
  const justSent = Date.now() - sentAt < 2000;

  const { tone, label } = PHASE[phase];
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;

  return (
    <div className="min-h-[100dvh] bg-background text-foreground flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="px-6 py-5 border-b border-border/60 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <img src={leflowLogo} alt="" className="h-7 w-auto dark:invert select-none" draggable={false} />
          <span className="font-semibold">Studio LeFlow</span>
        </div>
        <span className="font-mono text-xs tracking-[0.2em] text-primary uppercase">Flowline</span>
      </header>

      <main className="flex-1 flex justify-center px-6 py-10 md:py-16">
        <div className="w-full max-w-lg">
          <h1 className="display-md">Slušanje uživo</h1>
          <p className="mt-4 text-muted-foreground leading-relaxed">
            Čujete miks direktno iz studija, dok se radi. Svaka izmena u miksu stiže do vas za tren.
            {host && <> Prenos vodi <span className="text-foreground font-medium">{host}</span>.</>}
          </p>
          <p className="mt-3 text-sm text-muted-foreground inline-flex items-center gap-2">
            <Headphones className="w-4 h-4 text-primary" /> Za pravu stereo sliku koristite slušalice.
          </p>
          {!signedIn && phase === "idle" && (
            <p className="mt-3 text-sm text-muted-foreground">Prenos je samo za pozvane, pa je potrebna prijava na nalog.</p>
          )}

          {/* transport */}
          <section className="mt-8 border-y border-border/70 py-5" aria-label="Prenos">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <Status tone={tone} className="text-sm">{label}</Status>
                {listening && startedAt && (
                  <span className="font-mono text-sm text-muted-foreground" aria-label="Trajanje prenosa">
                    {formatElapsed(now - startedAt)}
                  </span>
                )}
              </div>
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

            {listening && (
              <div className="mt-5 space-y-5">
                {/* level of what arrives: L / R */}
                <div className="space-y-1.5" aria-hidden>
                  {["L", "D"].map((ch, i) => (
                    <div key={ch} className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-muted-foreground w-3">{ch}</span>
                      <div className="h-1.5 flex-1 rounded-sm bg-muted overflow-hidden">
                        <div ref={meterRefs[i]} className="h-full w-full origin-left bg-primary" style={{ transform: "scaleX(0)" }} />
                      </div>
                    </div>
                  ))}
                </div>

                {/* volume */}
                <div className="flex items-center gap-3">
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setMuted(m => !m)}
                    aria-label={muted ? "Uključi zvuk" : "Isključi zvuk"}
                    aria-pressed={muted}
                    data-testid="button-mute"
                  >
                    <VolumeIcon className="w-4 h-4" />
                  </Button>
                  {volumeSupported ? (
                    <>
                      <Slider
                        value={[muted ? 0 : volume]}
                        min={0}
                        max={100}
                        step={1}
                        onValueChange={([v]) => { setVolume(v ?? 0); if (muted && (v ?? 0) > 0) setMuted(false); }}
                        aria-label="Jačina zvuka"
                        className="flex-1"
                        data-testid="slider-volume"
                      />
                      <span className="font-mono text-xs text-muted-foreground w-9 text-right">{muted ? 0 : volume}%</span>
                    </>
                  ) : (
                    <span className="text-xs text-muted-foreground">Jačinu podesite dugmićima na telefonu.</span>
                  )}
                </div>
              </div>
            )}
          </section>

          {message && <p className="mt-4 text-sm text-muted-foreground" role="status">{message}</p>}
          {listening && studioMuted && (
            <p className="mt-4 text-sm text-amber-600 dark:text-amber-400" role="status">Studio je privremeno utišao prenos.</p>
          )}

          {listening && note && (
            <div className="mt-6 rounded-lg bg-muted/40 px-4 py-3 border-l-2 border-primary" role="status">
              <p className="text-xs text-muted-foreground">Poruka iz studija</p>
              <p className="mt-1 text-sm">{note}</p>
            </div>
          )}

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

          {listening && (
            <section className="mt-8 pt-6 border-t border-border/70" aria-label="Komentar za studio">
              <h2 className="text-sm font-medium inline-flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-primary" /> Komentar za studio
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">Stiže producentu odmah, u plugin. Na primer: vokal malo glasnije.</p>
              <form onSubmit={sendComment} className="mt-3 flex gap-2">
                <Input
                  value={comment}
                  onChange={e => setComment(e.target.value)}
                  maxLength={300}
                  placeholder="Vaš komentar"
                  aria-label="Komentar za studio"
                  data-testid="input-comment"
                />
                <Button type="submit" variant="secondary" disabled={!comment.trim() || phase !== "live"} data-testid="button-comment">
                  <RollLabel on={justSent} from={<><Send className="w-4 h-4" /> Pošalji</>} to="Poslato" />
                </Button>
              </form>
              {sentLog.length > 0 && (
                <ul className="mt-3 divide-y divide-border/60 text-sm">
                  {sentLog.map(c => (
                    <li key={c.at} className="py-2 flex gap-3">
                      <span className="font-mono text-xs text-muted-foreground pt-0.5">{formatClock(c.at)}</span>
                      <span className="min-w-0 break-words">{c.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <audio ref={audioRef} playsInline autoPlay className="hidden" />
        </div>
      </main>
    </div>
  );
}
