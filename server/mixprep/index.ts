// MixPrep server routes - owned by the MixPrep developer. Mounted at /api/mixprep.
// Allowed imports: express (types), zod, drizzle-orm, node:crypto, "../mixprep-sdk" (types),
// "@shared/mixprep/...", and files inside this folder. Nothing else from the site.
import type { Router } from "express";
import { and, desc, eq, isNull, lt, or } from "drizzle-orm";
import { z } from "zod";
import { mixprepDevices, mixprepUsage } from "@shared/mixprep/schema";
import type { MixprepSdk } from "../mixprep-sdk";

const VERSION = /^\d{1,4}(\.\d{1,4}){1,3}$/;
const DEVICE = /^[0-9a-f]{64}$/;
const MOVE_EVERY_MS = 7 * 86_400_000;
// The installer on /mixprep. Bump together with client/public/downloads/MixPrep-Setup.exe:
// the program compares it with its own version and offers the download.
const LATEST_VERSION = "0.1.1";

export function registerMixprep(router: Router, sdk: MixprepSdk) {
  // GET /api/mixprep/me - who is signed in and their MixPrep licence (the program and the page call this)
  router.get("/me", sdk.requireUser, async (req, res) => {
    try {
      const user = sdk.user(req);
      const version = req.get("x-mixprep-version") ?? "";
      // only the program sends a version; a failed note must not block the licence check
      if (VERSION.test(version)) {
        const seen = { version, lastSeenAt: new Date() };
        await sdk.db
          .insert(mixprepUsage)
          .values({ userId: user.id, ...seen })
          .onConflictDoUpdate({ target: mixprepUsage.userId, set: seen })
          .catch((err: unknown) => sdk.logError("[MixPrep] usage note failed", err));
      }
      const license = await sdk.license(user.id);
      let otherDevice = false;
      // the program (not the page) also needs to be on the licence's one computer
      if (version && license.active) {
        const deviceId = req.get("x-mixprep-device") ?? "";
        if (!DEVICE.test(deviceId)) return void res.status(400).json({ error: "Računar nije prepoznat. Instalirajte najnoviji MixPrep." });
        await sdk.db.insert(mixprepDevices).values({ userId: user.id, deviceId }).onConflictDoNothing();
        const [row] = await sdk.db.select().from(mixprepDevices).where(eq(mixprepDevices.userId, user.id));
        otherDevice = row?.deviceId !== deviceId;
      }
      res.json({
        id: user.id,
        username: user.username,
        license: otherDevice ? { ...license, active: false } : license,
        otherDevice,
        latest: { version: LATEST_VERSION, url: `${sdk.appUrl}/mixprep` },
      });
    } catch (err) {
      sdk.logError("[MixPrep] me failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // POST /api/mixprep/device - move the licence to the computer that asks (at most once in 7 days)
  router.post("/device", sdk.requireUser, async (req, res) => {
    try {
      const user = sdk.user(req);
      const deviceId = req.get("x-mixprep-device") ?? "";
      if (!DEVICE.test(deviceId)) return void res.status(400).json({ error: "Računar nije prepoznat. Instalirajte najnoviji MixPrep." });
      if (!(await sdk.license(user.id)).active) return void res.status(409).json({ error: "Nemate aktivnu MixPrep licencu." });
      await sdk.db.insert(mixprepDevices).values({ userId: user.id, deviceId }).onConflictDoNothing();
      const mine = eq(mixprepDevices.userId, user.id);
      const [row] = await sdk.db.select().from(mixprepDevices).where(mine);
      if (row && row.deviceId !== deviceId) {
        // the time limit is part of the update, so two requests at once can't both move it
        const moved = await sdk.db
          .update(mixprepDevices)
          .set({ deviceId, movedAt: new Date() })
          .where(and(mine, or(isNull(mixprepDevices.movedAt), lt(mixprepDevices.movedAt, new Date(Date.now() - MOVE_EVERY_MS)))))
          .returning();
        if (!moved.length) {
          const availableAt = new Date((row.movedAt?.getTime() ?? Date.now()) + MOVE_EVERY_MS);
          return void res.status(409).json({ error: "Licenca je nedavno prebačena. Javite se studiju ako vam treba ranije.", availableAt });
        }
      }
      res.json({ ok: true });
    } catch (err) {
      sdk.logError("[MixPrep] device move failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // POST /api/mixprep/admin/release { userId } - the licence binds to the next computer that opens the program
  router.post("/admin/release", sdk.requireAdmin, async (req, res) => {
    const body = z.object({ userId: z.number().int().positive() }).safeParse(req.body);
    if (!body.success) return void res.status(400).json({ error: "Korisnik nije ispravan." });
    try {
      await sdk.db.delete(mixprepDevices).where(eq(mixprepDevices.userId, body.data.userId));
      res.json({ ok: true });
    } catch (err) {
      sdk.logError("[MixPrep] release failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  // GET /api/mixprep/admin/usage - for the studio's admin panel: the last 500 people who opened the program
  router.get("/admin/usage", sdk.requireAdmin, async (_req, res) => {
    try {
      const rows = await sdk.db.select().from(mixprepUsage).orderBy(desc(mixprepUsage.lastSeenAt)).limit(500);
      const users = await Promise.all(
        rows.map(async row => {
          const [profile, license] = await Promise.all([sdk.getUserPublic(row.userId), sdk.license(row.userId)]);
          return { userId: row.userId, username: profile?.username ?? null, license, version: row.version, lastSeenAt: row.lastSeenAt };
        }),
      );
      res.json({ users });
    } catch (err) {
      sdk.logError("[MixPrep] admin usage failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });
}
