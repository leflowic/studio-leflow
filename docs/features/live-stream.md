# Flowline (master-bus streaming plugin)

Named "LeFlow Live" until 0.3.0 (2026-12-07, owner renamed it). Internal names kept on purpose: the CMake target `LeFlowLive`, the plugin codes `Lflw`/`LfLv` and the settings file `%APPDATA%\Studio LeFlow\LeFlowLive.settings` (so the saved login survives). The 0.3.0 installer deletes the old `LeFlow Live.vst3`.

Prototype, 2026-12-07. The plugin's source, build script and installer live in their own folder, `Documents\Flowline\` (see its README); `plugin/` in this repo is a synced copy for history. The studio puts the **Flowline** VST3 plugin last on the DAW's master bus (Cubase, FL Studio), signs in with their **site account**, picks which site users may listen, and clicks "Pokreni prenos". Invited users get a site notification + push with the link; they open `studioleflow.com/flowline/<id>` **signed in**, tap "Slušaj" and hears the mix live. Every fader or pan move in the studio reaches the client in well under a second.

## Pieces

| Part | Where | What it does |
|---|---|---|
| Plugin | `plugin/` (C++20, JUCE 8.0.15, libdatachannel 0.24.6, Opus 1.6) | Audio passes through untouched. A copy is resampled to 48 kHz, encoded as 10 ms stereo Opus at 256 kb/s and sent over WebRTC, one peer connection per listener. |
| Signaling | `server/live-stream.ts`, WS `/api/live` | Sessions in memory. It relays SDP offers and answers between the plugin and listeners. **Audio never passes through the server** (peer-to-peer). |
| Player | `client/src/pages/live-listen.tsx`, route `/flowline/:id` | Standalone layout, placed **before** the maintenance check in `App.tsx`, so it works during maintenance. "Slušaj" unlocks audio within the tap, forces stereo in the answer SDP and asks the browser for minimum buffering (`jitterBufferTarget = 0`). It shows latency, bitrate and channel count. |

## Access control (2026-12-07)

- **Producer = site account + licence.** The plugin calls `POST /api/login` (same login as the site), then `GET /api/live/me` (`registerLiveRoutes` in `server/live-stream.ts`, `requireVerifiedEmail`) for the licence: `users.live_license_until` (timestamp, null = none). `liveLicense()` turns it into `{ active, until, daysLeft }`; the plugin shows "Licenca važi do ... - još N dana" and only enables "Pokreni prenos" while active. The WS `publish` message carries the JWT; the server re-checks login + licence there (`code: "login"` / `"license"` errors).
- **Licence admin:** Korisnici tab → user → "Flowline licenca" (`LiveLicenseControl` in `admin.tsx`), `PATCH /api/admin/users/:id/live-license { until: "YYYY-MM-DD" | null }`, **Super Admin only** (`requireAdmin`). The date is valid through the end of that day.
- **Listeners = invited site users, signed in.** The plugin searches `GET /api/users/search` and sends the full list as `{type:"allow", users:[ids]}` (max 20), on every change and after every (re)connect. Each newly allowed user gets one notification per session (`type: "live"`, `link: "/flowline/<id>"`, real-time via `feed_notification` + push category `live`). `listen` carries the listener's JWT: no token -> `login-required` (page shows "Prijavite se", `/prijava?next=...` brings them back), not the owner and not on the list -> `not_allowed`. Removing someone from the list closes their connection right away.
- `notifications.link` (new column) is where a notification click goes; null keeps the old `/zajednica`. `NotificationBell` uses it.
- The plugin keeps the login token encrypted with Windows DPAPI in `%APPDATA%\Studio LeFlow\LeFlowLive.settings` (plus username / userId). The listener list is **not** saved anywhere, so a reopened project never invites last week's client.
- `LIVE_STREAM_KEY` (the old shared key) is gone.
- **Maintenance mode:** `/api/live/` and `/api/users/search` are in `checkMaintenanceMode`'s allowlist (the plugin needs them), and `App.tsx` lets `/prijava?next=/flowline/...` through the maintenance gate so invited listeners can sign in.

## Studio tools (0.4.0, 2026-12-07)

