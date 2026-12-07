// MixPrep server routes - owned by the MixPrep developer. Mounted at /api/mixprep.
// Allowed imports: express (types), zod, drizzle-orm, node:crypto, "../mixprep-sdk" (types),
// "@shared/mixprep/...", and files inside this folder. Nothing else from the site.
import type { Router } from "express";
import type { MixprepSdk } from "../mixprep-sdk";

export function registerMixprep(router: Router, sdk: MixprepSdk) {
  // GET /api/mixprep/me - who is signed in and their MixPrep licence (the plugin calls this after login)
  router.get("/me", sdk.requireUser, async (req, res) => {
    try {
      const user = sdk.user(req);
      res.json({ id: user.id, username: user.username, license: await sdk.license(user.id) });
    } catch (err) {
      sdk.logError("[MixPrep] me failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });
}
