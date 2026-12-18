import { randomBytes } from "crypto";
import type { IncomingMessage } from "http";
import type { Express, RequestHandler } from "express";
import { WebSocketServer, WebSocket } from "ws";
import rateLimit from "express-rate-limit";
import { getTrustedClientIp } from "./client-ip";
import { hardwareFrom, isDisposableEmail, trialMarks, TRIAL_NETWORK_DAYS } from "./live-trial";
import { verifyToken } from "./jwt-auth";
import { storage } from "./storage";
import { sendPushToUser } from "./push";
import { broadcastToUser } from "./websocket-helpers";
import type { User } from "@shared/schema";

// Flowline: the studio's VST3 plugin on the master bus streams the mix to
// invited listeners over WebRTC. This module is the signaling relay (SDP
// offers/answers between plugin and listeners) plus access control. The audio
// goes peer-to-peer and never touches this server. Sessions live in memory.
//
// Access (2026-12-07): the producer signs in to the plugin with their site
// account and needs a live licence (`users.live_license_until`, set by the
// Super Admin in Korisnici). They pick which site users may listen; only those
// users (plus the producer) can join, signed in. Invited users get a site
// notification + push with the link.
//
// Protocol (JSON over WS /api/live):
//   plugin   -> {type:"publish", token, id?}            id = resume after a drop
//   server   -> {type:"published", id, url, iceServers}
//   plugin   -> {type:"allow", users:[userId...]}       full list, replaces the old one
//   server   -> {type:"allowed", users:[{id,username}]}
//   server   -> {type:"listener-join", listener, name}  plugin then sends an offer
//   plugin   -> {type:"offer", to, sdp}                 complete SDP (non-trickle)
//   server   -> {type:"answer", from, sdp}
//   server   -> {type:"listener-leave", listener}
//   server   -> {type:"listeners", count, names}
//   plugin   -> {type:"note", text}                   message shown on listeners' screens ("" clears)
//   plugin   -> {type:"mute", on}                     listeners see "utišano" (the plugin sends silence)
//   server   -> {type:"comment", name, text, at}      a listener's comment
//   plugin   -> {type:"stop"}
//   listener -> {type:"listen", id, token}
//   server   -> {type:"login-required"}                 no / expired token
//   server   -> {type:"joined", iceServers, live, host, startedAt, note, muted}
//   server   -> {type:"note", text} / {type:"muted", on}
//   listener -> {type:"comment", text}                  max 300 chars, one per 3 s
//   server   -> {type:"offer", sdp}
//   listener -> {type:"answer", sdp} / {type:"retry"}
//   server   -> {type:"paused"} / {type:"resumed"} / {type:"ended"} / {type:"error", error, code}
//               codes: login, license, busy, not_live, not_allowed, removed, full (clients translate by code)
//   server   -> {type:"presence", now, users:[{id, state, at}], knocks:[{id, username, at}]}
//               state: opened (page open, not listening yet) / listening / left; knocks = signed-in
//               people NOT on the list who opened the link (the plugin offers "Add")
//   REST POST /api/live/:id/seen (listener page on load) -> opened, or a knock
//
// Docs: docs/features/live-stream.md

const MAX_ALLOWED = 20;
const MAX_CONNECTIONS_PER_IP = 20;
const RESUME_GRACE_MS = 5 * 60_000; // plugin offline this long -> session ends
const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

type Listener = { ws: WebSocket; userId: number; username: string };

type Session = {
  id: string;
  ownerId: number;
  ownerName: string;
  publisher: WebSocket | null;
  allowed: Map<number, string>; // userId -> username
  invited: Set<number>; // already notified, so re-sending the list doesn't spam
  listeners: Map<string, Listener>;
  expireTimer: NodeJS.Timeout | null;
  startedAt: number;
  note: string;
  muted: boolean;
  presence: Map<number, { state: "opened" | "listening" | "left"; at: number }>; // allowed users only
  knocks: Map<number, { username: string; at: number }>; // not allowed, opened the link
};

const KNOCK_TTL_MS = 15 * 60_000;
const MAX_KNOCKS = 5;

const sessions = new Map<string, Session>();
const connectionsPerIp = new Map<string, number>();

function newId(len: number): string {
  const bytes = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += ID_ALPHABET[bytes[i]! % ID_ALPHABET.length];
  return s;
}

type IceServer = { urls: string; username?: string; credential?: string };

