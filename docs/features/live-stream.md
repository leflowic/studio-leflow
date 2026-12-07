# LeFlow Live (master-bus streaming plugin)

Prototype, 2026-12-07. The studio puts the **LeFlow Live** VST3 plugin last on the DAW's master bus (Cubase, FL Studio), clicks "Pokreni prenos", copies the link and sends it to a client. The client opens `studioleflow.com/plugin/id/<id>`, taps "Slušaj" and hears the mix live. Every fader or pan move in the studio reaches the client in well under a second.

## Pieces

| Part | Where | What it does |
|---|---|---|
| Plugin | `plugin/` (C++20, JUCE 8.0.15, libdatachannel 0.24.6, Opus 1.6) | Audio passes through untouched. A copy is resampled to 48 kHz, encoded as 10 ms stereo Opus at 256 kb/s and sent over WebRTC, one peer connection per listener. |
| Signaling | `server/live-stream.ts`, WS `/api/live` | Sessions in memory. It relays SDP offers and answers between the plugin and listeners. **Audio never passes through the server** (peer-to-peer). |
| Player | `client/src/pages/live-listen.tsx`, route `/plugin/id/:id` | Standalone layout, placed **before** the maintenance check in `App.tsx`, so it works during maintenance. "Slušaj" unlocks audio within the tap, forces stereo in the answer SDP and asks the browser for minimum buffering (`jitterBufferTarget = 0`). It shows latency, bitrate and channel count. |

## Protocol

The message list is at the top of `server/live-stream.ts`. Offers and answers are **complete SDP** (non-trickle: ICE gathering finishes before the send). This is simpler and costs one round trip at join time, not audio latency.

## Rules and guarantees

- **Studio playback never depends on the network.** `processBlock` does one lock-free copy into a FIFO (`juce::AbstractFifo`, about 1 s) and returns. If the encoder falls behind, samples are dropped from the stream, never from the DAW.
- **Internet drop.** The plugin WebSocket closes and the plugin reconnects every 3 s with the same session id (`publish {id}`). The server keeps the session for 5 minutes (`RESUME_GRACE_MS`), listeners see "Pauzirano" and get a fresh offer when the plugin is back. The link stays the same.
- **Server restart** ends all sessions (they are in-memory). The plugin reconnects and gets a **new** id, so the old link stops working. Fine for a prototype; persist sessions if this matters.
- **Nothing is saved per project.** Reopening a project never starts a stream. The server URL and key are global settings in `%APPDATA%\Studio LeFlow\LeFlowLive.settings`. The key is stored in plain text there.
- **TLS on Windows.** OpenSSL has no system CA store, so the plugin exports Windows' ROOT store to `%TEMP%\leflow-live-roots.pem` and passes it as `caCertificatePemFile`. Verification stays on. Never set `disableTlsVerification`, because the stream key travels over that socket.
- **WebSocket routing.** `server/index.ts` has ONE `upgrade` dispatcher (`/api/ws` messaging, `/api/live` streaming). Two `WebSocketServer({ server, path })` instances would each reject the other's path with a 400.

## Config (Railway)

- `LIVE_STREAM_KEY`: required. The plugin's "Ključ za prenos" must match it. Without it every publish gets "Prenos nije podešen na serveru."
- `LIVE_TURN_URL`, `LIVE_TURN_USERNAME`, `LIVE_TURN_CREDENTIAL`: optional TURN relay. Without TURN, listeners on networks that block direct UDP (some mobile carriers, strict corporate Wi-Fi) can't connect. STUN (`stun.l.google.com`) is always sent.

## Limits

- 10 listeners per session (`MAX_LISTENERS`). Each costs the studio about 260 kb/s upload, because the plugin sends one copy per listener and there is no SFU.
- 20 WebSocket connections per IP.

## Building the plugin

See `plugin/README.md` (Serbian, for the owner). In short: build the deps with vcpkg manifest mode into `C:/lfbuild/vcpkg_installed` (outside OneDrive), then CMake + MSVC with `-DVCPKG_TARGET_TRIPLET=x64-windows-static`. The output is `LeFlow Live.vst3` plus a Standalone `.exe` for testing without a DAW.

## Tested (2026-12-07)

- Server and player, end-to-end in Chromium with a browser publisher sending 440 Hz left / 660 Hz right. The listener measured 439 / 662 Hz per channel, so stereo is preserved. About 39 ms latency on localhost. Stop showed "Studio je zaustavio prenos".
- The real plugin code (`plugin/test/SmokeTest.cpp` links the same `LiveStreamer.cpp`, headless, no DAW) fed 440 Hz left / 660 Hz right at **44.1 kHz** (so the resampler was exercised). The browser listener measured 439 / 662 Hz, **256 kb/s**, stereo, about 66 ms latency on localhost. The listener count went 1 -> 0 on leave.
- Killing the signaling server mid-stream: the plugin showed "Veza sa serverom je prekinuta. Reprodukcija u studiju radi normalno." and reconnected on its own once the server was back (new id, as expected after a restart).
- **Not tested yet:** inside Cubase / FL Studio themselves, over the real internet / mobile networks, and a studio-side network drop with the server alive (the same-id resume path is covered by code review only).

Run the smoke test: `C:/lfbuild/plugin/LeFlowLiveSmokeTest_artefacts/Release/LeFlowLiveSmokeTest.exe <server> <key> <seconds> [rate]`, then open the printed link.
