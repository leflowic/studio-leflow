// MixPrep sandbox - the ONLY door from MixPrep's server code into the site (2026-12-07).
//
// MixPrep (plugin + studioleflow.com/mixprep) is built by an outside developer who has no
// access to this repo. Their code lives only in:
//   server/mixprep/**      routes, mounted at /api/mixprep (registerMixprep(router, sdk))
//   shared/mixprep/**      their Drizzle tables, every table name starts with "mixprep_"
//   client/src/mixprep/**  the /mixprep page (default export of MixprepPage.tsx)
// and may import from the site only this file (server) and client/src/mixprep-bridge.ts
// (client). scripts/mixprep-sandbox.mjs enforces that (it runs in `npm test`).
// Read docs/features/mixprep.md before changing anything here.
import type { Request, RequestHandler } from "express";
import rateLimitLib from "express-rate-limit";
import type { NodePgDatabase } from "drizzle-orm/node-postgres";
import { db } from "./db";
import { storage } from "./storage";

export type MixprepUser = { id: number; username: string; email: string; role: string };

export type MixprepLicense = { active: boolean; until: string | null; daysLeft: number };

export type MixprepSdk = {
  /** Postgres. Use it ONLY with the tables from shared/mixprep/schema.ts. */
  db: NodePgDatabase<any>;
  /** Signed in with a verified email (JWT `Authorization: Bearer`). Then call sdk.user(req). */
  requireUser: RequestHandler;
  /** Studio Super Admin only. */
  requireAdmin: RequestHandler;
  /** The signed-in user (only after requireUser / requireAdmin). */
  user(req: Request): MixprepUser;
  /** Rate limiter. `message` should be Serbian. */
  rateLimit(opts: { windowMs: number; max: number; message?: string }): RequestHandler;
  /** Public profile of any user (for showing names), or null. */
  getUserPublic(id: number): Promise<{ id: number; username: string; avatarUrl: string | null } | null>;
  /** MixPrep licence of a user (users.mixprep_license_until, set by the studio in admin). */
  license(userId: number): Promise<MixprepLicense>;
  /** Log an error to the site's error log, e.g. sdk.logError("[MixPrep] analyse failed", err). */
  logError(message: string, err?: unknown): void;
  /** Public site address, e.g. https://studioleflow.com */
  appUrl: string;
};

function licenseOf(until: Date | null | undefined): MixprepLicense {
  const t = until ? new Date(until) : null;
  const active = !!t && t.getTime() > Date.now();
  return { active, until: t ? t.toISOString() : null, daysLeft: active ? Math.ceil((t!.getTime() - Date.now()) / 86_400_000) : 0 };
}

export function createMixprepSdk(guards: { requireVerifiedEmail: RequestHandler; requireAdmin: RequestHandler }): MixprepSdk {
  return {
    db: db as NodePgDatabase<any>,
    requireUser: guards.requireVerifiedEmail,
    requireAdmin: guards.requireAdmin,
    user(req) {
      const u = req.jwtUser;
      if (!u) throw new Error("[MixPrep] sdk.user() called without requireUser");
      return { id: u.id, username: u.username, email: u.email, role: u.role };
    },
    rateLimit: ({ windowMs, max, message }) =>
      rateLimitLib({ windowMs, max, standardHeaders: true, legacyHeaders: false, message: { error: message ?? "Previše zahteva. Pokušajte ponovo malo kasnije." } }),
    async getUserPublic(id) {
      const u = await storage.getUser(id);
      return u ? { id: u.id, username: u.username, avatarUrl: u.avatarUrl ?? null } : null;
    },
    async license(userId) {
      const u = await storage.getUser(userId);
      return licenseOf(u?.mixprepLicenseUntil);
    },
    logError(message, err) {
      console.error(message, err instanceof Error ? err : new Error(String(err ?? message)));
    },
    appUrl: (process.env.APP_URL || "https://studioleflow.com").replace(/\/$/, ""),
  };
}