// Relay for networks where a direct connection is impossible (mobile carriers put phones behind
// their own NAT, so a listener on mobile data hangs on "Connecting" without one).
//  - Cloudflare Realtime TURN: LIVE_TURN_KEY_ID + LIVE_TURN_KEY_TOKEN. Short-lived credentials are
//    minted here and cached (valid 48 h, renewed every 6 h), so no password ever sits in the plugin.
//  - Or a fixed relay: LIVE_TURN_URL (comma-separated) + LIVE_TURN_USERNAME + LIVE_TURN_CREDENTIAL.
// Without either, only STUN: listeners on strict networks can't connect.
const TURN_TTL_S = 48 * 3600;
const TURN_REFRESH_MS = 6 * 3_600_000;
let turnCache: { servers: IceServer[]; at: number } | null = null;
let turnFetching = false;

async function refreshCloudflareTurn() {
  const keyId = process.env.LIVE_TURN_KEY_ID, token = process.env.LIVE_TURN_KEY_TOKEN;
  if (!keyId || !token || turnFetching) return;
  turnFetching = true;
  try {
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials/generate-ice-servers`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ ttl: TURN_TTL_S }),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`TURN credentials: HTTP ${res.status}`);
    const body: any = await res.json();
    const list: any[] = Array.isArray(body?.iceServers) ? body.iceServers : body?.iceServers ? [body.iceServers] : [];
    const servers: IceServer[] = [];
    for (const entry of list) {
      const urls: string[] = Array.isArray(entry?.urls) ? entry.urls : typeof entry?.urls === "string" ? [entry.urls] : [];
      for (const u of urls) {
        if (!u.startsWith("turn")) continue; // their STUN entries are added separately
        servers.push({ urls: u, username: entry.username, credential: entry.credential });
      }
    }
    if (servers.length === 0) throw new Error("TURN credentials: no relay in the answer");
    turnCache = { servers, at: Date.now() };
  } catch (err) {
    console.error("[LiveStream] TURN credentials failed", err);
  } finally {
    turnFetching = false;
  }
}

function relayServers(): IceServer[] {
  if (process.env.LIVE_TURN_KEY_ID) {
    if (!turnCache || Date.now() - turnCache.at > TURN_REFRESH_MS) void refreshCloudflareTurn();
    return turnCache?.servers ?? [];
  }
  if (process.env.LIVE_TURN_URL) {
    return process.env.LIVE_TURN_URL.split(",").map(u => u.trim()).filter(Boolean)
      .map(urls => ({ urls, username: process.env.LIVE_TURN_USERNAME, credential: process.env.LIVE_TURN_CREDENTIAL }));
  }
  return [];
}

/** ICE servers for a peer. The plugin (libdatachannel) relays over UDP only, so it gets just the
 *  UDP relay URLs; browsers get all of them (TCP/TLS on 443 gets through the strictest networks). */
export function iceServers(forPlugin = false): IceServer[] {
  const stun: IceServer[] = [{ urls: "stun:stun.cloudflare.com:3478" }, { urls: "stun:stun.l.google.com:19302" }];
  const relays = relayServers().filter(r => !forPlugin || (!r.urls.startsWith("turns:") && !/transport=tcp/i.test(r.urls)));
  return [...stun, ...relays];
}

// warm the cache at startup so the first stream after a deploy already has the relay
void refreshCloudflareTurn();

// ---- Settings the owner changes in admin "Flowline" (settings row "flowline_config").
// Read synchronously from this cache; loaded at startup, replaced on save.
export type FlowlineConfig = {
  streaming: boolean;       // off = nobody can start a stream (turning it off stops the running ones)
  trialEnabled: boolean;    // off = no new free trials (running ones continue)
  trialMinutes: number;     // free trial length (owner 2026-12-07: 60)
  trialsPerNetwork: number; // trials per network in TRIAL_NETWORK_DAYS
  maxListeners: number;     // per stream
  deviceMoveDays: number;   // a paid licence can move to another computer once per this many days
};
const DEFAULT_CONFIG: FlowlineConfig = { streaming: true, trialEnabled: true, trialMinutes: 60, trialsPerNetwork: 2, maxListeners: 10, deviceMoveDays: 30 };
let config: FlowlineConfig = { ...DEFAULT_CONFIG };
export const flowlineConfig = () => config;

function clampInt(v: unknown, min: number, max: number, fallback: number) {
  const n = typeof v === "number" ? v : Number.parseInt(String(v), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

function sanitizeConfig(raw: any, base: FlowlineConfig): FlowlineConfig {
  const r = raw && typeof raw === "object" ? raw : {};
  return {
    streaming: typeof r.streaming === "boolean" ? r.streaming : base.streaming,
    trialEnabled: typeof r.trialEnabled === "boolean" ? r.trialEnabled : base.trialEnabled,
    trialMinutes: clampInt(r.trialMinutes ?? base.trialMinutes, 5, 7 * 24 * 60, base.trialMinutes),
    trialsPerNetwork: clampInt(r.trialsPerNetwork ?? base.trialsPerNetwork, 1, 50, base.trialsPerNetwork),
    maxListeners: clampInt(r.maxListeners ?? base.maxListeners, 1, 20, base.maxListeners),
    deviceMoveDays: clampInt(r.deviceMoveDays ?? base.deviceMoveDays, 0, 365, base.deviceMoveDays),
  };
}

export async function loadFlowlineConfig() {
  try {
    const row = await storage.getSetting("flowline_config");
    if (row) config = sanitizeConfig(JSON.parse(row.value), DEFAULT_CONFIG);
  } catch (err) {
    console.error("[LiveStream] config load failed", err);
  }
}

// Recent refused trials for the admin tab (in memory: since the last server start).
type Refusal = { at: string; userId: number; username: string; reason: string };
const refusals: Refusal[] = [];
function refuse(user: { id: number; username: string }, reason: string) {
  console.log(`[Flowline trial] refused user=${user.id} reason=${reason}`);
  refusals.unshift({ at: new Date().toISOString(), userId: user.id, username: user.username, reason });
  if (refusals.length > 50) refusals.length = 50;
}
/** Oldest plugin that may start a trial (it shows the trial in minutes). */
const TRIAL_MIN_PLUGIN = [0, 6, 2];

function pluginAtLeast(header: unknown, min: number[]): boolean {
  if (typeof header !== "string") return false;
  const v = header.trim().split(".").map(n => Number.parseInt(n, 10));
  for (let i = 0; i < min.length; i++) {
    const x = Number.isFinite(v[i]) ? v[i]! : 0;
    if (x !== min[i]) return x > min[i]!;
  }
  return true;
}

/** The plugin's computer id: SHA-256 hex, sent as X-Flowline-Device and in "publish". */
export function deviceFrom(value: unknown): string | null {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value) ? value : null;
}

/** Is this computer the one the licence is locked to, and when may it be moved? */
export function liveDevice(
  user: Pick<User, "liveDeviceHash" | "liveDeviceBoundAt"> & Partial<Pick<User, "liveLicenseUntil" | "liveTrialStartedAt">>,
  device: string | null,
) {
  const state = !user.liveDeviceHash ? "none" : device && user.liveDeviceHash === device ? "this" : "other";
  const boundAt = user.liveDeviceBoundAt ? new Date(user.liveDeviceBoundAt) : null;
  const moveAt = boundAt ? new Date(boundAt.getTime() + config.deviceMoveDays * 86_400_000) : null;
  // a running free trial stays on the computer it was started on (no farming trials on throwaway machines)
  const lic = liveLicense({ liveLicenseUntil: user.liveLicenseUntil ?? null, liveTrialStartedAt: user.liveTrialStartedAt ?? null });
  const trialLocked = state === "other" && lic.active && lic.trial;
  const canMove = !trialLocked && (state !== "other" || !moveAt || moveAt.getTime() <= Date.now());
  return { state, canMove, trialLocked, moveAvailableAt: state === "other" && !canMove && !trialLocked ? moveAt!.toISOString() : null };
}

/**
 * Licence state shown in the plugin. `trial` = the current (or last, if expired)
 * licence is the free trial; `trialAvailable` = this account never had a trial or any licence.
 */
export function liveLicense(user: Pick<User, "liveLicenseUntil"> & Partial<Pick<User, "liveTrialStartedAt">>) {
  const until = user.liveLicenseUntil ? new Date(user.liveLicenseUntil) : null;
  const trialStart = user.liveTrialStartedAt ? new Date(user.liveTrialStartedAt) : null;
  const active = !!until && until.getTime() > Date.now();
  const daysLeft = active ? Math.ceil((until!.getTime() - Date.now()) / 86_400_000) : 0;
  // a trial licence ends no later than one trial length after it started (7-day trials from 0.5.1 still count as trials)
  const trial = !!until && !!trialStart && until.getTime() <= trialStart.getTime() + 7 * 86_400_000 + 60_000;
  const minutesLeft = active ? Math.ceil((until!.getTime() - Date.now()) / 60_000) : 0;
  const trialAvailable = !trialStart && !until && config.trialEnabled;
  return { active, until: until ? until.toISOString() : null, daysLeft, minutesLeft, trial, trialAvailable, trialMinutes: config.trialMinutes };
}

async function userFromToken(token: unknown): Promise<User | null> {
  if (typeof token !== "string" || !token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = await storage.getUser(payload.userId);
  if (!user || user.banned) return null;
  return user;
}

function send(ws: WebSocket | null | undefined, msg: object) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function linkPath(id: string) {
  return `/flowline/${id}`;
}

function publicUrl(id: string) {
  const base = (process.env.APP_URL || "https://studioleflow.com").replace(/\/$/, "");
  return base + linkPath(id);
}

function listenerSummary(s: Session) {
  const names = [...new Set([...s.listeners.values()].map(l => l.username))];
  return { type: "listeners", count: s.listeners.size, names };
}

/** Tells the plugin who has the link open, who listens, who left, and who would like to listen. */
function sendPresence(s: Session) {
  const now = Date.now();
  for (const [id, k] of s.knocks) if (now - k.at > KNOCK_TTL_MS || s.allowed.has(id)) s.knocks.delete(id);
  const knocks = [...s.knocks].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_KNOCKS)
    .map(([id, k]) => ({ id, username: k.username, at: k.at }));
  const users = [...s.presence].filter(([id]) => s.allowed.has(id)).map(([id, p]) => ({ id, state: p.state, at: p.at }));
  send(s.publisher, { type: "presence", now, users, knocks });
}

function markPresence(s: Session, userId: number, state: "opened" | "listening" | "left") {
  if (userId === s.ownerId || !s.allowed.has(userId)) return;
  const was = s.presence.get(userId);
  if (state === "opened" && was?.state === "listening") return; // a second tab doesn't undo listening
  if (state === "left" && [...s.listeners.values()].some(l => l.userId === userId)) return; // still on another device
  s.presence.set(userId, { state, at: Date.now() });
  sendPresence(s);
}

function knock(s: Session, user: { id: number; username: string }) {
  if (user.id === s.ownerId || s.allowed.has(user.id)) return;
  s.knocks.set(user.id, { username: user.username, at: Date.now() });
  sendPresence(s);
}

/** For the link preview (WhatsApp, Viber...): who streams on this link, if it is live. */
export function livePreview(id: string): { host: string } | null {
  const s = sessions.get(id);
  return s ? { host: s.ownerName } : null;
}

function endSession(s: Session) {
  if (s.expireTimer) clearTimeout(s.expireTimer);
  for (const l of s.listeners.values()) {
    send(l.ws, { type: "ended" });
    l.ws.close();
  }
  sessions.delete(s.id);
}

/** Ends a stream from the server side: the plugin gets the error (if any) and stops, listeners see it ended. */
function stopSession(s: Session, code: string | null, error: string) {
  const pub = s.publisher;
  s.publisher = null; // so its close handler doesn't start the 5-minute resume grace for a session that's gone
  endSession(s);
  if (pub) {
    if (code) send(pub, { type: "error", code, error });
    pub.close();
  }
}

async function inviteUser(s: Session, userId: number) {
  const message = `${s.ownerName} vas poziva da slušate miks uživo (Flowline).`;
  try {
    const notif = await storage.createNotification({ userId, fromUserId: s.ownerId, type: "live", link: linkPath(s.id), message });
    broadcastToUser(userId, { type: "feed_notification", notification: { ...notif, fromUsername: s.ownerName, fromAvatarUrl: null } });
    sendPushToUser(userId, { title: "Flowline", body: message, url: linkPath(s.id), tag: `live-${s.id}`, category: "live" });
  } catch (err) {
    console.error("[LiveStream] invite failed", err);
  }
}

async function setAllowed(s: Session, raw: unknown) {
  const ids = Array.isArray(raw)
    ? [...new Set(raw.filter((v): v is number => Number.isInteger(v) && v > 0 && v !== s.ownerId))].slice(0, MAX_ALLOWED)
    : [];
  const next = new Map<number, string>();
  for (const id of ids) {
    const u = await storage.getUser(id);
    if (u && !u.banned) next.set(u.id, u.username);
  }
  s.allowed = next;

  // someone taken off the list stops hearing the mix right away
  for (const [lid, l] of s.listeners) {
    if (l.userId !== s.ownerId && !next.has(l.userId)) {
      send(l.ws, { type: "error", code: "removed", error: "Studio vam je uklonio pristup ovom prenosu." });
      l.ws.close();
      s.listeners.delete(lid);
      send(s.publisher, { type: "listener-leave", listener: lid });
    }
  }
  for (const id of next.keys()) {
    if (!s.invited.has(id)) {
      s.invited.add(id);
      void inviteUser(s, id);
    }
  }
  send(s.publisher, { type: "allowed", users: [...next].map(([id, username]) => ({ id, username })) });
  send(s.publisher, listenerSummary(s));
  sendPresence(s);
}

export function createLiveStreamServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const ip = getTrustedClientIp(req) ?? "unknown";
    if ((connectionsPerIp.get(ip) ?? 0) >= MAX_CONNECTIONS_PER_IP) {
      send(ws, { type: "error", code: "busy", error: "Previše otvorenih veza." });
      ws.close();
      return;
    }
    connectionsPerIp.set(ip, (connectionsPerIp.get(ip) ?? 0) + 1);

    let role: "publisher" | "listener" | "pending" | null = null;
    let session: Session | null = null;
    let listenerId: string | null = null;
    let lastCommentAt = 0;
    let licenseTimer: ReturnType<typeof setTimeout> | null = null;

    // messages are handled one at a time: publish/listen hit the database
    let queue = Promise.resolve();
    ws.on("message", raw => {
      queue = queue.then(() => handle(raw)).catch(err => console.error("[LiveStream] message error", err));
    });

    async function handle(raw: unknown) {
      let msg: any;
      try { msg = JSON.parse(String(raw)); } catch { return; }
      if (!msg || typeof msg.type !== "string") return;

      // ---- plugin side ----
      if (msg.type === "publish" && role === null) {
        role = "pending";
        const user = await userFromToken(msg.token);
        if (!user) {
          role = null;
          send(ws, { type: "error", code: "login", error: "Prijava je istekla. Prijavite se ponovo." });
          return;
        }
        if (!liveLicense(user).active) {
          role = null;
          send(ws, { type: "error", code: "license", error: user.liveLicenseUntil ? "Licenca za Flowline je istekla." : "Vaš nalog nema licencu za Flowline." });
          return;
        }
        if (!config.streaming) {
          role = null;
          send(ws, { type: "error", code: "paused", error: "Flowline je trenutno pauziran. Pokušajte malo kasnije." });
          return;
        }
        // the licence works on one computer; the first one to stream claims it
        const device = deviceFrom(msg.device);
        if (!device) {
          role = null;
          send(ws, { type: "error", code: "update", error: "Ažurirajte Flowline na najnoviju verziju sa studioleflow.com/flowline." });
          return;
        }
        if (!user.liveDeviceHash) await storage.setLiveDevice(user.id, device);
        else if (user.liveDeviceHash !== device) {
          role = null;
          send(ws, { type: "error", code: "device", error: "Licenca je vezana za drugi računar." });
          return;
        }
        if (ws.readyState !== WebSocket.OPEN) return;
        role = "publisher";
        const resume = typeof msg.id === "string" ? sessions.get(msg.id) : undefined;
        if (resume && resume.ownerId === user.id) {
          // the plugin came back after a network drop: same link, re-offer everyone
          if (resume.expireTimer) clearTimeout(resume.expireTimer);
          resume.expireTimer = null;
          if (resume.publisher && resume.publisher !== ws) resume.publisher.close();
          resume.publisher = ws;
          session = resume;
        } else {
          let id = newId(8);
          while (sessions.has(id)) id = newId(8);
          session = {
            id, ownerId: user.id, ownerName: user.username, publisher: ws,
            allowed: new Map(), invited: new Set(), listeners: new Map(), expireTimer: null,
            startedAt: Date.now(), note: "", muted: false, presence: new Map(), knocks: new Map(),
          };
          sessions.set(id, session);
        }
        // the licence (usually the one-hour trial) runs out mid-stream: stop it then, not at the next start
        const untilMs = user.liveLicenseUntil ? new Date(user.liveLicenseUntil).getTime() - Date.now() : 0;
        if (licenseTimer) clearTimeout(licenseTimer);
        licenseTimer = untilMs > 0 && untilMs < 24 * 3_600_000
          ? setTimeout(() => {
              const s = session;
              const trial = liveLicense(user).trial;
              send(ws, { type: "error", code: "license", error: trial ? "Probni period je istekao." : "Licenca za Flowline je istekla." });
              if (s && s.publisher === ws) stopSession(s, null, "");
              ws.close();
            }, untilMs + 1000)
          : null;
        send(ws, { type: "published", id: session.id, url: publicUrl(session.id), iceServers: iceServers(true), startedAt: session.startedAt });
        send(ws, { type: "allowed", users: [...session.allowed].map(([id, username]) => ({ id, username })) });
        send(ws, listenerSummary(session));
        sendPresence(session);
        for (const [lid, l] of session.listeners) {
          send(l.ws, { type: "resumed" });
          send(ws, { type: "listener-join", listener: lid, name: l.username });
        }
        return;
      }

      if (role === "publisher" && session) {
        if (msg.type === "offer" && typeof msg.to === "string" && typeof msg.sdp === "string") {
          send(session.listeners.get(msg.to)?.ws, { type: "offer", sdp: msg.sdp });
        } else if (msg.type === "allow") {
          await setAllowed(session, msg.users);
        } else if (msg.type === "note" && typeof msg.text === "string") {
          session.note = msg.text.trim().slice(0, 200);
          for (const l of session.listeners.values()) send(l.ws, { type: "note", text: session.note });
        } else if (msg.type === "mute") {
          session.muted = msg.on === true;
          for (const l of session.listeners.values()) send(l.ws, { type: "muted", on: session.muted });
        } else if (msg.type === "stop") {
          const s = session;
          session = null;
          role = null;
          endSession(s);
        }
        return;
      }

      // ---- listener side ----
      if (msg.type === "listen" && role === null) {
        const s = typeof msg.id === "string" ? sessions.get(msg.id) : undefined;
        if (!s) {
          send(ws, { type: "error", code: "not_live", error: "Prenos nije aktivan. Proverite link ili sačekajte da studio pokrene prenos." });
          return;
        }
        role = "pending";
        const user = await userFromToken(msg.token);
        if (!user) {
          role = null;
          send(ws, { type: "login-required" });
          return;
        }
        if (user.id !== s.ownerId && !s.allowed.has(user.id)) {
          role = null;
          knock(s, user);
          send(ws, { type: "error", code: "not_allowed", error: "Ovaj prenos je samo za pozvane. Studio vidi da želite da slušate i može da vas doda." });
          return;
        }
        if (s.listeners.size >= config.maxListeners) {
          role = null;
          send(ws, { type: "error", code: "full", error: "Prenos trenutno sluša najveći broj ljudi. Pokušajte malo kasnije." });
          return;
        }
        if (ws.readyState !== WebSocket.OPEN || !sessions.has(s.id)) return;
        role = "listener";
        session = s;
        listenerId = newId(10);
        s.listeners.set(listenerId, { ws, userId: user.id, username: user.username });
        send(ws, { type: "joined", iceServers: iceServers(), live: !!s.publisher, host: s.ownerName, startedAt: s.startedAt, note: s.note, muted: s.muted });
        send(s.publisher, { type: "listener-join", listener: listenerId, name: user.username });
        send(s.publisher, listenerSummary(s));
        markPresence(s, user.id, "listening");
        return;
      }

      if (role === "listener" && session && listenerId) {
        if (msg.type === "answer" && typeof msg.sdp === "string") {
          send(session.publisher, { type: "answer", from: listenerId, sdp: msg.sdp });
        } else if (msg.type === "comment" && typeof msg.text === "string") {
          const text = msg.text.trim().slice(0, 300);
          const now = Date.now();
          if (!text || now - lastCommentAt < 3000) return;
          lastCommentAt = now;
          const l = session.listeners.get(listenerId);
          send(session.publisher, { type: "comment", name: l?.username ?? "", text, at: now });
          send(ws, { type: "comment-sent" });
        } else if (msg.type === "retry") {
          // the listener's connection failed - ask the plugin for a fresh offer
          const l = session.listeners.get(listenerId);
          send(session.publisher, { type: "listener-join", listener: listenerId, name: l?.username ?? "" });
        }
      }
    }

    ws.on("close", () => {
      if (licenseTimer) clearTimeout(licenseTimer);
      const left = (connectionsPerIp.get(ip) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ip); else connectionsPerIp.set(ip, left);

      if (role === "listener" && session && listenerId) {
        const gone = session.listeners.get(listenerId);
        if (session.listeners.delete(listenerId)) {
          send(session.publisher, { type: "listener-leave", listener: listenerId });
          send(session.publisher, listenerSummary(session));
          if (gone) markPresence(session, gone.userId, "left");
        }
      } else if (role === "publisher" && session && session.publisher === ws) {
        // plugin lost its connection (studio internet dropped, DAW closed...):
        // keep the link alive for a while so it can come back to the same id
        const s = session;
        s.publisher = null;
        for (const l of s.listeners.values()) send(l.ws, { type: "paused" });
        s.expireTimer = setTimeout(() => endSession(s), RESUME_GRACE_MS);
      }
    });

    ws.on("error", err => console.error("[LiveStream] socket error", err));
  });

  return wss;
}

const trialLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Previše pokušaja. Pokušajte ponovo kasnije." },
});

/** REST side: the plugin's account/licence check and the admin licence switch. */
export function registerLiveRoutes(app: Express, guards: { requireVerifiedEmail: RequestHandler; requireAdmin: RequestHandler }) {
  void loadFlowlineConfig();

  // the listener page says it is open: the studio sees "opened the link", or a knock from someone not on the list.
  // Always 204, so the answer says nothing about the session.
  app.post("/api/live/:id/seen", guards.requireVerifiedEmail, async (req, res) => {
    try {
      const s = sessions.get(String(req.params.id));
      if (s?.publisher) {
        const user = await storage.getUser(req.jwtUser!.id);
        if (user && !user.banned) {
          if (s.allowed.has(user.id)) markPresence(s, user.id, "opened");
          else knock(s, user);
        }
      }
    } catch (err) {
      console.error("[LiveStream] seen failed", err);
    }
    res.status(204).end();
  });
  app.get("/api/live/me", guards.requireVerifiedEmail, async (req, res) => {
    try {
      const user = await storage.getUser(req.jwtUser!.id);
      if (!user) return res.status(404).json({ error: "Nalog nije pronađen." });
      res.json({ id: user.id, username: user.username, avatarUrl: user.avatarUrl, license: liveLicense(user), device: liveDevice(user, deviceFrom(req.get("x-flowline-device"))) });
    } catch (err) {
      console.error("[LiveStream] me failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // Dashboard panel: the account's licence (producer side) and live streams it is invited to (client side)
  app.get("/api/me/flowline", guards.requireVerifiedEmail, async (req, res) => {
    try {
      const user = await storage.getUser(req.jwtUser!.id);
      if (!user) return res.status(404).json({ error: "Nalog nije pronađen." });
      const everHad = !!user.liveLicenseUntil || !!user.liveTrialStartedAt;
      const invites = [...sessions.values()]
        .filter(s => s.publisher && s.ownerId !== user.id && s.allowed.has(user.id))
        .map(s => ({ id: s.id, host: s.ownerName, startedAt: new Date(s.startedAt).toISOString(), path: linkPath(s.id) }));
      const own = [...sessions.values()].find(s => s.publisher && s.ownerId === user.id);
      res.json({
        license: everHad ? liveLicense(user) : null,
        live: own ? { path: linkPath(own.id), listeners: own.listeners.size } : null,
        invites,
      });
    } catch (err) {
      console.error("[LiveStream] dashboard failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // the one-time free trial, started from the plugin after signing in
  app.post("/api/live/trial", guards.requireVerifiedEmail, trialLimiter, async (req, res) => {
    try {
      // who may start a trial: server/live-trial.ts (internal - messages stay neutral)
      const device = deviceFrom(req.get("x-flowline-device"));
      const hardware = hardwareFrom(req.get("x-flowline-hw"));
      const user = await storage.getUser(req.jwtUser!.id);
      if (!user) return res.status(404).json({ error: "Nalog nije pronađen." });
      if (!device || hardware.length === 0 || !pluginAtLeast(req.get("x-flowline-version"), TRIAL_MIN_PLUGIN)) {
        refuse(user, "update");
        return res.status(400).json({ code: "update", error: "Ažurirajte Flowline na najnoviju verziju sa studioleflow.com/flowline." });
      }
      if (!config.trialEnabled) {
        refuse(user, "off");
        return res.status(409).json({ code: "unavailable", error: "Probni period trenutno nije dostupan." });
      }
      if (isDisposableEmail(user.email ?? "")) {
        refuse(user, "email");
        return res.status(409).json({ code: "email", error: "Za probni period koristite stalnu email adresu." });
      }
      const started = await storage.startLiveTrial(user.id, config.trialMinutes * 60_000, {
        device,
        marks: trialMarks(device, hardware, user.email ?? `user-${user.id}`),
        ip: getTrustedClientIp(req) ?? null,
        perNetwork: config.trialsPerNetwork,
        networkDays: TRIAL_NETWORK_DAYS,
      });
      if (typeof started === "string") refuse(user, started);
      if (started === null) refuse(user, "account");
      if (started === "device") return res.status(409).json({ code: "device", error: "Probni period je na ovom računaru već iskorišćen." });
      if (started === "taken" || started === "network") return res.status(409).json({ code: "unavailable", error: "Probni period ovde nije dostupan. Ako mislite da je greška, javite se studiju." });
      if (!started) return res.status(409).json({ code: "account", error: "Probni period je za ovaj nalog već iskorišćen." });
      res.json({ license: liveLicense(started), device: liveDevice(started, device) });
    } catch (err) {
      console.error("[LiveStream] trial failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // move the licence to the computer the plugin runs on (once per LIVE_DEVICE_MOVE_DAYS)
  app.post("/api/live/device", guards.requireVerifiedEmail, trialLimiter, async (req, res) => {
    try {
      const device = deviceFrom(req.get("x-flowline-device"));
      if (!device) return res.status(400).json({ error: "Ažurirajte Flowline na najnoviju verziju sa studioleflow.com/flowline." });
      const user = await storage.getUser(req.jwtUser!.id);
      if (!user) return res.status(404).json({ error: "Nalog nije pronađen." });
      const now = liveDevice(user, device);
      if (now.trialLocked) {
        return res.status(409).json({ code: "trial", error: "Probni period radi samo na računaru na kom je pokrenut." });
      }
      if (now.state === "other" && !now.canMove) {
        return res.status(409).json({ code: "wait", moveAvailableAt: now.moveAvailableAt, error: "Licenca je nedavno prebačena. Sledeće prebacivanje je moguće kasnije, ili se javite studiju." });
      }
      const moved = now.state === "this" ? user : await storage.setLiveDevice(user.id, device);
      res.json({ license: liveLicense(moved!), device: liveDevice(moved!, device) });
    } catch (err) {
      console.error("[LiveStream] device move failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // ---- admin "Flowline" tab (Super Admin) ----
  app.get("/api/admin/flowline", guards.requireAdmin, async (_req, res) => {
    try {
      const rows = await storage.getFlowlineAccounts();
      const now = Date.now();
      const accounts = rows.map(u => {
        const lic = liveLicense(u);
        return {
          id: u.id, username: u.username, email: u.email,
          until: lic.until, active: lic.active, trial: lic.trial, daysLeft: lic.daysLeft, minutesLeft: lic.minutesLeft,
          trialStartedAt: u.liveTrialStartedAt ? new Date(u.liveTrialStartedAt).toISOString() : null,
          deviceBoundAt: u.liveDeviceHash && u.liveDeviceBoundAt ? new Date(u.liveDeviceBoundAt).toISOString() : null,
        };
      });
      const since = (days: number) => accounts.filter(a => a.trialStartedAt && now - new Date(a.trialStartedAt).getTime() < days * 86_400_000).length;
      const live = [...sessions.values()].map(s => ({
        id: s.id, ownerId: s.ownerId, ownerName: s.ownerName, startedAt: new Date(s.startedAt).toISOString(),
        online: !!s.publisher, listeners: [...s.listeners.values()].map(l => l.username), allowed: s.allowed.size,
        note: s.note, muted: s.muted, url: publicUrl(s.id),
      }));
      res.json({
        config,
        stats: {
          licences: accounts.filter(a => a.active && !a.trial).length,
          trials: accounts.filter(a => a.active && a.trial).length,
          expiringSoon: accounts.filter(a => a.active && !a.trial && a.daysLeft <= 7).length,
          trials7: since(7), trials30: since(30),
          live: live.filter(s => s.online).length,
          listeners: live.reduce((n, s) => n + s.listeners.length, 0),
        },
        sessions: live,
        accounts,
        refusals,
      });
    } catch (err) {
      console.error("[LiveStream] admin overview failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  app.patch("/api/admin/flowline/config", guards.requireAdmin, async (req, res) => {
    try {
      const next = sanitizeConfig(req.body, config);
      await storage.setSetting("flowline_config", JSON.stringify(next));
      const stopping = config.streaming && !next.streaming;
      config = next;
      if (stopping) {
        for (const s of [...sessions.values()]) stopSession(s, "paused", "Flowline je trenutno pauziran. Pokušajte malo kasnije.");
      }
      res.json({ config });
    } catch (err) {
      console.error("[LiveStream] config save failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  app.post("/api/admin/flowline/sessions/:id/stop", guards.requireAdmin, (req, res) => {
    const s = sessions.get(String(req.params.id));
    if (!s) return res.status(404).json({ error: "Prenos više ne postoji." });
    stopSession(s, "stopped", "Prenos je zaustavio studio.");
    res.json({ ok: true });
  });

  // let this account start the free trial again (forgets its trial marks too)
  app.post("/api/admin/users/:id/live-trial-reset", guards.requireAdmin, async (req, res) => {
    try {
      const userId = Number.parseInt(req.params.id ?? "", 10);
      if (!Number.isInteger(userId)) return res.status(400).json({ error: "Nevažeći korisnik." });
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "Korisnik nije pronađen." });
      const lic = liveLicense(user);
      await storage.resetLiveTrial(userId, lic.trial);
      res.json({ ok: true });
    } catch (err) {
      console.error("[LiveStream] trial reset failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // Super Admin: unlock the licence from its computer (the next one to stream claims it)
  app.delete("/api/admin/users/:id/live-device", guards.requireAdmin, async (req, res) => {
    try {
      const userId = Number.parseInt(req.params.id ?? "", 10);
      if (!Number.isInteger(userId)) return res.status(400).json({ error: "Nevažeći korisnik." });
      const u = await storage.setLiveDevice(userId, null);
      if (!u) return res.status(404).json({ error: "Korisnik nije pronađen." });
      res.json({ ok: true });
    } catch (err) {
      console.error("[LiveStream] device reset failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // body: { until: "YYYY-MM-DD" } (licence valid through the end of that day) or { until: null }
  app.patch("/api/admin/users/:id/live-license", guards.requireAdmin, async (req, res) => {
    try {
      const userId = Number.parseInt(req.params.id ?? "", 10);
      if (!Number.isInteger(userId)) return res.status(400).json({ error: "Nevažeći korisnik." });
      const raw = req.body?.until;
      let until: Date | null = null;
      if (raw !== null && raw !== undefined && raw !== "") {
        if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return res.status(400).json({ error: "Nevažeći datum." });
        until = new Date(`${raw}T23:59:59`);
        if (Number.isNaN(until.getTime())) return res.status(400).json({ error: "Nevažeći datum." });
      }
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "Korisnik nije pronađen." });
      await storage.setLiveLicense(userId, until);
      res.json({ liveLicenseUntil: until ? until.toISOString() : null, license: liveLicense({ liveLicenseUntil: until }) });
    } catch (err) {
      console.error("[LiveStream] set licence failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });
}
