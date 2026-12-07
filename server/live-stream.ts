import { randomBytes, timingSafeEqual } from "crypto";
import type { IncomingMessage } from "http";
import { WebSocketServer, WebSocket } from "ws";
import { getTrustedClientIp } from "./client-ip";

// LeFlow Live (2026-12-07): the studio's VST3 plugin on the master bus streams
// the mix to a client's phone/browser over WebRTC. This module is only the
// signaling relay - it hands SDP offers/answers between the plugin and the
// listeners. The audio itself goes peer-to-peer (plugin -> listener) and never
// touches this server. Sessions live in memory: a restart ends them, the
// plugin reconnects on its own and keeps the same link (it resends its id).
//
// Protocol (JSON over WS /api/live):
//   plugin   -> {type:"publish", key, id?}            id = resume after a drop
//   server   -> {type:"published", id, url, iceServers}
//   server   -> {type:"listener-join", listener}      plugin then sends an offer
//   plugin   -> {type:"offer", to, sdp}               complete SDP (non-trickle)
//   server   -> {type:"answer", from, sdp}            from the listener
//   server   -> {type:"listener-leave", listener}
//   server   -> {type:"listeners", count}
//   plugin   -> {type:"stop"}
//   listener -> {type:"listen", id}
//   server   -> {type:"joined", iceServers, live}     live=false: plugin away
//   server   -> {type:"offer", sdp}
//   listener -> {type:"answer", sdp}
//   server   -> {type:"paused"} / {type:"ended"} / {type:"error", error}
//
// Docs: docs/features/live-stream.md

const MAX_LISTENERS = 10;
const MAX_CONNECTIONS_PER_IP = 20;
const RESUME_GRACE_MS = 5 * 60_000; // plugin offline this long -> session ends
const ID_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no 0/o, 1/l/i

type Session = {
  id: string;
  publisher: WebSocket | null;
  listeners: Map<string, WebSocket>;
  expireTimer: NodeJS.Timeout | null;
};

const sessions = new Map<string, Session>();
const connectionsPerIp = new Map<string, number>();

function newId(len: number): string {
  const bytes = randomBytes(len);
  let s = "";
  for (let i = 0; i < len; i++) s += ID_ALPHABET[bytes[i]! % ID_ALPHABET.length];
  return s;
}

function iceServers() {
  const servers: Array<{ urls: string; username?: string; credential?: string }> = [
    { urls: "stun:stun.l.google.com:19302" },
  ];
  // Optional relay for networks where a direct connection is impossible
  // (some mobile carriers). Without it those listeners can't connect.
  if (process.env.LIVE_TURN_URL) {
    servers.push({
      urls: process.env.LIVE_TURN_URL,
      username: process.env.LIVE_TURN_USERNAME,
      credential: process.env.LIVE_TURN_CREDENTIAL,
    });
  }
  return servers;
}

