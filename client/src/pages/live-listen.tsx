import { useEffect, useRef, useState } from "react";
import { Link, useRoute } from "wouter";
import { Headphones, Languages, LogIn, Mic, Play, Send, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { Button, RollLabel } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { LevelMark, type StatusTone } from "@/components/ui/status";
import leflowLogo from "@/assets/leflow-logo.png";
import { getAuthToken } from "@/lib/queryClient";

// Flowline listener (2026-12-07): the page behind the link the studio's
// master-bus plugin copies (studioleflow.com/flowline/<id>). Standalone
// layout (no header/footer, see App.tsx). "Slušaj" unlocks audio in the
// click (mobile browsers need a gesture), joins the session over
// WS /api/live and plays the plugin's stereo Opus stream, peer-to-peer.
// Protocol and server side: server/live-stream.ts, docs/features/live-stream.md.
// Only signed-in users the producer invited (plus the producer) can listen:
// the JWT goes with the "listen" message, a missing one sends them to /prijava
// and back here via ?next=.
// Player (0.4): volume + mute (remembered), L/R level meter of what actually
// arrives, session timer, the studio's note, and comments back to the studio.
// Language (owner, 2026-12-07): English by default, Serbian on request. The
// first visit asks (localStorage flowline_lang), a header button switches.
// Server errors carry a code and are translated here; the server's Serbian
// text is only a fallback for unknown codes.
// Lossless (0.5): the plugin also opens a data channel "pcm". When the studio
// offers lossless and the listener wants it (default on, localStorage
// flowline_lossless), we ask for 24-bit PCM, play it through an AudioWorklet
// (public/flowline-pcm-worklet.js) and mute the Opus copy, which keeps
// arriving as a fallback. Three underruns in 10 s, or the plugin saying the
// connection is too slow, switch back to Opus without a gap.
// Talkback (0.7): plugins >= 0.7 also open a data channel "talk". "Držite za
// razgovor" captures the mic (public/flowline-talk-worklet.js, 16 kHz mono
// Int16, 20 ms packets with an 8-byte "FT" header) only while held, and the
// mix is muted here meanwhile (studio-style dim, and no feedback into the
// mic). The plugin says {type:"talkback", on, talker}; one person talks at a
// time. The mic is released on Stop. Needs Permissions-Policy microphone=(self).

type Phase = "idle" | "connecting" | "live" | "paused" | "ended" | "error" | "login";

type Lang = "en" | "sr";
const LANG_KEY = "flowline_lang";

const TEXT = {
  en: {
    phase: { idle: "Ready", connecting: "Connecting", live: "Live", paused: "Paused", ended: "Stream ended", error: "Error", login: "Sign-in required" },
    title: "Live listening",
    stream: "Stream",
    intro: "You hear the mix straight from the studio, while it's being made. Every change in the mix reaches you in a moment.",
    hostLead: "Streamed by",
    headphones: "Use headphones for a true stereo image.",
    inviteOnly: "This stream is for invited listeners only, so you need to sign in.",
    listen: "Listen", stop: "Stop", signIn: "Sign in",
    duration: "Stream duration",
    mute: "Mute", unmute: "Unmute", volume: "Volume",
    phoneVolume: "Use your phone's buttons to set the volume.",
    studioMuted: "The studio has muted the stream for now.",
    note: "Note from the studio",
    latency: "Latency", bitrate: "Bitrate", sound: "Sound",
    commentTitle: "Comment for the studio",
    commentHint: "Goes straight to the producer, in the plugin. For example: vocal a bit louder.",
    commentPlaceholder: "Your comment",
    send: "Send", sent: "Sent",
    language: "Language", other: "Srpski",
    lossless: "Lossless",
    losslessHint: (bits: number, khz: string) => `Uncompressed, ${bits}-bit / ${khz} kHz. Needs a fast connection.`,
    losslessOff: "Opus, compressed. Lighter on the connection.",
    losslessSlow: "The connection couldn't keep up with lossless, so you're on Opus now.",
    tryAgain: "Try lossless again",
    monitor: "Listen as",
    monitorHint: { stereo: "The mix as it is.", mono: "Both channels on one speaker, like a phone or a club PA.", mid: "Only what is the same in both channels: center vocal, kick, bass.", side: "Only the difference between the channels: the width, reverbs, wide guitars." },
    talk: "Hold to talk", talking: "Talking...",
    talkHint: "While you hold the button, the studio hears you and the mix goes quiet on your side.",
    talkOff: "The studio has turned talkback off.",
    talkBusy: (name: string) => `${name} is talking`,
    talkMic: "The microphone is blocked. Allow it in your browser's settings, then try again.",
    choose: "Choose your language", chooseSr: "Izaberite jezik",
    msg: {
      retrying: "Connection dropped, trying again.",
      expired: "Your sign-in has expired. Please sign in again.",
      offline: "The studio is offline right now. Listening resumes as soon as it's back.",
      browser: "This browser can't play the stream. Try a recent Chrome or Safari.",
      ended: "The studio has stopped the stream.",
      failed: "Couldn't connect.",
      closed: "Lost the connection to the server. Press Listen to reconnect.",
      login: "Your sign-in has expired. Please sign in again.",
      license: "The studio's licence is not active.",
      busy: "Too many open connections.",
      not_live: "The stream isn't live. Check the link or wait for the studio to start it.",
      not_allowed: "This stream is for invited listeners only. The studio can see you'd like to listen and can add you.",
      removed: "The studio has removed your access to this stream.",
      full: "The stream has the maximum number of listeners right now. Try again a little later.",
    },
  },
  sr: {
    phase: { idle: "Spremno", connecting: "Povezivanje", live: "Uživo", paused: "Pauzirano", ended: "Prenos je završen", error: "Greška", login: "Potrebna je prijava" },
    title: "Slušanje uživo",
    stream: "Prenos",
    intro: "Čujete miks direktno iz studija, dok se radi. Svaka izmena u miksu stiže do vas za tren.",
    hostLead: "Prenos vodi",
    headphones: "Za pravu stereo sliku koristite slušalice.",
    inviteOnly: "Prenos je samo za pozvane, pa je potrebna prijava na nalog.",
    listen: "Slušaj", stop: "Zaustavi", signIn: "Prijavite se",
    duration: "Trajanje prenosa",
    mute: "Isključi zvuk", unmute: "Uključi zvuk", volume: "Jačina zvuka",
    phoneVolume: "Jačinu podesite dugmićima na telefonu.",
    studioMuted: "Studio je privremeno utišao prenos.",
    note: "Poruka iz studija",
    latency: "Kašnjenje", bitrate: "Protok", sound: "Zvuk",
    commentTitle: "Komentar za studio",
    commentHint: "Stiže producentu odmah, u plugin. Na primer: vokal malo glasnije.",
    commentPlaceholder: "Vaš komentar",
    send: "Pošalji", sent: "Poslato",
    language: "Jezik", other: "English",
    lossless: "Lossless",
    losslessHint: (bits: number, khz: string) => `Nekompresovano, ${bits}-bit / ${khz} kHz. Traži brzu vezu.`,
    losslessOff: "Opus, kompresovano. Lakše za vezu.",
    losslessSlow: "Veza nije stigla lossless, pa sada slušate Opus.",
    tryAgain: "Probaj lossless ponovo",
    monitor: "Slušaj kao",
    monitorHint: { stereo: "Miks kakav jeste.", mono: "Oba kanala na jednom zvučniku, kao telefon ili ozvučenje u klubu.", mid: "Samo ono što je isto u oba kanala: vokal u sredini, kik, bas.", side: "Samo razlika između kanala: širina, reverbi, široke gitare." },
    talk: "Držite za razgovor", talking: "Govorite...",
    talkHint: "Dok držite dugme, studio vas čuje, a miks se kod vas utiša.",
    talkOff: "Studio je isključio razgovor.",
    talkBusy: (name: string) => `${name} govori`,
    talkMic: "Mikrofon nije dozvoljen. Dozvolite ga u podešavanjima pregledača, pa probajte ponovo.",
    choose: "Choose your language", chooseSr: "Izaberite jezik",
    msg: {
      retrying: "Veza je prekinuta, pokušavamo ponovo.",
      expired: "Prijava je istekla. Prijavite se ponovo.",
      offline: "Studio je trenutno van mreže. Slušanje se nastavlja čim se vrati.",
      browser: "Ovaj pregledač ne može da pusti prenos. Probajte noviji Chrome ili Safari.",
      ended: "Studio je zaustavio prenos.",
      failed: "Povezivanje nije uspelo.",
      closed: "Veza sa serverom je prekinuta. Pritisnite Slušaj da se ponovo povežete.",
      login: "Prijava je istekla. Prijavite se ponovo.",
      license: "Licenca studija nije aktivna.",
      busy: "Previše otvorenih veza.",
      not_live: "Prenos nije aktivan. Proverite link ili sačekajte da studio pokrene prenos.",
      not_allowed: "Ovaj prenos je samo za pozvane. Studio vidi da želite da slušate i može da vas doda.",
      removed: "Studio vam je uklonio pristup ovom prenosu.",
      full: "Prenos trenutno sluša najveći broj ljudi. Pokušajte malo kasnije.",
    },
  },
} as const;

type MsgKey = keyof (typeof TEXT)["en"]["msg"];
/** A message key, or raw server text for an error code we don't know. */
type Message = { key: MsgKey } | { raw: string };

const PHASE_TONE: Record<Phase, StatusTone> = {
  idle: "neutral", connecting: "pending", live: "live", paused: "pending", ended: "neutral", error: "negative", login: "neutral",
};

function readLang(): Lang | null {
  try {
    const v = localStorage.getItem(LANG_KEY);
    return v === "en" || v === "sr" ? v : null;
  } catch {
    return null;
  }
}

type Stats = { latencyMs: number | null; kbps: number | null; channels: number | null };

const VOLUME_KEY = "flowline_volume";
const MONITOR_KEY = "flowline_monitor";

type MonitorMode = "stereo" | "mono" | "mid" | "side";
const MONITOR_MODES: MonitorMode[] = ["stereo", "mono", "mid", "side"];
const MONITOR_LABEL: Record<MonitorMode, string> = { stereo: "Stereo", mono: "Mono", mid: "Mid", side: "Side" };
// [L->L, R->L, L->R, R->R]. Mono and Mid are both (L+R)/2 (a -3 dB pan law would push a
// mastered mix over 0 dBFS and clip); Side is (L-R)/2. Both ears, like a monitor controller.
const MONITOR_MATRIX: Record<MonitorMode, [number, number, number, number]> = {
  stereo: [1, 0, 0, 1],
  mono: [0.5, 0.5, 0.5, 0.5],
  mid: [0.5, 0.5, 0.5, 0.5],
  side: [0.5, -0.5, 0.5, -0.5],
};

type Monitor = { input: AudioNode; output: AudioNode; set: (m: MonitorMode) => void };

/** 2x2 channel matrix (splitter -> 4 gains -> merger) for stereo / mono / mid / side listening. */
function createMonitor(ctx: AudioContext, mode: MonitorMode): Monitor {
  const split = ctx.createChannelSplitter(2);
  const merge = ctx.createChannelMerger(2);
  const g = [0, 1, 2, 3].map(() => ctx.createGain());
  split.connect(g[0]!, 0); g[0]!.connect(merge, 0, 0); // L -> L
  split.connect(g[1]!, 1); g[1]!.connect(merge, 0, 0); // R -> L
  split.connect(g[2]!, 0); g[2]!.connect(merge, 0, 1); // L -> R
  split.connect(g[3]!, 1); g[3]!.connect(merge, 0, 1); // R -> R
  const set = (m: MonitorMode) => MONITOR_MATRIX[m].forEach((v, i) => g[i]!.gain.setTargetAtTime(v, ctx.currentTime, 0.01));
  MONITOR_MATRIX[mode].forEach((v, i) => { g[i]!.gain.value = v; });
  return { input: split, output: merge, set };
}
const LOSSLESS_KEY = "flowline_lossless";

type LosslessOffer = { rate: number; bits: number };

/** 24-bit little-endian interleaved stereo -> two float arrays. Header: see the plugin (16 bytes). */
function decodePcm(buf: ArrayBuffer): { rate: number; l: Float32Array; r: Float32Array } | null {
  const v = new DataView(buf);
  if (buf.byteLength < 16 || v.getUint8(0) !== 0x46 || v.getUint8(1) !== 0x4c || v.getUint8(14) !== 24) return null;
  const rate = v.getUint32(4, true);
  const frames = v.getUint16(12, true);
  if (buf.byteLength < 16 + frames * 6) return null;
  const b = new Uint8Array(buf, 16);
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  for (let i = 0, k = 0; i < frames; i++) {
    let x = b[k]! | (b[k + 1]! << 8) | (b[k + 2]! << 16);
    if (x & 0x800000) x -= 0x1000000;
    l[i] = x / 8388608;
    k += 3;
    let y = b[k]! | (b[k + 1]! << 8) | (b[k + 2]! << 16);
    if (y & 0x800000) y -= 0x1000000;
    r[i] = y / 8388608;
    k += 3;
  }
  return { rate, l, r };
}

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

function formatClock(at: number, lang: Lang) {
  return new Date(at).toLocaleTimeString(lang === "sr" ? "sr-Latn" : "en-GB", { hour: "2-digit", minute: "2-digit" });
}

export default function LiveListenPage() {
  const [, params] = useRoute("/flowline/:id");
  const id = params?.id ?? "";
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState<Message | null>(null);
  const [lang, setLang] = useState<Lang | null>(readLang);
  const t = TEXT[lang ?? "en"];
  const chooseLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem(LANG_KEY, l); } catch { /* private mode: ask again next time */ }
  };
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
  const [losslessOffer, setLosslessOffer] = useState<LosslessOffer | null>(null);
  const [losslessWanted, setLosslessWanted] = useState(() => localStorage.getItem(LOSSLESS_KEY) !== "0");
  const [monitor, setMonitor] = useState<MonitorMode>(() => {
    const v = localStorage.getItem(MONITOR_KEY) as MonitorMode | null;
    return v && MONITOR_MODES.includes(v) ? v : "stereo";
  });
  const [losslessActive, setLosslessActive] = useState(false);
  const [losslessFellBack, setLosslessFellBack] = useState(false);
  const [losslessLevel, setLosslessLevel] = useState<number | null>(null);
  const [talkback, setTalkback] = useState<{ on: boolean; talker: string } | null>(null); // null = plugin without talkback
  const [talking, setTalking] = useState(false);
  const [talkError, setTalkError] = useState(false);
  const signedIn = !!getAuthToken();

  // the studio sees "opened the link" (or that someone not on the list would like to listen)
  useEffect(() => {
    const token = getAuthToken();
    if (!id || !token) return;
    fetch(`/api/live/${encodeURIComponent(id)}/seen`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  }, [id]);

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
  const pcmChannelRef = useRef<RTCDataChannel | null>(null);
  const pcmNodeRef = useRef<AudioWorkletNode | null>(null);
  const pcmGainRef = useRef<GainNode | null>(null);
  const pcmMonitorRef = useRef<Monitor | null>(null);
  // Opus through Web Audio, only used when the listener picks mono/mid/side
  // (stereo keeps playing straight from the <audio> element, no extra processing)
  const opusPathRef = useRef<{ src: MediaStreamAudioSourceNode; mon: Monitor; gain: GainNode } | null>(null);
  const monitorRef = useRef<MonitorMode>("stereo");
  const pcmReadyRef = useRef<Promise<boolean> | null>(null);
  const pcmBytesRef = useRef(0);
  const losslessLevelRef = useRef<number | null>(null);
  const underrunsRef = useRef<number[]>([]);
  const losslessWantedRef = useRef(losslessWanted);
  const fellBackRef = useRef(false);
  losslessWantedRef.current = losslessWanted;
  monitorRef.current = monitor;
  const talkChannelRef = useRef<RTCDataChannel | null>(null);
  const micRef = useRef<{ stream: MediaStream; node: AudioWorkletNode } | null>(null);
  const talkingRef = useRef(false);
  const talkSeqRef = useRef(0);
  const talkEndedAtRef = useRef(0);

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
    // while talking the mix goes quiet here, like studio talkback (and the mic doesn't pick it up)
    const viaWebAudio = monitor !== "stereo" && !!opusPathRef.current;
    a.muted = muted || losslessActive || talking || viaWebAudio; // Opus stays the silent fallback while lossless plays
    if (volumeSupported) a.volume = volume / 100;
    if (pcmGainRef.current) pcmGainRef.current.gain.value = muted || talking ? 0 : volume / 100;
    if (opusPathRef.current) opusPathRef.current.gain.gain.value = viaWebAudio && !muted && !talking && !losslessActive ? volume / 100 : 0;
    pcmMonitorRef.current?.set(monitor);
    opusPathRef.current?.mon.set(monitor);
    localStorage.setItem(VOLUME_KEY, String(volume));
    localStorage.setItem(MONITOR_KEY, monitor);
  }, [volume, muted, volumeSupported, losslessActive, talking, monitor, phase]);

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
          if (el) el.style.clipPath = `inset(0 ${((1 - levels[i]!) * 100).toFixed(2)}% 0 0)`;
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
      let latencyMs = jitterMs != null ? Math.round(jitterMs + (rttMs ?? 0) / 2 + 10) : null; // +10 ms frame
      const pcmBytes = pcmBytesRef.current;
      pcmBytesRef.current = 0;
      if (pcmNodeRef.current && pcmBytes > 0) {
        kbps = (kbps ?? 0) + (pcmBytes * 8) / 1000; // per second
        if (losslessLevelRef.current != null) latencyMs = Math.round(losslessLevelRef.current * 1000 + (rttMs ?? 0) / 2 + 10);
      }
      setStats({ latencyMs, kbps: kbps != null ? Math.round(kbps) : null, channels });
    }, 1000);
    return () => clearInterval(t);
  }, [phase]);

  function stopLossless() {
    pcmNodeRef.current?.port.postMessage({ type: "reset" });
    setLosslessActive(false);
    losslessLevelRef.current = null;
    setLosslessLevel(null);
  }

  function requestPcm(on: boolean) {
    const ch = pcmChannelRef.current;
    if (ch && ch.readyState === "open") ch.send(JSON.stringify({ pcm: on }));
  }

  /** The worklet + gain node, created once per audio context. */
  function ensurePcmPlayer(): Promise<boolean> {
    if (pcmReadyRef.current) return pcmReadyRef.current;
    pcmReadyRef.current = (async () => {
      const ctx = ctxRef.current;
      if (!ctx || !ctx.audioWorklet) return false;
      try {
        await ctx.audioWorklet.addModule("/flowline-pcm-worklet.js");
        const node = new AudioWorkletNode(ctx, "flowline-pcm", { numberOfInputs: 0, outputChannelCount: [2] });
        const gain = ctx.createGain();
        gain.gain.value = muted ? 0 : volume / 100;
        const mon = createMonitor(ctx, monitorRef.current);
        node.connect(mon.input);
        mon.output.connect(gain).connect(ctx.destination);
        pcmMonitorRef.current = mon;
        node.port.onmessage = e => {
          const m = e.data;
          if (m.type === "playing") setLosslessActive(true);
          else if (m.type === "stat") { losslessLevelRef.current = m.level; setLosslessLevel(m.level); }
          else if (m.type === "underrun") {
            const now = Date.now();
            underrunsRef.current = [...underrunsRef.current.filter(t => now - t < 10000), now];
            if (underrunsRef.current.length >= 3) fallBack();
          }
        };
        pcmNodeRef.current = node;
        pcmGainRef.current = gain;
        return true;
      } catch (err) {
        console.error("[Live] lossless player failed", err);
        return false;
      }
    })();
    return pcmReadyRef.current;
  }

  function fallBack() {
    fellBackRef.current = true;
    setLosslessFellBack(true);
    underrunsRef.current = [];
    requestPcm(false);
    stopLossless();
  }

  async function startLossless() {
    if (!(await ensurePcmPlayer())) return;
    fellBackRef.current = false;
    setLosslessFellBack(false);
    underrunsRef.current = [];
    requestPcm(true);
  }

  function setupPcmChannel(ch: RTCDataChannel) {
    if (ch.label !== "pcm") return;
    ch.binaryType = "arraybuffer";
    pcmChannelRef.current = ch;
    ch.onmessage = ev => {
      if (typeof ev.data === "string") {
        let m: any;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.type !== "lossless") return;
        if (m.on) setLosslessOffer({ rate: Number(m.rate) || 48000, bits: Number(m.bits) || 24 });
        else { setLosslessOffer(null); stopLossless(); }
        if (m.reason === "slow") { fallBack(); return; }
        if (m.on && losslessWantedRef.current && !fellBackRef.current) startLossless();
        return;
      }
      const node = pcmNodeRef.current;
      if (!node) return;
      pcmBytesRef.current += (ev.data as ArrayBuffer).byteLength;
      const pcm = decodePcm(ev.data as ArrayBuffer);
      if (pcm) node.port.postMessage({ type: "pcm", rate: pcm.rate, l: pcm.l, r: pcm.r }, [pcm.l.buffer, pcm.r.buffer]);
    };
  }

  // ---- talkback (0.7): hold the button, voice goes to the studio over the "talk" channel
  function setupTalkChannel(ch: RTCDataChannel) {
    ch.binaryType = "arraybuffer";
    talkChannelRef.current = ch;
    ch.onmessage = ev => {
      if (typeof ev.data !== "string") return;
      let m: any;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.type !== "talkback") return;
      setTalkback({ on: m.on === true, talker: typeof m.talker === "string" ? m.talker : "" });
      if (m.on !== true && talkingRef.current) stopTalk();
    };
    ch.onclose = () => { if (talkChannelRef.current === ch) { talkChannelRef.current = null; setTalkback(null); stopTalk(); } };
  }

  function sendTalkFrame(buf: ArrayBuffer) {
    const ch = talkChannelRef.current;
    if (!talkingRef.current || !ch || ch.readyState !== "open" || ch.bufferedAmount > 64 * 1024) return;
    const samples = new Uint8Array(buf);
    const packet = new Uint8Array(8 + samples.length);
    const view = new DataView(packet.buffer);
    packet[0] = 70; packet[1] = 84; packet[2] = 1; packet[3] = 0; // "FT", version 1, flags
    view.setUint32(4, talkSeqRef.current++ >>> 0, true);
    packet.set(samples, 8);
    ch.send(packet.buffer);
  }

  async function ensureMic(): Promise<boolean> {
    if (micRef.current) return true;
    const ctx = ctxRef.current;
    if (!ctx || !ctx.audioWorklet || !navigator.mediaDevices?.getUserMedia) return false;
    try {
      // iOS: recording needs this session type (playback alone would refuse the mic)
      try { const session = (navigator as any).audioSession; if (session) session.type = "play-and-record"; } catch { /* older Safari */ }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      await ctx.audioWorklet.addModule("/flowline-talk-worklet.js");
      const node = new AudioWorkletNode(ctx, "flowline-talk", { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      const sink = ctx.createGain();
      sink.gain.value = 0; // keeps the node running, plays nothing
      ctx.createMediaStreamSource(stream).connect(node).connect(sink).connect(ctx.destination);
      node.port.onmessage = e => sendTalkFrame(e.data as ArrayBuffer);
      micRef.current = { stream, node };
      return true;
    } catch (err) {
      console.error("[Live] microphone failed", err);
      return false;
    }
  }

  async function startTalk() {
    if (talkingRef.current || !talkback?.on) return;
    if (talkback.talker && Date.now() - talkEndedAtRef.current > 1500) return; // someone else has the floor
    talkingRef.current = true;
    setTalking(true);
    setTalkError(false);
    await ctxRef.current?.resume().catch(() => {});
    const ok = await ensureMic();
    if (!ok) { talkingRef.current = false; setTalking(false); setTalkError(true); return; }
    if (!talkingRef.current) return; // let go while the permission prompt was open
    micRef.current?.node.port.postMessage({ type: "on", on: true });
  }

  function stopTalk() {
    if (!talkingRef.current) return;
    talkingRef.current = false;
    talkEndedAtRef.current = Date.now();
    setTalking(false);
    micRef.current?.node.port.postMessage({ type: "on", on: false });
    const ch = talkChannelRef.current;
    if (ch && ch.readyState === "open") ch.send(JSON.stringify({ talk: false }));
  }

  function releaseMic() {
    stopTalk();
    micRef.current?.stream.getTracks().forEach(t => t.stop());
    micRef.current?.node.disconnect();
    micRef.current = null;
  }

  function toggleLossless(on: boolean) {
    setLosslessWanted(on);
    localStorage.setItem(LOSSLESS_KEY, on ? "1" : "0");
    if (on) startLossless();
    else { requestPcm(false); stopLossless(); }
  }

  function closePeer() {
    pcmChannelRef.current = null;
    stopTalk();
    talkChannelRef.current = null;
    setTalkback(null);
    stopLossless();
    setLosslessOffer(null);
    pcRef.current?.close();
    pcRef.current = null;
    streamRef.current?.getTracks().forEach(t => streamRef.current?.removeTrack(t));
    analysersRef.current = null;
    opusPathRef.current?.src.disconnect();
    opusPathRef.current?.gain.disconnect();
    opusPathRef.current = null;
  }

  function buildOpusPath(stream: MediaStream) {
    const ctx = ctxRef.current;
    if (!ctx) return;
    try {
      opusPathRef.current?.src.disconnect();
      opusPathRef.current?.gain.disconnect();
      const src = ctx.createMediaStreamSource(stream);
      const mon = createMonitor(ctx, monitorRef.current);
      const gain = ctx.createGain();
      gain.gain.value = 0; // the levels effect turns it on when needed
      src.connect(mon.input);
      mon.output.connect(gain).connect(ctx.destination);
      opusPathRef.current = { src, mon, gain };
    } catch (err) {
      opusPathRef.current = null; // stereo from the element still works
      console.error("[Live] monitor path failed", err);
    }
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
    pc.ondatachannel = e => (e.channel.label === "talk" ? setupTalkChannel(e.channel) : setupPcmChannel(e.channel));
    pc.ontrack = e => {
      // as little buffering as the browser allows: the point is to hear changes now
      const r = e.receiver as RTCRtpReceiver & { jitterBufferTarget?: number; playoutDelayHint?: number };
      try { r.jitterBufferTarget = 0; } catch { /* not supported */ }
      try { r.playoutDelayHint = 0; } catch { /* not supported */ }
      streamRef.current?.addTrack(e.track);
      audioRef.current?.play().catch(() => {});
      attachMeter(new MediaStream([e.track]));
      buildOpusPath(new MediaStream([e.track]));
    };
    pc.onconnectionstatechange = () => {
      if (!activeRef.current || pcRef.current !== pc) return;
      if (pc.connectionState === "connected") { setPhase("live"); setMessage(null); }
      if (pc.connectionState === "failed") {
        setPhase("connecting");
        setMessage({ key: "retrying" });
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
      // iOS: Web Audio (lossless path) is silenced by the ring switch unless the session is "playback"
      const session = (navigator as any).audioSession;
      if (session) session.type = "playback";
    } catch { /* older Safari */ }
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
        setMessage({ key: "expired" });
      } else if (msg.type === "joined") {
        iceRef.current = msg.iceServers ?? [];
        if (typeof msg.host === "string") setHost(msg.host);
        if (typeof msg.startedAt === "number") setStartedAt(msg.startedAt);
        setNote(typeof msg.note === "string" ? msg.note : "");
        setStudioMuted(msg.muted === true);
        if (!msg.live) { setPhase("paused"); setMessage({ key: "offline" }); }
      } else if (msg.type === "offer") {
        handleOffer(msg.sdp).catch(err => {
          console.error("[Live] offer failed", err);
          setPhase("error");
          setMessage({ key: "browser" });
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
        setMessage({ key: "offline" });
      } else if (msg.type === "resumed") {
        setPhase("connecting");
        setMessage(null);
      } else if (msg.type === "ended") {
        activeRef.current = false;
        closePeer();
        setPhase("ended");
        setMessage({ key: "ended" });
      } else if (msg.type === "error") {
        activeRef.current = false;
        closePeer();
        setPhase("error");
        setMessage(typeof msg.code === "string" && msg.code in TEXT.en.msg ? { key: msg.code as MsgKey } : msg.error ? { raw: String(msg.error) } : { key: "failed" });
      }
    };
    ws.onclose = () => {
      if (!activeRef.current) return;
      activeRef.current = false;
      closePeer();
      setPhase("error");
      setMessage({ key: "closed" });
    };
  }

  function stop() {
    activeRef.current = false;
    closePeer();
    releaseMic(); // the browser's "microphone in use" indicator goes away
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

  const tone = PHASE_TONE[phase];
  const label = t.phase[phase];
  const messageText = message ? ("key" in message ? t.msg[message.key] : message.raw) : null;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 50 ? Volume1 : Volume2;

  // "01  STREAM": the plugin's section caption
  const caption = (n: string, text: string, right?: React.ReactNode) => (
    <div className="flex items-baseline justify-between gap-4">
      <h2 className="flex items-baseline gap-3 text-[11px] font-bold uppercase tracking-[0.18em] text-foreground/85">
        <span className="font-mono text-xs font-normal tracking-normal text-primary">{n}</span>
        {text}
      </h2>
      {right}
    </div>
  );
  const wordTone = phase === "error" ? "text-destructive" : phase === "idle" || phase === "ended" || phase === "login" ? "text-muted-foreground" : "text-foreground";

  return (
    <div className="dark fl-lux min-h-[100dvh] bg-background text-foreground flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <header className="px-6 h-16 border-b border-border flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <img src={leflowLogo} alt="" className="h-6 w-auto invert select-none" draggable={false} />
          <span className="font-display text-xl font-semibold tracking-[-0.02em]">Flowline</span>
        </div>
        {lang && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => chooseLang(lang === "en" ? "sr" : "en")}
            aria-label={`${t.language}: ${t.other}`}
            data-testid="button-language"
          >
            <Languages className="w-4 h-4" /> {t.other}
          </Button>
        )}
      </header>

      {!lang ? (
        <main className="flex-1 flex items-center justify-center px-6 py-16">
          <div className="w-full max-w-sm text-center">
            <h1 className="display-md">Flowline</h1>
            <p className="mt-4 text-muted-foreground">{t.choose}</p>
            <p className="text-muted-foreground" lang="sr">{t.chooseSr}</p>
            <div className="mt-8 grid grid-cols-2 gap-3">
              <Button size="lg" className="fl-satin" onClick={() => chooseLang("en")} data-testid="button-lang-en">English</Button>
              <Button size="lg" variant="outline" onClick={() => chooseLang("sr")} data-testid="button-lang-sr" lang="sr">Srpski</Button>
            </div>
          </div>
        </main>
      ) : (

      <main className="flex-1 flex justify-center px-6 py-8 md:py-14">
        <div className="w-full max-w-lg">
          {!listening && (
            <div className="mb-8">
              <h1 className="display-md">{t.title}</h1>
              <p className="mt-4 text-muted-foreground leading-relaxed">
                {t.intro}
                {host && <> {t.hostLead} <span className="text-foreground font-medium">{host}</span>.</>}
              </p>
              <p className="mt-3 text-sm text-muted-foreground inline-flex items-center gap-2">
                <Headphones className="w-4 h-4 text-primary" /> {t.headphones}
              </p>
              {!signedIn && phase === "idle" && (
                <p className="mt-3 text-sm text-muted-foreground">{t.inviteOnly}</p>
              )}
            </div>
          )}

          {/* 01 stream: the state in big type, the timer, the one action */}
          <section className={listening ? "" : "border-t border-border pt-6"} aria-label={t.stream}>
            {caption("01", t.stream, listening && host ? <span className="text-xs text-muted-foreground truncate">{t.hostLead} <span className="text-foreground">{host}</span></span> : undefined)}
            <div className="mt-4 flex items-center justify-between gap-4" role="status">
              <div className="flex items-center gap-3 min-w-0">
                <LevelMark tone={tone} className="w-6 h-6" />
                <span className={`font-display text-3xl md:text-4xl font-semibold tracking-[-0.02em] truncate ${wordTone}`}>{label}</span>
              </div>
              {listening && startedAt && (
                <span className="font-mono text-2xl tabular-nums" aria-label={t.duration}>{formatElapsed(now - startedAt)}</span>
              )}
            </div>

            <div className="mt-6">
              {listening ? (
                <Button variant="outline" size="lg" className="w-full" onClick={() => { stop(); setPhase("idle"); setMessage(null); }}>
                  <Square className="w-4 h-4" /> {t.stop}
                </Button>
              ) : phase === "login" ? (
                <Button asChild size="lg" className="w-full fl-satin" data-testid="button-login">
                  <Link href={`/prijava?next=${encodeURIComponent(`/flowline/${id}`)}`}>
                    <LogIn className="w-4 h-4" /> {t.signIn}
                  </Link>
                </Button>
              ) : (
                <Button size="lg" onClick={start} disabled={!id} className="w-full fl-satin" data-testid="button-listen">
                  <Play className="w-4 h-4" /> {t.listen}
                </Button>
              )}
            </div>

            {messageText && <p className="mt-4 text-sm text-muted-foreground" role="status">{messageText}</p>}
            {listening && studioMuted && (
              <p className="mt-4 text-sm text-amber-400" role="status">{t.studioMuted}</p>
            )}
            {listening && note && (
              <div className="mt-5 border-l-2 border-primary pl-4 py-1" role="status">
                <p className="text-xs text-muted-foreground">{t.note}</p>
                <p className="mt-1">{note}</p>
              </div>
            )}
          </section>

          {listening && (
            <section className="mt-8 border-t border-border pt-6 space-y-6" aria-label={t.sound}>
              {caption("02", t.sound)}

              {/* level of what arrives: L / R, one segment per dB like the plugin's meter */}
              <div aria-hidden>
                <div className="space-y-2">
                  {["L", lang === "sr" ? "D" : "R"].map((ch, i) => (
                    <div key={ch} className="flex items-center gap-3">
                      <span className="font-mono text-[11px] text-muted-foreground w-3">{ch}</span>
                      <div className="flowline-meter flex-1">
                        <div ref={meterRefs[i]} className="flowline-meter-fill" style={{ clipPath: "inset(0 100% 0 0)" }} />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="relative ml-6 mt-2 h-3 font-mono text-[10px] text-muted-foreground/70">
                  {[-60, -48, -36, -24, -12, -6, 0].map(db => (
                    <span
                      key={db}
                      className="absolute top-0"
                      style={{ left: `${((db + 60) / 60) * 100}%`, transform: db === -60 ? "none" : db === 0 ? "translateX(-100%)" : "translateX(-50%)" }}
                    >
                      {db}
                    </span>
                  ))}
                </div>
              </div>

              {/* volume */}
              <div className="flex items-center gap-3">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => setMuted(m => !m)}
                  aria-label={muted ? t.unmute : t.mute}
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
                      aria-label={t.volume}
                      className="flex-1"
                      data-testid="slider-volume"
                    />
                    <span className="font-mono text-xs text-muted-foreground w-9 text-right">{muted ? 0 : volume}%</span>
                  </>
                ) : (
                  <span className="text-xs text-muted-foreground">{t.phoneVolume}</span>
                )}
              </div>

              {/* listen as: four keys like the plugin's quality row */}
              <div>
                <p className="text-sm font-medium">{t.monitor}</p>
                <div className="mt-2 grid grid-cols-4 gap-2" role="radiogroup" aria-label={t.monitor}>
                  {MONITOR_MODES.map(m => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={monitor === m}
                      onClick={() => setMonitor(m)}
                      className={`h-10 rounded-lg text-sm font-medium transition-colors ${monitor === m ? "fl-satin" : "border border-border bg-card text-foreground hover:bg-muted"}`}
                      data-testid={`monitor-${m}`}
                    >
                      {MONITOR_LABEL[m]}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-xs text-muted-foreground">{t.monitorHint[monitor]}</p>
              </div>

              {losslessOffer && (
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{t.lossless}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {losslessWanted && !losslessFellBack
                        ? t.losslessHint(losslessOffer.bits, String(losslessOffer.rate / 1000).replace(".", lang === "sr" ? "," : "."))
                        : losslessFellBack ? t.losslessSlow : t.losslessOff}
                    </p>
                    {losslessFellBack && losslessWanted && (
                      <button type="button" onClick={() => startLossless()} className="mt-1 text-xs font-medium text-primary link-sweep" data-testid="button-lossless-retry">
                        {t.tryAgain}
                      </button>
                    )}
                  </div>
                  <Switch checked={losslessWanted} onCheckedChange={toggleLossless} aria-label={t.lossless} data-testid="switch-lossless" />
                </div>
              )}

              {talkback && (() => {
                const otherTalking = !talking && !!talkback.talker && Date.now() - talkEndedAtRef.current > 1500;
                const disabled = !talkback.on || otherTalking || phase !== "live";
                return (
                  <div>
                    <Button
                      type="button"
                      size="lg"
                      variant={talking ? "default" : "outline"}
                      disabled={disabled}
                      aria-pressed={talking}
                      className={`w-full select-none touch-none [-webkit-touch-callout:none] ${talking ? "fl-satin" : ""}`}
                      onPointerDown={e => { if (e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); startTalk(); }}
                      onPointerUp={stopTalk}
                      onPointerCancel={stopTalk}
                      onLostPointerCapture={stopTalk}
                      onKeyDown={e => { if ((e.key === " " || e.key === "Enter") && !e.repeat) { e.preventDefault(); startTalk(); } }}
                      onKeyUp={e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); stopTalk(); } }}
                      onBlur={stopTalk}
                      onContextMenu={e => e.preventDefault()}
                      data-testid="button-talk"
                    >
                      <Mic className="w-4 h-4" /> {talking ? t.talking : t.talk}
                    </Button>
                    <p className={`mt-2 text-xs ${talkError ? "text-destructive" : otherTalking ? "text-primary" : "text-muted-foreground"}`} role="status">
                      {talkError ? t.talkMic : !talkback.on ? t.talkOff : otherTalking ? t.talkBusy(talkback.talker) : t.talkHint}
                    </p>
                  </div>
                );
              })()}

              {phase === "live" && (
                <dl className="grid grid-cols-3 divide-x divide-border border-y border-border">
                  <div className="py-3 pr-3">
                    <dt className="flowline-label">{t.latency}</dt>
                    <dd className="font-mono mt-1.5">{stats.latencyMs != null ? `~${stats.latencyMs} ms` : "-"}</dd>
                  </div>
                  <div className="py-3 px-3">
                    <dt className="flowline-label">{t.bitrate}</dt>
                    <dd className="font-mono mt-1.5">{stats.kbps != null ? `${stats.kbps} kb/s` : "-"}</dd>
                  </div>
                  <div className="py-3 pl-3">
                    <dt className="flowline-label">{t.sound}</dt>
                    <dd className="font-mono mt-1.5">{losslessActive && losslessOffer ? `${losslessOffer.bits}-bit / ${String(losslessOffer.rate / 1000).replace(".", lang === "sr" ? "," : ".")}k` : stats.channels === 2 ? "Stereo" : stats.channels === 1 ? "Mono" : "-"}</dd>
                  </div>
                </dl>
              )}
            </section>
          )}

          {listening && (
            <section className="mt-8 border-t border-border pt-6" aria-label={t.commentTitle}>
              {caption("03", t.commentTitle)}
              <p className="mt-2 text-xs text-muted-foreground">{t.commentHint}</p>
              <form onSubmit={sendComment} className="mt-3 flex gap-2">
                <Input
                  value={comment}
                  onChange={e => setComment(e.target.value)}
                  maxLength={300}
                  placeholder={t.commentPlaceholder}
                  aria-label={t.commentTitle}
                  data-testid="input-comment"
                />
                <Button type="submit" className="fl-satin" disabled={!comment.trim() || phase !== "live"} data-testid="button-comment">
                  <RollLabel on={justSent} from={<><Send className="w-4 h-4" /> {t.send}</>} to={t.sent} />
                </Button>
              </form>
              {sentLog.length > 0 && (
                <ul className="mt-3 divide-y divide-border text-sm">
                  {sentLog.map(c => (
                    <li key={c.at} className="py-2 flex gap-3">
                      <span className="font-mono text-xs text-muted-foreground pt-0.5">{formatClock(c.at, lang)}</span>
                      <span className="min-w-0 break-words">{c.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

        </div>
      </main>
      )}
      <footer className="px-6 h-12 border-t border-border flex items-center justify-between font-mono text-[11px] text-muted-foreground">
        <span>Flowline</span>
        <span>Studio LeFlow</span>
      </footer>
      <audio ref={audioRef} playsInline autoPlay className="hidden" />
    </div>
  );
}
