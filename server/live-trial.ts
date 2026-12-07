// Flowline free trial: who may start one. Pure helpers (tested in
// server/__tests__/live-trial.test.ts); the database side is
// storage.startLiveTrial(). Internal only - public copy just says the trial
// "isn't available here" (discretion rule in CLAUDE.md).
//
// A trial is refused when any of these already had one:
//   - the computer (X-Flowline-Device: Windows install id, hashed by the plugin)
//   - its hardware (X-Flowline-Hw: hashed motherboard / system disk ids) - a
//     registry edit changes the install id, not these
//   - the email, normalised (gmail dots, +tags)
// and when the visitor's network already started TRIALS_PER_NETWORK trials
// in TRIAL_NETWORK_DAYS. Disposable email domains never get a trial.
// A running trial can't be moved to another computer (live-stream.ts), so
// trials farmed on throwaway virtual machines can't be carried over.
import { createHash } from "crypto";

export const TRIALS_PER_NETWORK = 2;
export const TRIAL_NETWORK_DAYS = 30;

const HEX64 = /^[a-f0-9]{64}$/;

/** Hardware marks from the X-Flowline-Hw header: up to 4 comma-separated SHA-256 hex strings. */
export function hardwareFrom(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const out = value.split(",").map(s => s.trim()).filter(s => HEX64.test(s));
  return Array.from(new Set(out)).slice(0, 4);
}

/** One mailbox, however it's spelled: lowercase, no +tag, gmail ignores dots. */
export function normalizeEmail(email: string): string {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0) return e;
  let local = e.slice(0, at);
  let domain = e.slice(at + 1);
  if (domain === "googlemail.com") domain = "gmail.com";
  local = local.split("+")[0]!;
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  return `${local}@${domain}`;
}

// Throwaway inbox services. Not exhaustive; the hardware marks do the heavy lifting.
const DISPOSABLE = new Set([
  "mailinator.com", "guerrillamail.com", "guerrillamail.net", "guerrillamail.org", "sharklasers.com", "grr.la",
  "10minutemail.com", "10minutemail.net", "temp-mail.org", "tempmail.com", "tempmail.net", "tempmailo.com",
  "yopmail.com", "yopmail.net", "trashmail.com", "trashmail.de", "getnada.com", "nada.email", "dispostable.com",
  "maildrop.cc", "emailondeck.com", "throwawaymail.com", "fakeinbox.com", "mohmal.com", "mintemail.com",
  "tmpmail.org", "tmpmail.net", "tmail.ws", "mail.tm", "mail.gw", "spamgourmet.com", "mytemp.email",
  "burnermail.io", "inboxkitten.com", "tempr.email", "discard.email", "mailnesia.com", "moakt.com", "emailfake.com",
  "1secmail.com", "1secmail.org", "1secmail.net", "dropmail.me", "linshiyouxiang.net", "harakirimail.com",
]);

export function isDisposableEmail(email: string): boolean {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  if (DISPOSABLE.has(domain)) return true;
  // subdomains of the same services (e.g. x.mailinator.com)
  for (const d of DISPOSABLE) if (domain.endsWith(`.${d}`)) return true;
  return false;
}

/**
 * Rows for live_trial_devices (column device_hash holds every mark). The
 * computer id stays unprefixed so marks stored by 0.6.0 still match.
 */
export function trialMarks(device: string, hardware: string[], email: string): string[] {
  const emailMark = "em:" + createHash("sha256").update("flowline-trial-email:" + normalizeEmail(email)).digest("hex");
  return [device, ...hardware.map(h => "hw:" + h), emailMark];
}