function keyMatches(given: unknown): boolean {
  const expected = process.env.LIVE_STREAM_KEY;
  if (!expected || typeof given !== "string") return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function send(ws: WebSocket | null | undefined, msg: object) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function publicUrl(id: string) {
  const base = (process.env.APP_URL || "https://studioleflow.com").replace(/\/$/, "");
  return `${base}/plugin/id/${id}`;
}

function endSession(s: Session) {
  if (s.expireTimer) clearTimeout(s.expireTimer);
  for (const l of s.listeners.values()) {
    send(l, { type: "ended" });
    l.close();
  }
  sessions.delete(s.id);
}

export function createLiveStreamServer(): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const ip = getTrustedClientIp(req) ?? "unknown";
    if ((connectionsPerIp.get(ip) ?? 0) >= MAX_CONNECTIONS_PER_IP) {
      send(ws, { type: "error", error: "Previše otvorenih veza." });
      ws.close();
      return;
    }
    connectionsPerIp.set(ip, (connectionsPerIp.get(ip) ?? 0) + 1);

    let role: "publisher" | "listener" | null = null;
    let session: Session | null = null;
    let listenerId: string | null = null;

    ws.on("message", raw => {
      let msg: any;
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (!msg || typeof msg.type !== "string") return;

      // ---- plugin side ----
      if (msg.type === "publish" && role === null) {
        if (!process.env.LIVE_STREAM_KEY) {
          send(ws, { type: "error", error: "Prenos nije podešen na serveru." });
          return;
        }
        if (!keyMatches(msg.key)) {
          send(ws, { type: "error", error: "Pogrešan ključ za prenos." });
          return;
        }
        role = "publisher";
        const resume = typeof msg.id === "string" ? sessions.get(msg.id) : undefined;
        if (resume) {
          // the plugin came back after a network drop: same link, re-offer everyone
          if (resume.expireTimer) clearTimeout(resume.expireTimer);
          resume.expireTimer = null;
          if (resume.publisher && resume.publisher !== ws) resume.publisher.close();
          resume.publisher = ws;
          session = resume;
        } else {
          let id = newId(8);
          while (sessions.has(id)) id = newId(8);
          session = { id, publisher: ws, listeners: new Map(), expireTimer: null };
          sessions.set(id, session);
        }
        send(ws, { type: "published", id: session.id, url: publicUrl(session.id), iceServers: iceServers() });
        send(ws, { type: "listeners", count: session.listeners.size });
        for (const [lid, l] of session.listeners) {
          send(l, { type: "resumed" });
          send(ws, { type: "listener-join", listener: lid });
        }
        return;
      }

      if (role === "publisher" && session) {
        if (msg.type === "offer" && typeof msg.to === "string" && typeof msg.sdp === "string") {
          send(session.listeners.get(msg.to), { type: "offer", sdp: msg.sdp });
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
          send(ws, { type: "error", error: "Prenos nije aktivan. Proverite link ili sačekajte da studio pokrene prenos." });
          return;
        }
        if (s.listeners.size >= MAX_LISTENERS) {
          send(ws, { type: "error", error: "Prenos trenutno sluša najveći broj ljudi. Pokušajte malo kasnije." });
          return;
        }
        role = "listener";
        session = s;
        listenerId = newId(10);
        s.listeners.set(listenerId, ws);
        send(ws, { type: "joined", iceServers: iceServers(), live: !!s.publisher });
        send(s.publisher, { type: "listener-join", listener: listenerId });
        send(s.publisher, { type: "listeners", count: s.listeners.size });
        return;
      }

      if (role === "listener" && session && listenerId) {
        if (msg.type === "answer" && typeof msg.sdp === "string") {
          send(session.publisher, { type: "answer", from: listenerId, sdp: msg.sdp });
        } else if (msg.type === "retry") {
          // the listener's connection failed - ask the plugin for a fresh offer
          send(session.publisher, { type: "listener-join", listener: listenerId });
        }
      }
    });

    ws.on("close", () => {
      const left = (connectionsPerIp.get(ip) ?? 1) - 1;
      if (left <= 0) connectionsPerIp.delete(ip); else connectionsPerIp.set(ip, left);

      if (role === "listener" && session && listenerId) {
        session.listeners.delete(listenerId);
        send(session.publisher, { type: "listener-leave", listener: listenerId });
        send(session.publisher, { type: "listeners", count: session.listeners.size });
      } else if (role === "publisher" && session && session.publisher === ws) {
        // plugin lost its connection (studio internet dropped, DAW closed...):
        // keep the link alive for a while so it can come back to the same id
        const s = session;
        s.publisher = null;
        for (const l of s.listeners.values()) send(l, { type: "paused" });
        s.expireTimer = setTimeout(() => endSession(s), RESUME_GRACE_MS);
      }
    });

    ws.on("error", err => console.error("[LiveStream] socket error", err));
  });

  return wss;
}