- **Plugin UI** in the site's look: `FlowlineLookAndFeel` (anthracite/oak, 8 px radii, no shadows) with the site's own fonts embedded as static TTF instances (`fonts/`, made from `client/public/fonts/*.woff2` with fontTools; Clash Display 600, Satoshi 400/500/700, Geist Mono 400 latin) plus the white FJ logo, via `juce_add_binary_data(FlowlineAssets)`. Geist Mono's subset has no č ć š ž đ: use it for numbers only, section labels are Satoshi Bold uppercase.
- **Output meter** (L/D, -60..0 dB, oak/amber/red, peak hold): block peaks from `processBlock` into atomics, read at 30 Hz. A real live value, so allowed motion.
- **Kvalitet** 128/192/256/320 kb/s, saved globally, applied by the encoder within a frame even mid-stream (SDP allows up to 320k).
- **Utišaj za slušaoce**: the encoder sends silence, listeners see "Studio je privremeno utišao prenos" (`mute` message); the studio hears everything as before.
- **Poruka slušaocima** (`note`, max 200 chars, "" clears) shown on the listener page; re-sent after a reconnect, sent on join.
- **Komentari**: listeners send `comment` (max 300 chars, one per 3 s per connection); the plugin lists the newest with name and time and counts unread ones.
- **Nedavno**: the last 6 invited users (settings `recent`) for one-click re-invite. Never invited automatically; cleared on logout.
- Timer from the session's first `published` (a resume keeps it); the listener page uses the server's `startedAt`.
- **Listener page**: volume slider + mute (remembered in `localStorage flowline_volume`; iOS ignores `audio.volume`, so there it says to use the phone's buttons), L/D meter from an `AnalyserNode` on the received track (not connected to the output, so no added latency), timer, studio note, comment box with the last 5 sent.

## Screenshots on /flowline and the homepage (retaken 2026-12-07, higher resolution)

`client/src/assets/flowline/{plugin,phone}-{en,sr}.webp` are real captures, not mock-ups (retaken for 0.8.0; the listener runs against the harness through a Vite proxy config). Plugin: the standalone app started with **`FLOWLINE_UI_SCALE=1.6`** (env var read in the editor constructor, 1-3, ignored when unset; hosts set their own scale) so the 900x760 UI renders at 1440x1216, scaled to 1248x1054, captured with PrintWindow (window only) and cropped to the editor, against a local harness with a test account; input stays muted (no microphone). `FLOWLINE_SCREENSHOT_PICK="2:marko,3:ana"` (also ignored when unset) puts those people on the list at start, and the start button is pressed through UI Automation - posted mouse clicks don't reach JUCE and posted typing was unreliable. Phone: listener page in Playwright at 390 px wide, deviceScaleFactor 3, scrollbar hidden, cropped to 1170x2070 (top of the page down to the talk button). The test keeps the browser silent: the audio element is really muted while the page still sees its own volume, and nothing connects to the audio output. Retake them when either UI changes.

## Plugin and installer metadata + look (0.7.0, 2026-12-07)

Owner wanted it "regular and professional", matching the site.
- **One version number**: `project(LeFlowLive VERSION x.y.z)` in `Flowline/CMakeLists.txt`. It feeds the exe/VST3 file info, the VST3 `moduleinfo.json`, `FLOWLINE_VERSION` (compile definition; the `SiteApi.h` fallback is "0.0.0") and the installer (`build.ps1` passes `/DAppVersion`). Before this, Windows showed the files as "LeFlow Live 0.1.0".
- `juce_add_plugin`: `COMPANY_EMAIL podrska@studioleflow.com`, `COMPANY_COPYRIGHT`, `DESCRIPTION`, `ICON_BIG installer/icon-1024.png` (exe icon). Plugin/manufacturer codes and the bundle id are unchanged (changing them would break saved DAW sessions).
- **Installer** (Inno Setup 6.6+): `WizardStyle=modern dark hidebevels includetitlebar`, `WizardBackColor=#161718` (site anthracite), welcome page on with our own Serbian/English text, finished page with the DAW steps, optional "Pokreni Flowline" / "Otvori studioleflow.com/flowline". Full Programs-and-Features info (publisher, copyright, contact, support/updates URLs, icon). `Flowline.vst3` gets a folder icon (`Plugin.ico` + `desktop.ini`, Steinberg's convention). `/DPrivileges=lowest` builds a screenshot-only preview.
- **Art** from `Flowline/installer/art/make-art.py` (owner: minimal and glassy, only the logo with an oak dash under it - no waveform, no text): left image = FJ + oak dash on a frosted glass tile over anthracite, 6 DPI sizes; top-right = FJ + oak dash, transparent; `flowline.ico` 16-256 px (the site's icon: anthracite disc, oak ring, white FJ, bolder at 16-24 px).
- **Not done: code signing.** The installer is unsigned, so Windows SmartScreen shows "Unknown publisher" on the first download. That needs a code-signing certificate in the studio's name (owner's decision and cost); `SignTool=` in the .iss is where it would plug in.

## Dashboard panel (2026-12-07)

`GET /api/me/flowline` (`requireVerifiedEmail`, in `registerLiveRoutes`) -> `{ license: liveLicense(user) | null (null if the account never had a licence or trial), live: { path, listeners } | null (own stream online), invites: [{ id, host, startedAt, path }] (online sessions whose `allowed` has this user) }`. Rendered by `components/dashboard/FlowlinePanel.tsx`; demo fixture in `lib/demo/data.ts`.

## Listen as: Stereo / Mono / Mid / Side (listener page, 2026-12-07)

Owner asked for it. Pure page-side, no plugin or server change. `createMonitor()` in `live-listen.tsx` is a 2x2 matrix (ChannelSplitter -> 4 GainNodes -> ChannelMerger): Stereo identity, Mono and Mid both (L+R)/2 on both ears (a -3 dB pan law would push a mastered mix over 0 dBFS), Side (L-R)/2 on both ears. Choice remembered in localStorage `flowline_monitor`, switched with a 10 ms ramp.
- **Lossless**: the matrix always sits between the PCM worklet and its gain (identity in Stereo).
- **Opus**: in Stereo it still plays straight from the `<audio>` element (unchanged, lowest latency). On each `ontrack` a Web Audio path (MediaStreamSource -> matrix -> gain) is built with gain 0; picking Mono/Mid/Side mutes the element (it stays attached - Chrome only feeds a remote WebRTC track to Web Audio while it is on a media element) and opens that gain. On iOS this path also makes the volume slider's value apply.
- The L/R meter still shows what arrives, not the monitored signal.

## Premium pass (0.7.3, 2026-12-09)

Owner asked for an "AAA" look for Flowline only (plugin, /flowline, listener page), after a look at what FabFilter / Arturia shipped in 2026 (precise live measurement, resizable windows, simpler surfaces). What changed:
- **Resizable window**: `LeFlowLiveEditor` is now a thin `AudioProcessorEditor` that holds `FlowlineView` (the whole UI, laid out at 780x640) and scales it with a transform, 80-200 %, aspect locked, width remembered (`uiWidth` in the settings file). `FLOWLINE_UI_SCALE` still works for screenshots.
- **Meter**: one segment per dB (oak, amber from -6, red from -1), unlit = the dark track only, a dB scale, and two readouts in Geist Mono: PEAK (held) and **LUFS M** (momentary, 400 ms). Loudness is computed in `processBlock` with the BS.1770 K-weighting (two biquads per channel, coefficients for any sample rate, mono counts once); the editor sums the last 12 ticks of energy.
- **Site signatures in the plugin**: sections numbered like the site's `SectionIndex` ("01 PRENOS" ... "06 KOMENTARI", mono oak index + Satoshi label), the primary button has the site's angular CTA shape (`FlowlineLookAndFeel::angular`), status headline in Clash ("Uživo"), timer bigger in mono.
- **Surfaces**: right column a step lighter (a rack beside the main surface), fields and the link box a step darker (wells), buttons and lists get a 1 px light top edge (`sheen`) instead of any shadow. Footer strip with the technical facts in mono ("48 kHz · Opus 320 kb/s · 2 sluša") and the version.
- **Tooltips actually show now** (there was no `TooltipWindow`), styled like the panels.
- **Listener page**: the same segmented meter with a dB scale (`.flowline-meter` in `index.css`, revealed with clip-path so zones stay put), uppercase section labels (`.flowline-label`) over the stats and comments, and the angular CTA on "Slušaj" / sign-in (`btn-fill`).
- New screenshots on /flowline (plugin 780x640 now).

## Who opened the link + link preview (0.7.2, 2026-12-09)

- **Presence.** `Session.presence` (allowed users only: `opened` / `listening` / `left`, with time) and `Session.knocks` (signed-in people NOT on the list who opened the link, kept 15 min, newest 5) are in memory, never stored. The listener page calls `POST /api/live/:id/seen` on load (signed in only; always 204 so it says nothing about the session) -> `opened`, or a knock; a successful `listen` -> `listening`; the listener socket closing (and no other device of theirs listening) -> `left`; a refused `listen` (`not_allowed`) is a knock too. The server pushes `{type:"presence", now, users, knocks}` to the plugin on every change, after `allowed`, and on (re)publish; the plugin converts `at` to its own clock with `now`.
- **Plugin.** Each row on the list shows "sluša · 4 min" (oak) / "link otvoren · sad" / "više ne sluša · 2 min" / "pozvan" while live (gender-neutral wording on purpose). Knocks take the place of the "Nedavno" row as "Želi da sluša: jovan ana" (oak lead); one click adds them, which sends the usual invite. The `not_allowed` text now says the studio can see they'd like to listen. Older plugins ignore the `presence` message.
- **Link preview.** `/flowline/:id` gets its own meta in `seo-meta.ts` (production only, like the other meta routes): "<host> - miks uživo | Flowline" when the session exists, a generic title otherwise, and `client/public/flowline-share.png` (1200x630, made from the plugin's TTF fonts, centred so a square crop still works). No "live now" in the card: WhatsApp caches it.
- Tested with a local harness (real `live-stream.ts` routes and WS, storage mocked in memory) + the smoke test (now prints `presence=` / `knocks=`): opened -> listening -> left, knocks newest first. Plugin UI checked in the standalone against the same harness (driven through UI Automation + posted keys; posted mouse clicks don't reach JUCE). The card itself was not checked in WhatsApp (needs production).

## Polish (0.7.1, 2026-12-09)

- Section labels in capitals with č ć š ž đ: `upper()` in `PluginEditor.cpp` (`String::toUpperCase` left them small on Windows: "SLUšAOCIMA"); avatar initials use it too.
- One stream button: "Pokreni prenos" while off, "Zaustavi prenos" in the same place while on (no dead Start beside Stop).
- Quality: the kb/s hint sits under the four buttons; lossless shows its own numbers on its row (`losslessHint`: Mb/s per listener, and "on lossless / listening" while live).
- Comments wrap to up to three lines, divided by hairlines, instead of being cut at one.
- The meter scale's "0" label ends at the right edge instead of being cut in half.

## Talkback (0.7.0, 2026-12-07)

**Phone as studio talkback (owner idea, on /flowline since 2026-12-07):** the stream owner may always open their own stream (`user.id === s.ownerId` passes the access check), so a producer without a talkback button (e.g. Apollo Twin style) opens their own link on the phone and holds talk; the voice is mixed into the master output, so the artist hears it in the booth. Caveats stated in the FAQ: monitors in the control room echo it back into the phone mic (no auto-dim like hardware talkback). Not yet tried in a real DAW with a real phone.

Owner's idea: a client holds a button on the listener page and the producer hears them in the plugin.
- **Transport**: the plugin creates a third data channel per peer, `"talk"` (unordered, `maxRetransmits = 0` - late voice is useless), before the offer, so no server change. Page -> plugin binary packets: `'F','T', 1, flags, u32 seq LE`, then Int16 LE mono 16 kHz, 20 ms (320 samples). Text `{"talk":false}` on release. Plugin -> page `{"type":"talkback","on","talker"}` on open and whenever it changes.
- **Floor**: one talker at a time (`Net::talkerId`, first packet wins; released by `{"talk":false}`, by 400 ms without packets via `talkTick()` on the encoder thread, by leaving, or by turning talkback off). The plugin shows "<name> govori" (`Peer.name` from `listener-join`'s `name`); other listeners see it and their button is disabled.
- **Playback**: lock-free ring (`talkRing`, 2^15 floats) written under Net's mutex, read by `mixTalkback()` on the audio thread **after** `pushAudio()` in `processBlock`, so listeners never get the voice back. 60 ms prebuffer, catch-up past 250 ms, linear 16k -> host rate, ~8 ms fade, gain from the plugin slider (0-1.5, default 0.8, settings `talkback` / `talkVolume`). Skipped when `isNonRealtime()` (offline export). A realtime bounce while someone talks would include them - the toggle is there for that.
- **Page**: `ensureMic()` on the first press (permission prompt; on iOS sets `navigator.audioSession.type = "play-and-record"`), echo cancellation / noise suppression / AGC on, worklet runs only while held. The mix is muted while talking. Mic tracks stop on Stop. Pointer capture + Space/Enter for keyboard; long-press menu suppressed on phones.
- **Permissions-Policy** in `server/index.ts` was `microphone=()` (would have blocked it); now `microphone=(self)` site-wide, because the policy is per document and listeners often arrive by in-app navigation.
- Privacy section in `/pravila#privatnost` says the voice goes live to the producer only while the button is held and is never recorded or stored.
- Plugin UI: "Talkback" toggle + volume slider next to "Utišaj za slušaoce", talker line under them. /flowline lists Talkback in tools and in the client's side.
- Tested: smoke test as the studio + Playwright listener with a generated 300 Hz tone as the "mic" (no real microphone): 50 packets/s arrived, mixed at 0.4 (0.5 x 0.8), "klijent govori" while held, floor released and faded out after letting go, the page's mix muted only while talking. Not yet tested on a real phone/DAW.

## /flowline motion (2026-12-07)

Owner asked for professional, "commercial" animation on /flowline (no GIFs). Page-only exception to the useful-motion rule (see CLAUDE.md). `components/flowline/motion.tsx`: `useFlowlineMotion(root)` adds `.fl-motion` in a layout effect (nothing is hidden if JS or IntersectionObserver is missing, or with prefers-reduced-motion) and sets `data-in` on each `[data-reveal]` once in view; `useParallax` for the hero phone; `<Words>` (masked word rise) and `<Up>` (fade-up with `delay`). CSS classes in index.css: `.fl-w`, `.fl-up`, `.fl-draw` (top hairline draws), `.fl-clip` (image wipe + settle), `.fl-seq`/`.fl-num` (steps line + numbers lighting in order), `.fl-print` (receipt). An element stays hidden while any `[data-reveal]` around it is not in yet. **Put `data-reveal` on a wrapper of a clip-path element** - a fully clipped element never intersects, so it would stay hidden forever. Stagger via `--d` on the element.

**Homepage Flowline section** (`components/home/FlowlineSection.tsx`, owner asked same day) uses the same layer: heading words rise, intro and footnote fade up, the three-point list draws its hairline and the rows follow, the phone screenshot wipes in (`.fl-clip` inside a `data-reveal` grid) and drifts up to 32 px with the scroll via `useRelativeParallax` (offset from the section's own position, since the section sits far down the page).

## /flowline "Koje probleme rešava Flowline?" (2026-12-07)

Section 01 on `/flowline` (owner's copy, adapted to "vi"; EN translation alongside). The first two problems (no sound at all through screen sharing / sound ruined by call compression) are the big two-column row with a small tag ("Zvuk ne stiže" / "Zvuk stiže loš"), the other three sit in a 3-column row under it; stacks on phones. All later sections moved one number up (02 Kako radi ... 08 FAQ). Third-party names (Discord, ASIO) are fine here - the discretion rule is about our own vendors and mechanics.

## Admin "Flowline" tab (0.6.3, 2026-12-07)

Owner asked for one place to control Flowline. `client/src/components/admin/FlowlineTab.tsx`, ADMIN_NAV group Posao, **Super Admin only** (no `roles`; every route is `requireAdmin`), `forceMount` (settings form + date inputs). Polls every 10 s.
- `GET /api/admin/flowline` -> `{ config, stats, sessions, accounts, refusals }`. Stats: active licences / trials, licences expiring in 7 days, trials started in 7 / 30 days, live streams, listeners. Sessions come from the in-memory `sessions` map (owner, started, online or reconnecting, listener names, invited count, note). Accounts = `storage.getFlowlineAccounts()` (anyone with `live_license_until` or `live_trial_started_at`).
- `POST /api/admin/flowline/sessions/:id/stop` -> `stopSession(s, "stopped", ...)`: plugin gets error `stopped` ("The studio stopped this stream." / server text), listeners see it ended. `stopSession()` nulls `s.publisher` first so the close handler doesn't start the 5-minute resume grace; the licence-expiry timer uses it too.
- `POST /api/admin/users/:id/live-trial-reset` -> `storage.resetLiveTrial()`: deletes that user's `live_trial_devices` marks and clears `live_trial_started_at`; if the current licence *is* the trial it also drops the licence and the computer binding. Network counts drop with the marks.
- Licence actions reuse `PATCH /api/admin/users/:id/live-license` (+1/+6/+12 months extend from the current paid end, or from today for a trial/expired; set date; remove) and `DELETE /api/admin/users/:id/live-device`. "Dodaj licencu" searches the already-fetched `/api/admin/users`.
- **Runtime settings** (`settings` row `flowline_config`, JSON, cached in `config` in `live-stream.ts`, loaded by `loadFlowlineConfig()` in `registerLiveRoutes`, sanitised/clamped by `sanitizeConfig`): `streaming` (off = publish refused with code `paused`, and saving it off stops every running stream), `trialEnabled` (off = `trialAvailable` false, `/api/live/trial` refuses with `unavailable`), `trialMinutes` 5-10080 (new trials only), `trialsPerNetwork` 1-50, `maxListeners` 1-20 (capped by `MAX_ALLOWED`), `deviceMoveDays` 0-365. Replaced the old constants `LIVE_TRIAL_MINUTES`, `TRIALS_PER_NETWORK` (still exported from live-trial.ts as the default doc value), `MAX_LISTENERS`, `LIVE_DEVICE_MOVE_DAYS`.
- **Odbijene probe**: `refuse(user, reason)` logs and keeps the last 50 refusals in memory (lost on restart, labelled "Od poslednjeg pokretanja servera"). Reasons: device, taken, network, email, account, update, off. Admin-only, so it may name the mechanics.
- Plugin 0.6.3 only adds English texts for the new codes `paused` and `stopped` (older plugins show the server's Serbian text).
- Demo fixture `FLOWLINE` in `lib/demo/data.ts`.
- Tested on the real routes with the trial harness + smoke test: overview, config clamping (maxListeners 99 -> 20, "3" -> 3), stop a live stream (plugin got `stopped`, session gone), streaming off (publish refused `paused`), trials off (`trialAvailable` false). Visual check in `/demo`.

## One-hour trial (0.6.2, 2026-12-07)

Owner: the trial lasts **1 hour** (`LIVE_TRIAL_MINUTES = 60`), was 7 days.
- `storage.startLiveTrial(userId, durationMs, ...)`. `liveLicense()` now also returns `minutesLeft` and `trialMinutes` (dropped `trialDays`). `trial` still recognises old 7-day trials.
- **The stream is cut when the licence runs out**: on publish the server arms a timer to `live_license_until` (only if it's under 24 h away, so `setTimeout` can't overflow; longer licences are re-checked on every publish/resume). It sends error `license` ("Probni period je istekao." / "Licenca za Flowline je istekla."), ends the session (listeners get "ended") and closes the socket. Cleared on close.
- Trial needs plugin >= 0.6.2: every REST call sends `X-Flowline-Version` (`FLOWLINE_VERSION` in `SiteApi.h`); older plugins get 400 `update` (0.6.1 would have shown "7 days").
- Plugin: "Nemate licencu. Probajte besplatno sat vremena."; button hint "Sat vremena besplatno, jednom. Vreme počinje kad pritisnete dugme."; running "Probni period do 15:50 - još 60 min", counted locally at 10 Hz, and Start disables itself at 0.
- /flowline: "Probajte sat vremena besplatno", "Prvi sat je besplatan", FAQ "Dobijate sat vremena, jednom - dovoljno za pravu sesiju sa klijentom".
- Tested: version gate (0.6.1 -> update, 0.6.2 -> 60 min trial) on the real routes; smoke test streaming to a listener with 15 s of licence left -> plugin got `license`, listener page "Prenos je završen"; plugin header before / after starting the trial.

## Free trial security (0.6.1, 2026-12-07)

Owner asked to harden the trial. Rules live in `server/live-trial.ts` (pure, tested in `server/__tests__/live-trial.test.ts`) + `storage.startLiveTrial()`. A trial is refused when any of these already had one:
- **computer** (`X-Flowline-Device`, Windows install id) -> 409 `device` "na ovom računaru već iskorišćen";
- **hardware** (`X-Flowline-Hw`: plugin `device::hardware()` = hashed `getUniqueDeviceID()` (SMBIOS / motherboard) + system disk id). A registry edit changes the install id, not these;
- **mailbox**, normalised (lowercase, `+tag` dropped, gmail dots dropped, googlemail = gmail);
- **network**: `TRIALS_PER_NETWORK` (2) distinct accounts per trusted client IP in `TRIAL_NETWORK_DAYS` (30). IP is stored on the computer row only and nulled after 90 days by `purgeOldIps`;
- **disposable email domains** (list in `live-trial.ts`) -> 409 `email` "Za probni period koristite stalnu email adresu.".
Hardware / mailbox / network refusals all answer the same neutral 409 `unavailable` ("Probni period ovde nije dostupan. Ako mislite da je greška, javite se studiju.") - discretion rule. Every refusal is logged `[Flowline trial] refused user=.. reason=..`.
All marks go into `live_trial_devices.device_hash` (computer id unprefixed so 0.6.0 rows still match, `hw:`/`em:` prefixes). Inserted in one transaction with the licence; rolled back if the account itself isn't eligible.
**A running trial can't be moved to another computer** (`liveDevice().trialLocked`, `POST /api/live/device` -> 409 `trial`; plugin shows "Probni period radi samo na računaru na kom je pokrenut."). Otherwise trials farmed on throwaway virtual machines could be carried to the real PC. Paid licences move as before.
Plugins before 0.6.1 send no hardware marks -> trial 400 `update`.
Tested: route-level harness with the real `registerLiveRoutes()` (storage mocked in memory): new PC ok, same PC -> device, same board new install id -> unavailable, gmail alias -> unavailable, mailinator -> email, no hw -> update, 3rd account on one public IP -> unavailable (other IP ok), moving a running trial -> trial. Real plugin sends 2 hardware marks and starts a trial. SQL not run against a real DB.
Ideas not done (owner's call): trial with fewer listeners / no lossless to make farming less worth it.

## One computer per licence (0.6.0, 2026-12-07)

Owner asked for an HWID lock.
- Plugin `src/Device.h`: `device::id()` = SHA-256 hex of `"flowline-device-v1:" + MachineGuid` (`HKLM\SOFTWARE\Microsoft\Cryptography`, 64-bit view; fallback computer+logon name). Sent as `X-Flowline-Device` on every REST call and as `device` in the WS `publish`. A Windows reinstall changes it - the user just moves the licence.
- `users.live_device_hash` + `live_device_bound_at`. WS publish: no/invalid device -> error `update` (blocks pre-0.6 plugins); unbound -> binds to this one; different -> error `device`. `/api/live/me` adds `device: { state: none|this|other, canMove, moveAvailableAt }`.
- `POST /api/live/device`: move the licence to this computer, allowed when unbound or the last bind/move is 30+ days old (`LIVE_DEVICE_MOVE_DAYS`); 409 `wait` otherwise. Super Admin: `DELETE /api/admin/users/:id/live-device` ("Odveži računar" in Korisnici; the next computer to stream claims it).
- Trial is now also once **per computer**: `live_trial_devices` (device_hash PK) is inserted in the same transaction as the trial; if the account isn't eligible it rolls back so the computer's trial isn't burned. 409 `code: device|account`.
- Plugin UI: licence elsewhere + can move -> "Prebaci licencu na ovaj računar" replaces Start/Stop; can't move yet -> message with the date, Start disabled.
- Privacy (`terms.tsx` #privatnost) mentions the hashed computer marker. A client-side id is spoofable by design (any HWID is); the point is stopping casual account sharing.
- Tested with the harness + smoke test: first computer binds, same computer passes, other computer -> `device`, publish without device -> `update`; plugin UI for wait / move / moved. The real-DB SQL was not run.

## Free trial (0.5.1, 2026-12-07)

Owner picked it from the idea list. 7 days (`LIVE_TRIAL_DAYS`), once per account, started **from the plugin** after sign-in so the clock starts when it's actually installed.
- `users.live_trial_started_at` (schema + `runMigrations()`). `POST /api/live/trial` (`requireVerifiedEmail`, 10/h limiter) -> `storage.startLiveTrial()`: one `UPDATE ... WHERE live_trial_started_at IS NULL AND live_license_until IS NULL RETURNING`, so only accounts that never had any licence qualify and a double click can't start it twice. 409 + Serbian message otherwise.
- `liveLicense()` now also returns `trial` (current or expired licence is the trial), `trialAvailable`, `trialDays`. The WS publish check is unchanged - the trial is just a `live_license_until`.
- Plugin: when `trialAvailable`, "Pokreni besplatnu probu" replaces Start/Stop and the header text is oak ("Još nemate licencu. Flowline možete da probate besplatno 7 dana."). Running: "Probni period do ... - još N dana"; expired: "Probni period je istekao ... Licenca: studioleflow.com/flowline".
- Admin Korisnici shows "Probni period pokrenut <datum>". Removing a licence does not give the trial back.
- /flowline: hero link "Probajte 7 dana besplatno" (downloads the installer), a line under the price, FAQ "Mogu li prvo da probam?".
- Since 0.6.0 also once per computer, since 0.6.1 per hardware / mailbox / network too (see above).
- Tested with the local harness (mock endpoint mirroring the SQL condition): new account -> button -> trial running, EN + SR; an expired account gets 409. The SQL itself was not run against a real DB.

## Lossless (0.5.0, 2026-12-07)

Optional uncompressed mode next to Opus (owner asked; included in the existing plans for now, could become a higher tier later).
- **Plugin:** every peer connection also opens a reliable, ordered data channel `pcm` (created before the offer, so no signaling change). Toggle "Lossless, 24-bit" under Kvalitet, saved in settings (`lossless`). On channel open, and whenever the toggle changes, the plugin sends `{"type":"lossless","on","rate","bits":24}`. The page answers `{"pcm":true|false}`. Only peers that asked get PCM; Opus keeps flowing to everyone (fallback, and the page meters).
- **Packet:** 10 ms at the host rate, no resampling. 16-byte header: `'F' 'L'`, version 1, channels 2, u32 LE sample rate, u32 seq, u16 frames, bits 24, flags 0; then interleaved 24-bit LE. Mute for listeners zeroes it too.
- **Backpressure:** if a peer's channel has more than 1.5 MB unsent (`kPcmBacklogLimit`), the plugin stops PCM for that peer and sends the state with `reason:"slow"`; the page switches to Opus and offers "Probaj lossless ponovo". The hint under the toggle shows Mb/s per listener and how many are on lossless.
- **Page (`live-listen.tsx` + `client/public/flowline-pcm-worklet.js`):** AudioWorklet ring buffer (starts at 150 ms, +100 ms after each underrun, max 600 ms; trims back if the studio clock runs fast), Hermite resampling when the studio rate differs from the device. While it plays, the Opus `<audio>` is muted; volume goes through a GainNode. 3 underruns in 10 s = fall back to Opus. Switch shown only when the studio offers lossless, default on, remembered in `flowline_lossless`. Stats show "24-bit / 44.1k" and bitrate includes the PCM. iOS: `navigator.audioSession.type = "playback"` so the ring switch doesn't silence Web Audio.
- **Tested:** smoke test with `FLOWLINE_LOSSLESS=1` at 44.1 kHz; FFT on the worklet output measured 439 Hz left / 661 Hz right, about 2.36 Mb/s, 144 ms latency on localhost, no fallback over 10 s; toggling off/on switches Opus <-> PCM and the plugin count follows (also back to 0 when the listener leaves).

## 0.8.0 "digital luxury" redesign (2026-12-12)

Owner asked for a new look for the plugin and the listener page. First an analog/skeuomorphic pass (brushed metal, VU meters, levers; kept in `Documents\Flowline\backup-analog-0.8\`), then the owner chose **"digital luxury"** from a ChatGPT mock (`Flowline\slike\luxury-chatgpt-nacrt.png`, used for layout only - its light streaks/glass were dropped).
- **Plugin** (`FlowlineLookAndFeel.*`, `PluginEditor.cpp`): matte #0E0E0F base with a faint grain tile, sections split by hairlines (no boxes), header with licence lamp + avatar disc (account menu: language, sign out), status "Uživo" in Clash with 3 bars + a 7 px lamp, satin champagne only on the main action / chosen quality / Send / knob / avatar / switch-on. Switches replace the old toggles; the talkback knob has a tick ring lit up to the value. One meter (segmented + PEAK/LUFS M); the VU meters and their RMS tap in `processBlock` were removed. Assets in `Flowline\assets\lux\` (grain, knob, thumb, avatar from the owner's ChatGPT kit; the satin tile is generated, the kit's looked like wood). Window stays 900x760 (scaled 80-200%).
- **Listener page** (`live-listen.tsx`): same skin through `.fl-lux` (token overrides + forced `dark`) and `.fl-satin` at the end of `index.css`. Sections 01 Prenos / 02 Zvuk / 03 Komentar with mono indexes, big status word with the `LevelMark`, satin on Slušaj / chosen "Slušaj kao" key / Send / held talk button. Logic untouched. The satin gradient and forced dark are Flowline-only exceptions the owner asked for - don't reuse them elsewhere on the site.
- Tested: standalone against the local harness (sr + en, settings restored byte-identical); listener page live against the same harness through a Vite proxy config in scratchpad (status "Uživo", ~45 ms, talk button, comments). Not yet tested in a DAW; released as 0.8.0 the same day (installer on /flowline, screenshots retaken).

## Product page `/flowline` (2026-12-07)

`client/src/pages/flowline.tsx`, in the main layout (header/footer), linked from the "O studiju" menu footer and the site footer; in `seo-meta.ts`, `sitemap.xml` and `PAGES_WITH_OWN_CTA`. Serbian by default with an English switch, sharing `flowline_lang` with the listener page. CTA "Get Flowline" goes to `/kontakt`.
- **Pricing (owner, 2026-12-07)** - the only prices on the site: **$5 / month** (owner's number), **$27 / 6 months** ($4.50, -10%), **$48 / year** ($4, -20%, preselected). Competitors checked that day: a similar listen-along plugin at ~$8-13/month, a broadcast-grade one at ~$45/month + setup - so $5 is deliberately low, and the copy sells it as "what it takes to keep the servers, the site and the plugin running" (receipt card with "Profit ... not the point"). There is no checkout: a request -> payment details within 24h -> the admin sets `live_license_until` in Korisnici. Plans live in `PLANS` in `flowline.tsx`; the hero CTA rolls to "$5 a month". Nothing renews automatically, and the copy says so. Only `/flowline` exactly is this page; `/flowline/<id>` is the listener (standalone branch in `App.tsx`), and `robots.txt` disallows `/flowline/` (with the slash) so sessions aren't indexed while the product page is.
- Screenshots in `client/src/assets/flowline/` (`plugin-en/sr.webp` 1248x1024, `phone-en/sr.webp` 780x1200 @2x) are real captures: the standalone plugin and the listener page against the local test harness run with `APP_URL=https://studioleflow.com` (so the link reads studioleflow.com), the phone shots with the smoke test's tone as the source (so meters and bitrate are real). The plugin's output meter is empty because the standalone mutes its input; retake all four when the UI changes.
- Not in the copy on purpose: protocol/codec names, how access is enforced, prices. "Windows 10/11, VST3" only; there is no macOS build.

**Download (2026-12-07):** the installer is served from `client/public/downloads/Flowline-Setup.exe` (fixed name, so links survive new versions), linked from the hero ("Preuzmi") and under "Šta vam treba" with version and size (`DOWNLOAD_VERSION` / `DOWNLOAD_MB` in `flowline.tsx`). On a new release: rebuild with ISCC (`#define AppVersion` in `installer/flowline.iss`), copy `Flowline\dist\Flowline-Setup-<v>.exe` over that file, bump both constants. Public on purpose - without a licence the plugin only shows the sign-in.

## Language (2026-12-07)

The plugin and the listener page are **English by default, Serbian on request** (owner's call; an exception to the site-wide "Serbian copy" rule, because Flowline clients may be abroad). Both ask on first use: the plugin shows an English / Srpski screen until settings `lang` is set; the page shows a picker until `localStorage flowline_lang` is set. A header button switches later.
- Plugin: `src/I18n.h`, `tr ("English", "Srpski")` everywhere (both halves are UTF-8 literals). Fixed texts are set in `applyLanguage()` so a switch updates them in place.
- The site's own API messages are Serbian, so in English the plugin maps by HTTP status / WS error `code` instead of showing the server's text (`SiteApi::Response::errorText`, `LiveStreamer` `error`).
- **Every WS `error` carries a `code`** (`login`, `license`, `busy`, `not_live`, `not_allowed`, `removed`, `full`); the listener page translates by code and only falls back to the server's Serbian `error` for an unknown code. Add a code (and both translations in `TEXT` in `live-listen.tsx`) for any new error.
- Not translated: the site invite notification and the `/prijava` page a signed-out listener is sent to (the site is Serbian).

## Protocol

The message list is at the top of `server/live-stream.ts`. Offers and answers are **complete SDP** (non-trickle: ICE gathering finishes before the send). This is simpler and costs one round trip at join time, not audio latency.

## Rules and guarantees

- **Studio playback never depends on the network.** `processBlock` does one lock-free copy into a FIFO (`juce::AbstractFifo`, about 1 s) and returns. If the encoder falls behind, samples are dropped from the stream, never from the DAW.
- **Internet drop.** The plugin WebSocket closes and the plugin reconnects every 3 s with the same session id (`publish {id}`). The server keeps the session for 5 minutes (`RESUME_GRACE_MS`), listeners see "Pauzirano" and get a fresh offer when the plugin is back. The link stays the same.
- **Server restart** ends all sessions (they are in-memory). The plugin reconnects and gets a **new** id, so the old link stops working. Fine for a prototype; persist sessions if this matters.
- **Nothing is saved per project.** Reopening a project never starts a stream. The login is global (see above). The server URL is not in the UI; a `server` value in the settings file overrides `https://studioleflow.com` for local testing.
- **UTF-8 text in C++:** JUCE treats a plain `const char*` as Latin-1, so every Serbian literal is `juce::String::fromUTF8 ("...")` and MSVC builds with `/utf-8`. Unwrapped literals show "vaÅ¾i" instead of "važi".
- **TLS on Windows.** OpenSSL has no system CA store, so the plugin exports Windows' ROOT store to `%TEMP%\leflow-live-roots.pem` and passes it as `caCertificatePemFile`. Verification stays on. Never set `disableTlsVerification`, because the stream key travels over that socket.
- **WebSocket routing.** `server/index.ts` has ONE `upgrade` dispatcher (`/api/ws` messaging, `/api/live` streaming). Two `WebSocketServer({ server, path })` instances would each reject the other's path with a 400.

## Config (Railway)

- No stream key: access is the producer's licence (admin) and the invite list.
- **TURN relay (2026-12-18).** Confirmed by the owner: a listener on mobile data hung on "Connecting" while the same link worked in a browser on the studio PC - carriers put phones behind their own NAT, so without a relay there is no path. Preferred: **Cloudflare Realtime TURN** - `LIVE_TURN_KEY_ID` + `LIVE_TURN_KEY_TOKEN` (dashboard: Realtime -> TURN Server -> create key). `refreshCloudflareTurn()` in `live-stream.ts` mints 48 h credentials (`generate-ice-servers`), caches them and renews after 6 h (also once at startup); a failure is logged and falls back to STUN only. Fallback: a fixed relay via `LIVE_TURN_URL` (comma-separated), `LIVE_TURN_USERNAME`, `LIVE_TURN_CREDENTIAL`. `iceServers(true)` for the plugin keeps only UDP relay URLs (libdatachannel/libjuice relays over UDP); listeners get UDP, TCP and TLS 443. STUN: Cloudflare + Google. Cost: first 1,000 GB/month free, then $0.05/GB, only relay->client counts (~0.16 GB/h per listener at 320 kb/s, ~1 GB/h lossless). Live since 2026-12-18: key "flowline" on the owner's Cloudflare account, both vars set on Railway SAJT / sajtstudio14 only; the owner confirmed a phone on mobile data connects. Credentials live 48 h: a stream running longer keeps the plugin's old relay credentials (it gets new ones on the next publish/resume).

## Limits

- 10 simultaneous listeners per session (`MAX_LISTENERS`), 20 invited users (`MAX_ALLOWED`). Each costs the studio about 260 kb/s upload, because the plugin sends one copy per listener and there is no SFU.
- 20 WebSocket connections per IP.

## Building the plugin

See `Documents\Flowline\README.md` (Serbian, for the owner); `build.ps1` there builds deps, plugin and the Inno Setup installer (`dist\LeFlowLive-Setup-<ver>.exe`). In short: build the deps with vcpkg manifest mode into `C:/lfbuild/vcpkg_installed` (outside OneDrive), then CMake + MSVC with `-DVCPKG_TARGET_TRIPLET=x64-windows-static`. The output is `Flowline.vst3` plus a Standalone `.exe` for testing without a DAW.

## Tested (2026-12-07)

- Server and player, end-to-end in Chromium with a browser publisher sending 440 Hz left / 660 Hz right. The listener measured 439 / 662 Hz per channel, so stereo is preserved. About 39 ms latency on localhost. Stop showed "Studio je zaustavio prenos".
- The real plugin code (`plugin/test/SmokeTest.cpp` links the same `LiveStreamer.cpp`, headless, no DAW) fed 440 Hz left / 660 Hz right at **44.1 kHz** (so the resampler was exercised). The browser listener measured 439 / 662 Hz, **256 kb/s**, stereo, about 66 ms latency on localhost. The listener count went 1 -> 0 on leave.
- Killing the signaling server mid-stream: the plugin showed "Veza sa serverom je prekinuta. Reprodukcija u studiju radi normalno." and reconnected on its own once the server was back (new id, as expected after a restart).
- **Not tested yet:** inside Cubase / FL Studio themselves, over the real internet / mobile networks, and a studio-side network drop with the server alive (the same-id resume path is covered by code review only).

- **Access control (2026-12-07)**, real plugin code (`SiteApi` + `LiveStreamer`) against the real `live-stream.ts` with in-memory users: wrong password -> site's message; expired / missing licence -> refused with the right message; producer with licence invites `klijent` (notification row created with the link). In the browser: no login -> "Prijavite se" with `?next=`; a signed-in user not on the list -> "Ovaj prenos je samo za pozvane"; the invited user hears 439/662 Hz stereo, ~27 ms; the plugin shows "Slušaju: klijent"; removing them from the list -> "Studio vam je uklonio pristup ovom prenosu." DPAPI token round trip OK. Plugin window screenshotted (login + main screen).

Run the smoke test (signs in like the plugin): `LeFlowLiveSmokeTest.exe <server> <username> <password> <seconds> [listener] [removeAfterSec]`, then open the printed link.
