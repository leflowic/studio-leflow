import type { Express, Response } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { wsHelpers, notifyUser, broadcastToUser, getOnlineUsersSnapshot } from "./websocket-helpers";
import { getActivityPoints, rankForPoints, RANK_THRESHOLDS, POINT_RULES, RANK_PERKS, perksFor } from "./activity";
import { getTrustedClientIp } from "./client-ip";
import { getClipSlice } from "./game-clip";
import { recordError } from "./error-log";
import { TESTIMONIAL_COINS, REFERRAL_COINS, REFERRAL_ACTIVE_DAYS, LEADERBOARD_COINS, SPIN_STREAK_DAYS, SPIN_STREAK_COINS } from "./coins";
import { NOTIFICATION_CATEGORIES } from "@shared/schema";
import { SPIN_REWARDS, COIN_REWARDS, STUDIO_MIN_ACCOUNT_DAYS, SETTING_SPIN_ENABLED, SETTING_SHOP_ENABLED, SETTING_SPIN_IP_LIMIT, SETTING_GAME_IP_LIMIT, getSpinIp, type SpinReward } from "./spin";
import { getVapidPublicKey, saveSubscription, removeSubscription, hasSubscription, sendPushToUser, sendPushToUserIfOffline, sendPushToAll } from "./push";
import { insertContactSubmissionSchema, insertCmsContentSchema, insertCmsMediaSchema, insertVideoSpotSchema, insertUserSongSchema, insertNewsletterSubscriberSchema, insertInvoiceSchema, insertCommunityMessageSchema, insertSiteAnnouncementSchema, mixMasterContractDataSchema, copyrightTransferContractDataSchema, instrumentalSaleContractDataSchema, insertSmartLinkSchema, insertStudioJobSchema, JOB_STAGES, insertNewsArticleSchema, insertRightsProtectionSchema, insertTestimonialSchema, upsertJobBriefSchema, type CmsContent, type CmsMedia, type VideoSpot, type UserSong, type RightsProtection } from "@shared/schema";
import { sendEmail, getLastVerificationCode } from "./resend-client";
import { resendVerificationEmail, adminLoginEmail, contactFormEmail, newsletterConfirmEmail, licenseDeliveryEmail, customEmail, reviewRequestEmail, newsletterCampaignEmail, passwordResetEmail } from "./email-templates";

// Signed newsletter unsubscribe links: /api/newsletter/u/<email b64url>/<hmac>.
// No DB token needed, and nobody can unsubscribe an address they can't sign.
const NEWSLETTER_UNSUB_SECRET = `${process.env.SESSION_SECRET || "dev-secret"}:newsletter-unsubscribe`;
function newsletterUnsubscribeSig(email: string) {
  return createHmac("sha256", NEWSLETTER_UNSUB_SECRET).update(email.toLowerCase()).digest("base64url").slice(0, 32);
}
function newsletterUnsubscribeUrl(email: string) {
  const base = process.env.APP_URL || "https://studioleflow.com";
  return `${base}/api/newsletter/u/${Buffer.from(email).toString("base64url")}/${newsletterUnsubscribeSig(email)}`;
}
function verifyNewsletterUnsubscribe(encodedEmail: string, sig: string): string | null {
  try {
    const email = Buffer.from(encodedEmail, "base64url").toString("utf8");
    if (!email.includes("@")) return null;
    const expected = newsletterUnsubscribeSig(email);
    if (sig.length !== expected.length) return null;
    let diff = 0;
    for (let i = 0; i < sig.length; i++) diff |= sig.charCodeAt(i) ^ expected.charCodeAt(i);
    return diff === 0 ? email : null;
  } catch {
    return null;
  }
}
import { setupAuth, hashPassword, comparePasswords } from "./auth";
import multer from "multer";
import fs from "fs";
import path from "path";
import { z } from "zod";
import { randomBytes, randomInt, createHmac, createHash } from "crypto";
import { upload, uploadLargeFile, uploadImageToCloudinary, uploadRawImageToCloudinary, uploadRawFileToCloudinary, uploadAudioToCloudinary, uploadAudioWithMeta } from "./cloudinary";
import { generateMixMasterPDF, generateCopyrightTransferPDF, generateInstrumentalSalePDF, generateRightsProtectionCertificatePDF, type MixMasterContract, type CopyrightTransferContract, type InstrumentalSaleContract } from "./pdf-generators";
import { computeFingerprint, compareFingerprint } from "./audio-fingerprint";
import rateLimit from "express-rate-limit";
import { fileTypeFromBuffer } from "file-type";
import { safeFetchHtml } from "./safe-fetch";
import { isNewsCategory, readingMinutes } from "@shared/news";
import { registerLiveRoutes } from "./live-stream";
import { Router as createRouter } from "express";
import { createMixprepSdk } from "./mixprep-sdk";
import { registerMixprep } from "./mixprep";
import { generatePhoneCode, extractPhoneCode, hashPhone, verifyMetaSignature, parseInboundMessages, whatsappConfig, whatsappLink, PHONE_CODE_TTL_MS, SETTING_PHONE_REQUIRED } from "./phone-verify";

// Rate limiters for security
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minuta
  max: 5, // max 5 pokušaja prijave po IP
  skipSuccessfulRequests: true, // only failed sign-ins count
  message: { error: "Previše pokušaja prijave. Pokušajte ponovo za 15 minuta." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Private messages: per account, not per IP. Stops one account flooding someone.
const messageRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  keyGenerator: (req: any) => `msg:${req.jwtUser?.id ?? "anon"}`,
  message: { error: "Šaljete poruke prebrzo. Sačekajte malo pa pokušajte ponovo." },
  standardHeaders: true,
  legacyHeaders: false,
});

const reportRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 10,
  keyGenerator: (req: any) => `report:${req.jwtUser?.id ?? "anon"}`,
  message: { error: "Poslali ste previše prijava. Pokušajte kasnije." },
  standardHeaders: true,
  legacyHeaders: false,
});

function isOwnMessageAudioUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "res.cloudinary.com" && u.pathname.includes("/studioleflow/messages-audio/");
  } catch { return false; }
}

function isOwnMessageImageUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "res.cloudinary.com" && u.pathname.includes("/studioleflow/messages/");
  } catch { return false; }
}

// Settings "Postavite lozinku": a code to the account's own email instead of the current password
// (Google sign-ups never had one, and the Flowline plugin signs in with a password).
const passwordCodeLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Previše zahteva. Pokušajte ponovo za sat vremena." },
});

const changePasswordLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Previše pokušaja. Sačekajte malo pa pokušajte ponovo." },
});

const uploadRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 sat
  max: 30, // max 30 upload-a po satu po IP
  message: { error: "Previše upload zahteva. Pokušajte ponovo kasnije." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Ploča dana: the real limit is 1 spin per account and per IP per day (enforced
// in storage.performSpin); this only stops request floods against the endpoint.
const spinRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: 10,
  message: { error: "Previše pokušaja. Pokušajte ponovo za nekoliko minuta." },
  standardHeaders: true,
  legacyHeaders: false,
});

const registrationRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 sat
  max: 3, // max 3 registracije po satu po IP
  message: { error: "Previše registracija. Pokušajte ponovo za sat vremena." },
  standardHeaders: true,
  legacyHeaders: false,
});

// Configure multer for CMS media uploads (disk storage for images)
// Filename is fully server-generated (never derived from the client-supplied
// originalname) to rule out path traversal via a crafted filename; actual
// image content is verified via magic bytes (fileTypeFromBuffer) in each
// route handler below, since mimetype/extension here are still client-claimed.
const multerUpload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      const uploadDir = path.join(process.cwd(), 'attached_assets', 'temp');
      fs.mkdirSync(uploadDir, { recursive: true });
      cb(null, uploadDir);
    },
    filename: (_req, file, cb) => {
      const ext = path.extname(file.originalname).toLowerCase().replace(/[^a-z0-9.]/g, '');
      cb(null, `${Date.now()}-${randomBytes(8).toString('hex')}${ext}`);
    },
  }),
  limits: {
    fileSize: 10 * 1024 * 1024, // 10MB max for images
  },
  fileFilter: (_req, file, cb) => {
    // Only accept image files (client-claimed MIME - re-verified via magic bytes after upload)
    if (file.mimetype.startsWith('image/')) {
      cb(null, true);
    } else {
      cb(new Error('Samo slike su dozvoljene'));
    }
  },
});

const CMS_IMAGE_ALLOWED_MIMES = ["image/jpeg", "image/png", "image/webp"];

async function verifyUploadedImageOrReject(filePath: string, res: Response): Promise<boolean> {
  const buf = await fs.promises.readFile(filePath);
  const detectedType = await fileTypeFromBuffer(buf);
  if (!detectedType || !CMS_IMAGE_ALLOWED_MIMES.includes(detectedType.mime)) {
    await fs.promises.unlink(filePath).catch(() => {});
    res.status(400).json({ error: "Dozvoljeni su samo JPG, PNG i WebP fajlovi" });
    return false;
  }
  return true;
}

// HTML escape funkcija za bezbednost
function escapeHtml(text: string): string {
  const map: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  };
  return text.replace(/[&<>"']/g, (m) => map[m] || m);
}

// Simple in-memory cache for analytics (30-60s TTL)
interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const analyticsCache = new Map<string, CacheEntry<any>>();
const CACHE_TTL = 45000; // 45 seconds

function getCachedData<T>(key: string): T | null {
  const entry = analyticsCache.get(key);
  if (!entry) return null;
  
  if (Date.now() > entry.expiresAt) {
    analyticsCache.delete(key);
    return null;
  }
  
  return entry.data;
}

function setCachedData<T>(key: string, data: T): void {
  analyticsCache.set(key, {
    data,
    expiresAt: Date.now() + CACHE_TTL,
  });
}

// Sanitize user object by removing sensitive fields
function sanitizeUser<T extends Record<string, any>>(user: T): Omit<T, 'password' | 'verificationCode' | 'passwordResetToken' | 'passwordResetExpiry' | 'adminLoginToken' | 'adminLoginExpiry' | 'phoneHash'> {
  const {
    password,
    phoneHash,
    verificationCode,
    passwordResetToken,
    passwordResetExpiry,
    adminLoginToken,
    adminLoginExpiry,
    ...sanitized
  } = user;
  return sanitized;
}

// Rate limiting za kontakt formu - čuva IP adrese i timestamps
const contactRateLimits = new Map<string, number[]>();
const RATE_LIMIT_WINDOW = 60 * 60 * 1000; // 1 sat u milisekundama
const MAX_REQUESTS_PER_HOUR = 10;

// Per-user lock to prevent concurrent giveaway uploads bypassing monthly limit
const giveawayUploadLocks = new Set<number>();

// Rate limiting za community chat - 10 sekundi između poruka
const communityMessageRateLimits = new Map<number, number>();
const COMMUNITY_MESSAGE_COOLDOWN = 10 * 1000; // 10 sekundi u milisekundama

// Funkcija za dobijanje prave IP adrese klijenta
function getClientIp(req: any): string | null {
  // Same visitor address as every limit uses (client-ip.ts). The old "first
  // X-Forwarded-For entry" rule would count a Cloudflare edge as the visitor
  // once the domain is proxied, merging unique smart link clicks.
  const ip = getTrustedClientIp(req) || null;

  // Ignoriši localhost adrese
  if (!ip || ip === '::1' || ip === '127.0.0.1' || ip === '::ffff:127.0.0.1') {
    return null;
  }

  return ip;
}

function checkContactRateLimit(ip: string): { allowed: boolean; remainingTime?: number } {
  const now = Date.now();
  const timestamps = contactRateLimits.get(ip) || [];
  
  // Ukloni stare timestamps (starije od 1 sata)
  const recentTimestamps = timestamps.filter(ts => now - ts < RATE_LIMIT_WINDOW);
  
  if (recentTimestamps.length >= MAX_REQUESTS_PER_HOUR) {
    // Izračunaj kada će najstariji timestamp isteći
    const oldestTimestamp = Math.min(...recentTimestamps);
    const remainingTime = Math.ceil((RATE_LIMIT_WINDOW - (now - oldestTimestamp)) / 60000); // u minutima
    return { allowed: false, remainingTime };
  }
  
  // Dodaj novi timestamp
  recentTimestamps.push(now);
  contactRateLimits.set(ip, recentTimestamps);
  
  return { allowed: true };
}

// Funkcija za proveru rate limita za community chat poruke
function canUserSendMessage(userId: number): boolean {
  const now = Date.now();
  const lastMessageTime = communityMessageRateLimits.get(userId);
  
  if (!lastMessageTime) {
    communityMessageRateLimits.set(userId, now);
    return true;
  }
  
  const timeSinceLastMessage = now - lastMessageTime;
  
  if (timeSinceLastMessage < COMMUNITY_MESSAGE_COOLDOWN) {
    return false;
  }
  
  communityMessageRateLimits.set(userId, now);
  return true;
}

// Middleware to check if user is banned
function requireNotBanned(req: any, res: any, next: any) {
  if (!req.jwtUser) {
    return res.status(401).json({ error: "Niste prijavljeni. Osvežite stranicu i prijavite se ponovo." });
  }
  
  if (req.jwtUser.banned) {
    return res.status(403).json({ 
      error: "Vaš nalog je suspendovan. Kontaktirajte administratora za više informacija.",
      banned: true 
    });
  }
  
  next();
}

// Middleware to check if user is admin
function requireAdmin(req: any, res: any, next: any) {
  if (!req.jwtUser) {
    return res.status(401).json({ error: "Niste prijavljeni. Osvežite stranicu i prijavite se ponovo." });
  }
  
  if (req.jwtUser.banned) {
    return res.status(403).json({ 
      error: "Vaš nalog je suspendovan. Kontaktirajte administratora za više informacija.",
      banned: true 
    });
  }
  
  if (req.jwtUser.role !== 'admin') {
    return res.status(403).json({ error: "Samo administratori mogu pristupiti ovoj funkcionalnosti" });
  }

  next();
}

// Admin staff roles: "admin" (Super Admin) always has full access.
// "producer", "editor", "marketing" are restricted admin roles scoped to specific admin panel sections
// (see ADMIN_NAV groups in client/src/pages/admin.tsx for what each role's tabs map to).
const ADMIN_STAFF_ROLES = ["admin", "producer", "editor", "marketing"] as const;

// Middleware factory: requires the user's role to be "admin" (always allowed) or one of allowedRoles.
// Used to scope restricted admin roles (producer/editor/marketing) to only their permitted sections,
// so hiding a tab in the sidebar is backed by real server-side enforcement, not just UI hiding.
function requireRole(...allowedRoles: string[]) {
  return (req: any, res: any, next: any) => {
    if (!req.jwtUser) {
      return res.status(401).json({ error: "Niste prijavljeni. Osvežite stranicu i prijavite se ponovo." });
    }
    if (req.jwtUser.banned) {
      return res.status(403).json({
        error: "Vaš nalog je suspendovan. Kontaktirajte administratora za više informacija.",
        banned: true
      });
    }
    if (req.jwtUser.role === 'admin' || allowedRoles.includes(req.jwtUser.role)) {
      return next();
    }
    return res.status(403).json({ error: "Nemate dozvolu za ovu funkcionalnost" });
  };
}

// Middleware: VIP, Legend, or Admin rank required
function requireVip(req: any, res: any, next: any) {
  if (!req.jwtUser) {
    return res.status(401).json({ error: "Niste prijavljeni. Prijavite se da biste pristupili ovom sadržaju." });
  }
  if (req.jwtUser.banned) {
    return res.status(403).json({ error: "Vaš nalog je suspendovan.", banned: true });
  }
  const allowed = ["vip", "legend", "admin"];
  if (!allowed.includes(req.jwtUser.rank)) {
    return res.status(403).json({ error: "Ovaj sadržaj je dostupan samo VIP korisnicima i višim rangovima.", requiresVip: true });
  }
  next();
}

// Middleware to check if email is verified
function requireVerifiedEmail(req: any, res: any, next: any) {
  if (!req.jwtUser) {
    return res.status(401).json({ error: "Niste prijavljeni. Osvežite stranicu i prijavite se ponovo." });
  }
  
  if (req.jwtUser.banned) {
    return res.status(403).json({ 
      error: "Vaš nalog je suspendovan. Kontaktirajte administratora za više informacija.",
      banned: true 
    });
  }
  
  if (!req.jwtUser.emailVerified) {
    return res.status(403).json({ 
      error: "Morate verifikovati email adresu da biste pristupili ovoj funkcionalnosti",
      requiresVerification: true 
    });
  }
  
  next();
}

// Middleware to check if site is in maintenance mode (for API routes only)
async function checkMaintenanceMode(req: any, res: any, next: any) {
  // Allow access to maintenance check, auth routes, and admin routes
  // NOTE: Paths do NOT include /api prefix because middleware is mounted on /api
  const allowedPaths = [
    '/maintenance',
    '/login',
    '/logout',
    '/user',
    '/register',
    '/verify-email',
    '/verify',
    '/forgot-password',
    '/reset-password',
    '/admin',
    '/admin-login-request',
    '/admin-login-verify',
    '/portal',    // Public client portal links must work even in maintenance
    '/l/',        // Public smart link pages must work even in maintenance
    '/smart-links', // Public music.studioleflow.com hub list must work even in maintenance
    '/whatsapp/webhook', // Meta delivers account-verification messages at any time
    '/messages',  // Messaging must work in maintenance
    '/ws',        // WebSocket auth must work in maintenance
    '/newsletter/u/', // Unsubscribe links in sent emails must always work
    '/live/',     // Flowline plugin: account + licence check (streaming works in maintenance)
    '/mixprep/',  // MixPrep plugin (sandbox, docs/features/mixprep.md)
    '/users/search', // Flowline plugin picks listeners (verified users only)
  ];
  
  // Check if the request is for an allowed path
  const isAllowedPath = allowedPaths.some(path => req.path.startsWith(path));
  
  if (isAllowedPath) {
    return next();
  }
  
  // If user is admin, allow access
  if (req.jwtUser && req.jwtUser.role === "admin") {
    return next();
  }
  
  // Check if maintenance mode is active
  const isMaintenanceMode = await storage.getMaintenanceMode();
  
  if (isMaintenanceMode) {
    return res.status(503).json({ 
      error: "Sajt je trenutno u pripremi",
      maintenanceMode: true 
    });
  }
  
  next();
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Whole-API ceiling per visitor: far above normal use (a page load is ~10-20
  // calls), it only stops one address hammering the server. The per-route
  // limiters below stay the real rules.
  app.use("/api", rateLimit({
    windowMs: 60 * 1000,
    max: 300,
    message: { error: "Previše zahteva. Sačekajte minut pa pokušajte ponovo." },
    standardHeaders: true,
    legacyHeaders: false,
  }));

  // Setup authentication routes: /api/register, /api/login, /api/logout, /api/user
  setupAuth(app);

  // Maintenance mode API routes
  // GET is public (anyone can check if site is in maintenance)
  app.get("/api/maintenance", async (_req, res) => {
    try {
      const isActive = await storage.getMaintenanceMode();
      res.json({ maintenanceMode: isActive });
    } catch (error) {
      console.error("Error getting maintenance mode:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin custom email via Resend
  app.post("/api/admin/send-email", requireRole("marketing"), async (req, res) => {
    try {
      const { to, subject, body } = req.body;
      if (!to || !subject || !body) {
        return res.status(400).json({ error: "Sva polja su obavezna (to, subject, body)" });
      }
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(to)) {
        return res.status(400).json({ error: "Neispravna email adresa" });
      }
      const html = customEmail(body);
      await sendEmail({ to, subject, html, replyTo: 'podrska@studioleflow.com' });
      console.log(`[ADMIN EMAIL] ${req.jwtUser!.username} → ${to} | ${subject}`);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[ADMIN EMAIL] Error:", error);
      res.status(500).json({ error: `Slanje nije uspelo: ${error.message}` });
    }
  });

  // POST is admin only (only admins can toggle maintenance mode)
  app.post("/api/maintenance", requireAdmin, async (req, res) => {
    try {
      const { maintenanceMode } = req.body;
      
      if (typeof maintenanceMode !== "boolean") {
        return res.status(400).json({ error: "maintenanceMode mora biti boolean" });
      }
      
      await storage.setMaintenanceMode(maintenanceMode);
      
      console.log(`[ADMIN] Maintenance mode ${maintenanceMode ? 'aktiviran' : 'deaktiviran'} od strane ${req.jwtUser!.username}`);
      
      res.json({ success: true, maintenanceMode });
    } catch (error) {
      console.error("Error setting maintenance mode:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Desktop admin app installer (LeFlow Admin.exe / Setup .exe) - Super Admin
  // uploads the current build once through this route, everyone with the
  // link downloads from the stored Cloudinary URL. Avoids committing an
  // ~80MB binary into the git repo or a code redeploy every time a new
  // desktop app version ships.
  app.get("/api/admin/desktop-app/download-url", requireAdmin, async (_req, res) => {
    try {
      const setting = await storage.getSetting("desktop_app_download_url");
      res.json({ url: setting?.value ?? null, updatedAt: setting?.updatedAt ?? null });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/desktop-app/upload", uploadRateLimiter, requireAdmin, uploadLargeFile.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const name = req.file.originalname.toLowerCase();
      const isExe = name.endsWith(".exe") && req.file.buffer.subarray(0, 2).toString("ascii") === "MZ";
      if (!isExe) {
        return res.status(400).json({ error: "Dozvoljen je samo Windows .exe instalacioni fajl" });
      }
      const url = await uploadRawFileToCloudinary(req.file.buffer, "studioleflow/desktop-app", `leflow-admin-setup_${Date.now()}`);
      await storage.setSetting("desktop_app_download_url", url);
      console.log(`[ADMIN] Desktop app installer ažuriran od strane ${req.jwtUser!.username}`);
      res.json({ url });
    } catch (error: any) {
      console.error("[ADMIN] Desktop app upload error:", error);
      const detail = error?.message || error?.error?.message || "";
      res.status(500).json({ error: detail ? `Greška pri otpremanju fajla: ${detail}` : "Greška pri otpremanju fajla" });
    }
  });

  // Manual override for the download link above - lets a Super Admin point
  // it at a URL from any host (e.g. a GitHub Release asset) instead of
  // uploading through Cloudinary, useful since this Cloudinary account has
  // a ~10MB file size cap that blocks the installer (see cloudinary.ts).
  app.post("/api/admin/desktop-app/set-url", requireAdmin, async (req, res) => {
    try {
      const { url } = req.body;
      if (typeof url !== "string" || !/^https:\/\/.+/.test(url)) {
        return res.status(400).json({ error: "Nevažeći link (mora početi sa https://)" });
      }
      await storage.setSetting("desktop_app_download_url", url);
      console.log(`[ADMIN] Desktop app download URL ručno postavljen od strane ${req.jwtUser!.username}`);
      res.json({ url });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Development debug endpoint for verification codes (only in development mode)
  app.get("/api/debug/verification-code", (req, res) => {
    if (process.env.NODE_ENV !== 'development') {
      return res.status(404).json({ error: "Nije pronađeno" });
    }

    const lastCode = getLastVerificationCode();
    
    if (!lastCode) {
      return res.json({ 
        message: "No verification code available yet. Register a new user to generate one." 
      });
    }

    return res.json({
      email: lastCode.email,
      code: lastCode.code,
      subject: lastCode.subject,
      timestamp: new Date(lastCode.timestamp).toISOString(),
      age: Math.round((Date.now() - lastCode.timestamp) / 1000) + ' seconds ago'
    });
  });

  // Avatar upload
  app.post("/api/upload/avatar", uploadRateLimiter, requireVerifiedEmail, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const detectedType = await fileTypeFromBuffer(req.file.buffer);
      const allowed = ["image/jpeg", "image/png", "image/webp"];
      if (!detectedType || !allowed.includes(detectedType.mime)) return res.status(400).json({ error: "Dozvoljeni su samo JPG, PNG i WebP fajlovi" });
      const url = await uploadImageToCloudinary(req.file.buffer, "studioleflow/avatars", `user_${req.jwtUser!.id}`);
      res.json({ url });
    } catch (e: any) {
      console.error("[UPLOAD] Avatar error:", e.message);
      res.status(500).json({ error: "Greška pri otpremanju slike" });
    }
  });

  // Message image upload (chat attachments - separate from avatar to avoid overwriting it)
  app.post("/api/upload/message-image", uploadRateLimiter, requireNotBanned, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const detectedType = await fileTypeFromBuffer(req.file.buffer);
      const allowed = ["image/jpeg", "image/png", "image/webp"];
      if (!detectedType || !allowed.includes(detectedType.mime))
        return res.status(400).json({ error: "Dozvoljeni su samo JPG, PNG i WebP fajlovi" });
      const uid = `msg_${req.jwtUser!.id}_${Date.now()}`;
      // Raw upload: uploadImageToCloudinary applies a 400x400 face-crop meant for avatars only
      const url = await uploadRawImageToCloudinary(req.file.buffer, "studioleflow/messages", uid);
      res.json({ url });
    } catch (e: any) {
      console.error("[UPLOAD] Message image error:", e.message);
      res.status(500).json({ error: "Greška pri otpremanju slike" });
    }
  });

  // Chat audio (demo, mix, voice). The hosting account caps a single file at ~10MB.
  app.post("/api/upload/message-audio", uploadRateLimiter, requireVerifiedEmail, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      if (req.file.size > 10 * 1024 * 1024) return res.status(400).json({ error: "Audio može imati najviše 10 MB. Pošaljite MP3 verziju." });
      const ft = await fileTypeFromBuffer(req.file.buffer);
      const allowed = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/ogg", "audio/aac", "audio/flac", "audio/x-flac", "audio/mp4", "audio/x-m4a", "video/mp4"];
      if (!ft || !allowed.includes(ft.mime)) return res.status(400).json({ error: "Dozvoljeni su MP3, WAV, M4A, AAC, OGG i FLAC fajlovi" });
      const { url, duration } = await uploadAudioWithMeta(req.file.buffer, "studioleflow/messages-audio", `msg_audio_${req.jwtUser!.id}_${Date.now()}`);
      // multer hands over the filename as latin1 - decode so "Pesma č.mp3" stays readable
      const name = Buffer.from(String(req.file.originalname || "audio"), "latin1").toString("utf8").replace(/[\u0000-\u001f]/g, "").slice(0, 120);
      res.json({ url, duration, name });
    } catch (e: any) {
      console.error("[UPLOAD] Message audio error:", e);
      res.status(500).json({ error: "Audio nije otpremljen. Pokušajte ponovo." });
    }
  });

  // CMS image upload (EditableImage). Super Admin only, same as CMS content writes.
  // Must NOT reuse /api/upload/avatar - that one face-crops and overwrites the
  // uploader's fixed user_<id> avatar, so every CMS image replaced the admin's
  // avatar and all CMS images shared one Cloudinary file.
  app.post("/api/upload/cms-image", uploadRateLimiter, requireAdmin, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const detectedType = await fileTypeFromBuffer(req.file.buffer);
      const allowed = ["image/jpeg", "image/png", "image/webp"];
      if (!detectedType || !allowed.includes(detectedType.mime))
        return res.status(400).json({ error: "Dozvoljeni su samo JPG, PNG i WebP fajlovi" });
      const uid = `cms_${Date.now()}_${randomBytes(4).toString("hex")}`;
      const url = await uploadRawImageToCloudinary(req.file.buffer, "studioleflow/cms", uid);
      res.json({ url });
    } catch (e: any) {
      console.error("[UPLOAD] CMS image error:", e.message);
      res.status(500).json({ error: "Greška pri otpremanju slike" });
    }
  });

  // Audio upload (giveaway MP3)
  app.post("/api/upload/audio", uploadRateLimiter, requireVerifiedEmail, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      if (req.file.size > 16 * 1024 * 1024) return res.status(400).json({ error: "Fajl ne sme biti veći od 16MB" });
      // Validate actual file content, not just MIME type claimed by client
      const detectedType = await fileTypeFromBuffer(req.file.buffer);
      if (!detectedType || detectedType.mime !== "audio/mpeg") {
        return res.status(400).json({ error: "Dozvoljeni su samo MP3 fajlovi" });
      }
      const url = await uploadAudioToCloudinary(req.file.buffer, "studioleflow/audio", req.file.originalname);
      res.json({ url });
    } catch (e: any) {
      console.error("[UPLOAD] Audio error:", e.message);
      res.status(500).json({ error: "Greška pri otpremanju audio fajla" });
    }
  });

  // Game clip upload (admin only, MP3 for daily challenge)
  app.post("/api/upload/game-clip", uploadRateLimiter, requireRole("producer"), upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      if (req.file.size > 5 * 1024 * 1024) return res.status(400).json({ error: "Clip ne sme biti veći od 5MB" });
      const detectedType = await fileTypeFromBuffer(req.file.buffer);
      const allowedMimes = ["audio/mpeg", "audio/mp3", "audio/x-mpeg", "audio/mpeg3"];
      if (!detectedType || !allowedMimes.includes(detectedType.mime)) {
        return res.status(400).json({ error: "Dozvoljeni su samo MP3 fajlovi" });
      }
      const url = await uploadAudioToCloudinary(req.file.buffer, "studioleflow/game-clips", req.file.originalname);
      res.json({ url });
    } catch (e: any) {
      console.error("[UPLOAD] Game clip error:", e.message);
      res.status(500).json({ error: "Greška pri otpremanju klipa" });
    }
  });

  // Apply maintenance mode middleware to all API routes (except allowed paths)
  // This allows static files and index.html to load, but blocks API calls when in maintenance mode
  app.use('/api', checkMaintenanceMode);

  // Image upload endpoint for CMS
  app.post("/api/upload-image", requireAdmin, multerUpload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Fajl nije priložen" });
      }

      if (!(await verifyUploadedImageOrReject(req.file.path, res))) return;

      // Move file from temp to permanent location
      const tempPath = req.file.path;
      const fileName = req.file.filename;
      const permanentDir = path.join(process.cwd(), 'attached_assets', 'cms_images');
      fs.mkdirSync(permanentDir, { recursive: true });
      const permanentPath = path.join(permanentDir, fileName);

      fs.renameSync(tempPath, permanentPath);

      // Return relative URL
      const url = `/attached_assets/cms_images/${fileName}`;
      res.json({ url });
    } catch (error) {
      console.error("Image upload error:", error);
      res.status(500).json({ error: "Greška pri upload-u slike" });
    }
  });

  // Email verification endpoint
  // This endpoint verifies email for PENDING users and moves them to the users table
  app.post("/api/verify-email", async (req, res) => {
    try {
      const { code } = req.body;
      
      if (!code) {
        return res.status(400).json({ error: "Verifikacioni kod je obavezan" });
      }
      
      // Find pending user by verification code
      const pendingUser = await storage.getPendingUserByCode(code);
      
      if (!pendingUser) {
        return res.status(400).json({ error: "Nevažeći verifikacioni kod" });
      }
      
      // Check if pending user has expired (24 hours)
      if (new Date() > new Date(pendingUser.expiresAt)) {
        // Delete expired pending user
        await storage.deletePendingUser(pendingUser.id);
        return res.status(400).json({ 
          error: "Verifikacioni kod je istekao. Molimo registrujte se ponovo." 
        });
      }
      
      // Move pending user to users table (atomic transaction with race condition protection)
      let user;
      try {
        user = await storage.movePendingToUsers(pendingUser.id);
      } catch (moveError: any) {
        console.error("[VERIFY] Failed to move pending user to users:", moveError);
        
        // Check if error is due to duplicate email/username
        if (moveError.message.includes("already")) {
          return res.status(400).json({ error: moveError.message });
        }
        
        return res.status(500).json({ error: "Greška pri kreiranju naloga" });
      }
      
      console.log(`[VERIFY] Successfully created and verified user ${user.username} (id: ${user.id})`);
      
      // SECURITY: Check if user is banned before logging them in (paranoid check)
      if (user.banned) {
        return res.status(403).json({ error: "Vaš nalog je banovan" });
      }
      
      // Generate JWT token for automatic login after verification
      const { generateToken } = await import("./jwt-auth");
      const token = generateToken(user.id);
      
      // SECURITY: Don't expose password hash
      const { password, phoneHash, ...userWithoutPassword } = user as any;
      res.json({ success: true, user: userWithoutPassword, token });
    } catch (error) {
      console.error("[VERIFY] Verification error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Resend verification code
  app.post("/api/resend-verification", async (req, res) => {
    try {
      const { email } = req.body;
      
      if (!email) {
        return res.status(400).json({ error: "Email je obavezan" });
      }
      
      const pendingUser = await storage.getPendingUserByEmail(email);
      if (!pendingUser) {
        return res.status(404).json({ error: "Korisnik sa ovim emailom nije pronađen ili je već verifikovan" });
      }

      if (new Date() > new Date(pendingUser.expiresAt)) {
        await storage.deletePendingUser(pendingUser.id);
        return res.status(400).json({ error: "Prethodni zahtev za registraciju je istekao. Molimo registrujte se ponovo." });
      }

      // Generate new verification code
      const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
      await storage.updatePendingUserCode(pendingUser.id, verificationCode);
      
      // Send verification email
      try {
        await sendEmail({
          to: email,
          subject: 'Novi verifikacioni kod - Studio LeFlow',
          html: resendVerificationEmail(verificationCode, new Date(pendingUser.expiresAt)),
        });
        return res.json({ success: true, message: "Novi verifikacioni kod je poslat" });
      } catch (emailError) {
        console.error("Greška pri slanju emaila:", emailError);
        return res.status(500).json({ error: "Greška pri slanju emaila" });
      }
    } catch (error) {
      return res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin login request - sends verification code to admin email (2FA)
  app.post("/api/admin-login-request", async (req, res) => {
    try {
      const { username, password } = req.body;
      
      if (!username || !password) {
        return res.status(400).json({ error: "Korisničko ime ili email i lozinka su obavezni" });
      }
      
      // Get user by username OR email (check if input contains @)
      const isEmail = username.includes('@');
      const user = isEmail 
        ? await storage.getUserByEmail(username)
        : await storage.getUserByUsername(username);
      
      // Generic error message to prevent user enumeration
      if (!user) {
        console.log(`[Admin Login] Failed: User not found (${username})`);
        return res.status(401).json({ error: "Neispravno korisničko ime ili lozinka" });
      }
      
      // Verify password
      const validPassword = await comparePasswords(password, user.password);
      if (!validPassword) {
        console.log(`[Admin Login] Failed: Invalid password for user ${user.username}`);
        return res.status(401).json({ error: "Neispravno korisničko ime ili lozinka" });
      }
      
      // Check if user is admin - return same generic error
      if (user.role !== 'admin') {
        console.log(`[Admin Login] Failed: User ${user.username} is not admin (role: ${user.role})`);
        return res.status(401).json({ error: "Neispravno korisničko ime ili lozinka" });
      }
      
      // Check if user is banned - return same generic error
      if (user.banned) {
        console.log(`[Admin Login] Failed: User ${user.username} is banned`);
        return res.status(401).json({ error: "Neispravno korisničko ime ili lozinka" });
      }
      
      // Generate 6-digit verification code
      const verificationCode = Math.floor(100000 + Math.random() * 900000).toString();
      await storage.setAdminLoginToken(user.id, verificationCode);
      
      // Send verification email
      try {
        await sendEmail({
          to: user.email,
          subject: 'Kod za prijavu na admin panel',
          html: adminLoginEmail(verificationCode),
        });
        
        return res.json({ 
          success: true, 
          message: "Verifikacioni kod je poslat na Vaš email",
          userId: user.id 
        });
      } catch (emailError) {
        console.error("Greška pri slanju emaila:", emailError);
        return res.status(500).json({ error: "Greška pri slanju emaila" });
      }
    } catch (error) {
      console.error("Admin login request error:", error);
      return res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin login verify - verifies code and logs in user
  app.post("/api/admin-login-verify", async (req, res) => {
    try {
      const { userId, code } = req.body;
      
      if (!userId || !code) {
        return res.status(400).json({ error: "Svi podaci su obavezni" });
      }
      
      // Verify code
      const isValid = await storage.verifyAdminLoginToken(userId, code);
      
      if (!isValid) {
        return res.status(401).json({ error: "Neispravan ili istekao kod" });
      }
      
      // Get user
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }
      
      // Final security checks
      if (user.role !== 'admin') {
        return res.status(403).json({ error: "Nemate admin privilegije" });
      }
      
      if (user.banned) {
        return res.status(403).json({ error: "Vaš nalog je banovan" });
      }
      
      // Clear the admin login token
      await storage.clearAdminLoginToken(userId);
      
      // Generate JWT token for admin login
      const { generateToken } = await import("./jwt-auth");
      const token = generateToken(user.id);
      
      const { password, verificationCode, adminLoginToken, phoneHash, ...userWithoutSensitiveData } = user as any;
      res.json({ success: true, user: userWithoutSensitiveData, token });
    } catch (error) {
      console.error("Admin login verify error:", error);
      return res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/contact", async (req, res) => {
    try {
      // Proveri rate limit samo ako možemo da odredimo IP adresu
      const clientIp = getClientIp(req);
      if (clientIp) {
        const rateLimitCheck = checkContactRateLimit(clientIp);
        
        if (!rateLimitCheck.allowed) {
          return res.status(429).json({ 
            error: `Poslali ste previše upita. Molimo pokušajte ponovo za ${rateLimitCheck.remainingTime} minuta.` 
          });
        }
      }
      
      const validatedData = insertContactSubmissionSchema.parse(req.body);
      if (!validatedData.demoUrl) validatedData.demoUrl = null;
      const submission = await storage.createContactSubmission(validatedData);
      // <input type="date"> submits ISO (2026-11-30); show it the way it's read here
      const isoDate = validatedData.preferredDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      const preferredDate = isoDate ? `${isoDate[3]}.${isoDate[2]}.${isoDate[1]}.` : validatedData.preferredDate;
      
      // Šalji email notifikaciju
      try {
        await sendEmail({
          to: 'podrska@studioleflow.com',
          subject: `Novi upit: ${validatedData.service} - ${validatedData.name}`,
          replyTo: validatedData.email,
          html: contactFormEmail({
            service: escapeHtml(validatedData.service),
            name: escapeHtml(validatedData.name),
            email: escapeHtml(validatedData.email),
            phone: escapeHtml(validatedData.phone),
            message: escapeHtml(validatedData.message),
            preferredDate: preferredDate ? escapeHtml(preferredDate) : undefined,
            demoUrl: validatedData.demoUrl ? escapeHtml(validatedData.demoUrl) : undefined,
          }),
        });
      } catch (emailError) {
        console.error("Greška pri slanju email-a:", emailError);
        // Nastavi sa odgovorom čak i ako email ne uspe
      }
      
      res.json(submission);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });


  // ==================== NEWSLETTER API ROUTES ====================

  // Subscribe to newsletter (public)
  app.post("/api/newsletter/subscribe", async (req, res) => {
    try {
      const { email } = insertNewsletterSubscriberSchema.parse(req.body);

      // Check if email already exists
      const existingSubscriber = await storage.getNewsletterSubscriberByEmail(email);

      if (existingSubscriber) {
        if (existingSubscriber.status === 'confirmed') {
          return res.status(400).json({ error: "Email je već prijavljen na newsletter" });
        } else if (existingSubscriber.status === 'pending') {
          return res.status(400).json({ error: "Email već postoji - proverite inbox za link za potvrdu" });
        } else if (existingSubscriber.status === 'unsubscribed') {
          // Resubscribe - generate new token
          const confirmationToken = randomBytes(32).toString('hex');
          
          await storage.createNewsletterSubscriber(email, confirmationToken);
          
          // Send confirmation email
          try {
            const baseUrl = process.env.APP_URL || 'http://localhost:5000';
            const confirmUrl = `${baseUrl}/newsletter/potvrda/${confirmationToken}`;
            
            await sendEmail({
              to: email,
              subject: 'Potvrdite prijavu na newsletter - Studio LeFlow',
              html: newsletterConfirmEmail(confirmUrl),
            });
          } catch (emailError) {
            console.error("Greška pri slanju confirmation email-a:", emailError);
            return res.status(500).json({ error: "Greška pri slanju email-a za potvrdu" });
          }

          return res.json({ message: "Uspešno! Proverite email za link za potvrdu" });
        }
      }

      // Create new subscriber with confirmation token
      const confirmationToken = randomBytes(32).toString('hex');
      await storage.createNewsletterSubscriber(email, confirmationToken);

      // Send confirmation email
      try {
        const baseUrl = process.env.APP_URL || 'http://localhost:5000';
        const confirmUrl = `${baseUrl}/newsletter/potvrda/${confirmationToken}`;
        
        await sendEmail({
          to: email,
          subject: 'Potvrdite prijavu na newsletter - Studio LeFlow',
          html: newsletterConfirmEmail(confirmUrl),
        });
      } catch (emailError) {
        console.error("Greška pri slanju confirmation email-a:", emailError);
        return res.status(500).json({ error: "Greška pri slanju email-a za potvrdu" });
      }

      res.json({ message: "Uspešno! Proverite email za link za potvrdu" });
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Unesite validnu email adresu" });
      } else {
        console.error("Newsletter subscribe error:", error);
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // Confirm newsletter subscription (public)
  app.get("/api/newsletter/confirm/:token", async (req, res) => {
    try {
      const { token } = req.params;
      const success = await storage.confirmNewsletterSubscription(token);

      if (!success) {
        return res.status(400).json({ error: "Link za potvrdu je nevažeći ili je već iskorišćen" });
      }

      res.json({ message: "Email uspešno potvrđen! Hvala što ste se prijavili na naš newsletter" });
    } catch (error) {
      console.error("Newsletter confirm error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Unsubscribe from newsletter (public)
  // Signed one-click unsubscribe (link in every campaign email). GET = person
  // clicked the footer link -> redirect to a confirmation page; POST = the mail
  // client's own "Unsubscribe" button (RFC 8058) -> plain 200.
  const handleSignedUnsubscribe = async (req: any, res: any, redirect: boolean) => {
    const email = verifyNewsletterUnsubscribe(req.params.e, req.params.t);
    if (!email) {
      return redirect ? res.redirect(302, "/newsletter/odjava?status=nevazeci") : res.status(400).json({ error: "Nevažeći link" });
    }
    try {
      await storage.unsubscribeNewsletter(email);
    } catch (e) {
      console.error("Newsletter signed unsubscribe error:", e);
      return redirect ? res.redirect(302, "/newsletter/odjava?status=greska") : res.status(500).json({ error: "Greška na serveru" });
    }
    return redirect ? res.redirect(302, "/newsletter/odjava?status=ok") : res.json({ success: true });
  };
  app.get("/api/newsletter/u/:e/:t", (req, res) => handleSignedUnsubscribe(req, res, true));
  app.post("/api/newsletter/u/:e/:t", (req, res) => handleSignedUnsubscribe(req, res, false));

  app.post("/api/newsletter/unsubscribe", async (req, res) => {
    try {
      const { email } = req.body;

      if (!email || typeof email !== 'string') {
        return res.status(400).json({ error: "Email je obavezan" });
      }

      const success = await storage.unsubscribeNewsletter(email);

      if (!success) {
        return res.status(400).json({ error: "Email nije pronađen u listi pretplatnika" });
      }

      res.json({ message: "Uspešno ste se odjavili sa newslettera" });
    } catch (error) {
      console.error("Newsletter unsubscribe error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get newsletter subscribers list (admin only)
  app.get("/api/newsletter/subscribers", requireRole("marketing"), async (_req, res) => {
    try {
      const subscribers = await storage.getAllNewsletterSubscribers();
      res.json(subscribers);
    } catch (error) {
      console.error("Newsletter subscribers error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get newsletter statistics (admin only)
  app.get("/api/newsletter/stats", requireRole("marketing"), async (_req, res) => {
    try {
      const stats = await storage.getNewsletterStats();
      res.json(stats);
    } catch (error) {
      console.error("Newsletter stats error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Delete newsletter subscriber (admin only)
  app.delete("/api/newsletter/subscribers/:id", requireRole("marketing"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      
      if (isNaN(id)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }

      const success = await storage.deleteNewsletterSubscriber(id);
      
      if (!success) {
        return res.status(404).json({ error: "Pretplatnik nije pronađen" });
      }

      res.json({ message: "Pretplatnik je uspešno uklonjen" });
    } catch (error) {
      console.error("Delete newsletter subscriber error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Send newsletter campaign (admin only)
  app.post("/api/newsletter/send", requireRole("marketing"), async (req, res) => {
    try {
      const { subject, htmlContent } = req.body;

      if (!subject || !htmlContent) {
        return res.status(400).json({ error: "Subject i sadržaj su obavezni" });
      }

      // Get all confirmed subscribers
      const subscribers = await storage.getConfirmedNewsletterSubscribers();

      if (subscribers.length === 0) {
        return res.status(400).json({ error: "Nema potvrđenih pretplatnika" });
      }

      // Send to all confirmed subscribers, each wrapped in the brand layout
      // with their own signed unsubscribe link (+ RFC 8058 one-click headers,
      // which Gmail/Yahoo require for bulk mail).
      const preheader = String(htmlContent).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 110);
      const emailPromises = subscribers.map(subscriber => {
        const unsubscribeUrl = newsletterUnsubscribeUrl(subscriber.email);
        return sendEmail({
          to: subscriber.email,
          subject: subject,
          html: newsletterCampaignEmail(htmlContent, unsubscribeUrl, preheader),
          replyTo: 'podrska@studioleflow.com',
          headers: {
            "List-Unsubscribe": `<${unsubscribeUrl}>, <mailto:podrska@studioleflow.com?subject=Odjava%20sa%20newslettera>`,
            "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
          },
        });
      });

      await Promise.all(emailPromises);

      res.json({ 
        message: `Newsletter uspešno poslat na ${subscribers.length} email adresa`,
        count: subscribers.length 
      });
    } catch (error) {
      console.error("Send newsletter error:", error);
      res.status(500).json({ error: "Greška pri slanju newslettera" });
    }
  });

  // ==================== GIVEAWAY API ROUTES ====================
  
  // Accept terms of service
  app.post("/api/user/accept-terms", requireVerifiedEmail, async (req, res) => {
    
    try {
      await storage.acceptTerms(req.jwtUser!.id);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Update user profile (username, email)
  app.put("/api/user/update-profile", requireVerifiedEmail, async (req, res) => {
    try {
      let { username, email } = req.body;
      const userId = req.jwtUser!.id;

      // Normalize email and username to lowercase for consistency
      if (email) email = email.toLowerCase();
      if (username) username = username.toLowerCase();

      // Validation
      if (username && username.trim().length < 3) {
        return res.status(400).json({ error: "Korisničko ime mora imati najmanje 3 karaktera" });
      }

      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: "Unesite validnu email adresu" });
      }

      // Check if username can be changed (once per month)
      if (username && username !== req.jwtUser!.username.toLowerCase()) {
        const user = await storage.getUser(userId);
        if (user?.usernameLastChanged) {
          const daysSinceLastChange = Math.floor(
            (Date.now() - new Date(user.usernameLastChanged).getTime()) / (1000 * 60 * 60 * 24)
          );
          if (daysSinceLastChange < 30) {
            return res.status(400).json({ 
              error: `Možete promeniti korisničko ime tek za ${30 - daysSinceLastChange} dana` 
            });
          }
        }

        // Check if username is already taken
        const existingUser = await storage.getUserByUsername(username);
        if (existingUser && existingUser.id !== userId) {
          return res.status(400).json({ error: "Korisničko ime je već zauzeto" });
        }
      }

      // Check if email is already taken
      if (email && email !== req.jwtUser!.email.toLowerCase()) {
        const existingUser = await storage.getUserByEmail(email);
        if (existingUser && existingUser.id !== userId) {
          return res.status(400).json({ error: "Email adresa je već zauzeta" });
        }
      }

      // Update profile
      await storage.updateUserProfile(userId, { username, email });
      
      // Return updated user (sanitized)
      const updatedUser = await storage.getUser(userId);
      if (!updatedUser) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }
      res.json(sanitizeUser(updatedUser));
    } catch (error: any) {
      console.error("Update profile error:", error);
      res.status(500).json({ error: error.message || "Greška na serveru" });
    }
  });

  // Change password
  app.post("/api/user/password-code", requireVerifiedEmail, passwordCodeLimiter, async (req, res) => {
    try {
      const user = await storage.getUser(req.jwtUser!.id);
      if (!user) return res.status(404).json({ error: "Korisnik nije pronađen" });
      const code = String(randomInt(100000, 1000000));
      await storage.setPasswordResetToken(user.id, code);
      await sendEmail({ to: user.email, subject: "Kod za lozinku - Studio LeFlow", html: passwordResetEmail(code) });
      res.json({ success: true });
    } catch (error) {
      console.error("[Settings] password code failed", error);
      res.status(500).json({ error: "Kod trenutno ne može da se pošalje. Pokušajte ponovo." });
    }
  });

  app.put("/api/user/change-password", requireVerifiedEmail, changePasswordLimiter, async (req, res) => {
    try {
      const { currentPassword, newPassword, code } = req.body ?? {};
      const userId = req.jwtUser!.id;

      if ((!currentPassword && !code) || !newPassword || typeof newPassword !== "string") {
        return res.status(400).json({ error: code === undefined ? "Trenutna i nova lozinka su obavezne" : "Kod i nova lozinka su obavezni" });
      }

      if (newPassword.length < 8) {
        return res.status(400).json({ error: "Nova lozinka mora imati najmanje 8 karaktera" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }

      if (code) {
        // Code emailed by /api/user/password-code (15 min, single use)
        if (!(await storage.verifyPasswordResetToken(userId, String(code).trim()))) {
          return res.status(400).json({ error: "Kod nije tačan ili je istekao" });
        }
        await storage.clearPasswordResetToken(userId);
      } else if (!(await comparePasswords(currentPassword, user.password))) {
        return res.status(400).json({ error: "Trenutna lozinka nije tačna" });
      }

      // Hash new password
      const hashedPassword = await hashPassword(newPassword);
      
      // Update password
      await storage.updateUserPassword(userId, hashedPassword);
      
      res.json({ message: "Lozinka je uspešno promenjena" });
    } catch (error: any) {
      console.error("Change password error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Update user avatar
  app.put("/api/user/avatar", async (req, res) => {
    try {
      const { avatarUrl } = req.body;
      const userId = req.jwtUser?.id;

      if (!userId) {
        return res.status(401).json({ error: "Neautorizovan pristup" });
      }

      if (!avatarUrl || typeof avatarUrl !== 'string') {
        return res.status(400).json({ error: "Avatar URL je obavezan" });
      }

      // Update avatar
      await storage.updateUserAvatar(userId, avatarUrl);
      
      // Return updated user (sanitized)
      const updatedUser = await storage.getUser(userId);
      if (!updatedUser) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }
      res.json(sanitizeUser(updatedUser));
    } catch (error: any) {
      console.error("Update avatar error:", error);
      res.status(500).json({ error: error.message || "Greška na serveru" });
    }
  });

  // Remove user avatar
  app.delete("/api/user/avatar", async (req, res) => {
    try {
      const userId = req.jwtUser?.id;

      if (!userId) {
        return res.status(401).json({ error: "Neautorizovan pristup" });
      }

      // Remove avatar by setting it to null
      await storage.updateUserAvatar(userId, null);
      
      // Return updated user (sanitized)
      const updatedUser = await storage.getUser(userId);
      if (!updatedUser) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }
      res.json(sanitizeUser(updatedUser));
    } catch (error: any) {
      console.error("Remove avatar error:", error);
      res.status(500).json({ error: error.message || "Greška na serveru" });
    }
  });

  // Get giveaway settings
  app.get("/api/giveaway/settings", async (_req, res) => {
    try {
      const settings = await storage.getGiveawaySettings();
      res.json(settings);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Monthly challenge (theme + prize + deadline on top of the giveaway).
  // Stored as plain settings rows; empty theme = no active challenge.
  async function getMonthlyChallenge() {
    const [theme, description, prize, deadline, giveaway] = await Promise.all([
      storage.getSetting("challenge_theme"),
      storage.getSetting("challenge_description"),
      storage.getSetting("challenge_prize"),
      storage.getSetting("challenge_deadline"),
      storage.getGiveawaySettings(),
    ]);
    if (!theme?.value) return null;
    return {
      theme: theme.value,
      description: description?.value || "",
      prize: prize?.value || "",
      deadline: deadline?.value || "",
      isActive: !!giveaway?.isActive,
    };
  }

  app.get("/api/challenge", async (_req, res) => {
    try {
      res.json(await getMonthlyChallenge());
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.put("/api/admin/challenge", requireRole("producer"), async (req, res) => {
    try {
      const schema = z.object({
        theme: z.string().trim().max(120),
        description: z.string().trim().max(500).default(""),
        prize: z.string().trim().max(160).default(""),
        deadline: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Rok mora biti datum"),
      });
      const data = schema.parse(req.body);
      const previous = await storage.getSetting("challenge_theme");
      await Promise.all([
        storage.setSetting("challenge_theme", data.theme),
        storage.setSetting("challenge_description", data.description),
        storage.setSetting("challenge_prize", data.prize),
        storage.setSetting("challenge_deadline", data.deadline),
      ]);
      res.json({ success: true });
      if (data.theme && data.theme !== previous?.value) {
        sendPushToAll({ title: "Novi izazov meseca", body: data.theme, url: "/giveaway", tag: "challenge", category: "challenge" });
      }
    } catch (error: any) {
      if (error.name === "ZodError") return res.status(400).json({ error: error.errors[0]?.message ?? "Nevažeći podaci" });
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get all projects
  app.get("/api/giveaway/projects", async (_req, res) => {
    try {
      const projects = await storage.getAllProjects();
      res.json(projects);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/giveaway/projects", requireVerifiedEmail, async (req, res) => {
    // SECURITY: Enforce terms acceptance on server side
    if (!req.jwtUser!.termsAccepted) {
      return res.status(403).json({ error: "Morate prihvatiti pravila pre učešća u giveaway-u" });
    }

    try {
      if (!req.body.mp3Url) {
        return res.status(400).json({ error: "MP3 URL je obavezan" });
      }

      const userId = req.jwtUser!.id;

      // Prevent race condition: block concurrent uploads from same user
      if (giveawayUploadLocks.has(userId)) {
        return res.status(429).json({ error: "Vaš upload je već u toku. Sačekajte." });
      }
      giveawayUploadLocks.add(userId);

      try {
      // Check if user has already uploaded this month
      const currentMonth = new Date().toISOString().substring(0, 7);
      const userProjects = await storage.getUserProjectsForMonth(userId, currentMonth);

      const monthlyLimit = perksFor(req.jwtUser!.rank).giveawayUploads;
      if (userProjects.length >= monthlyLimit) {
        giveawayUploadLocks.delete(userId);
        return res.status(400).json({ error: monthlyLimit === 1
          ? "Već ste uploadovali projekat ovog meseca. Sa vašim rangom možete uploadovati 1 projekat mesečno."
          : `Iskoristili ste svih ${monthlyLimit} uploada ovog meseca.` });
      }
      
      // Parse and validate project data from request body
      const { insertProjectSchema } = await import("@shared/schema");
      const validatedData = insertProjectSchema.parse({
        title: req.body.title,
        description: req.body.description || '',
        genre: req.body.genre,
        mp3Url: req.body.mp3Url,
      });
      
      const project = await storage.createProject({
        ...validatedData,
        userId,
        currentMonth,
      });
      
      // Notify user about successful upload
      notifyUser(
        req.jwtUser!.id,
        "Projekat je uploadovan",
        `Vaš projekat "${project.title}" je uspešno poslat. Sada možete glasati za druge projekte.`
      );
      
      // Notify all admins about new project submission
      const admins = await storage.getAdminUsers();
      admins.forEach(admin => {
        notifyUser(
          admin.id,
          "Novi projekat uploadovan",
          `${req.jwtUser!.username} je uploadovao projekat "${project.title}"`
        );
      });
      
      res.status(201).json(project);
      } finally {
        giveawayUploadLocks.delete(userId);
      }
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        console.error("Project upload error:", error);
        res.status(500).json({ error: error.message || "Greška na serveru" });
      }
    }
  });

  // Vote on a project (toggle functionality - add or remove vote)
  app.post("/api/giveaway/vote", requireVerifiedEmail, async (req, res) => {
    // SECURITY: Enforce terms acceptance on server side
    if (!req.jwtUser!.termsAccepted) {
      return res.status(403).json({ error: "Morate prihvatiti pravila pre glasanja" });
    }
    
    try {
      const { projectId } = req.body;
      
      if (!projectId || typeof projectId !== "number") {
        return res.status(400).json({ error: "ID projekta je obavezan" });
      }
      
      // SECURITY: Get IP address
      const ipAddress = req.socket.remoteAddress || 'unknown';
      
      // Check if user already voted - if yes, remove vote (toggle off)
      const userAlreadyVoted = await storage.hasUserVoted(req.jwtUser!.id, projectId);
      
      if (userAlreadyVoted) {
        // Remove vote (toggle off)
        await storage.deleteVote(req.jwtUser!.id, projectId);
        return res.json({ action: 'removed' });
      } else {
        // Check if a DIFFERENT user from this IP has voted
        // This prevents multiple accounts from same IP, but allows same user to toggle
        const votes = await storage.getProjectVotes(projectId);
        const ipVoteByDifferentUser = votes.find(
          vote => vote.ipAddress === ipAddress && vote.userId !== req.jwtUser!.id
        );
        
        if (ipVoteByDifferentUser) {
          return res.status(400).json({ error: "Sa ove IP adrese je već glasano za ovaj projekat (drugi korisnik)" });
        }
        
        // Add vote (toggle on)
        await storage.createVote({
          userId: req.jwtUser!.id,
          projectId,
          ipAddress,
        });
        return res.json({ action: 'added' });
      }
    } catch (error: any) {
      console.error("Vote toggle error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get comments for a project
  app.get("/api/giveaway/projects/:id/comments", async (req, res) => {
    try {
      const projectId = parseInt(req.params.id);
      if (isNaN(projectId)) {
        return res.status(400).json({ error: "Nevažeći ID projekta" });
      }
      
      const comments = await storage.getProjectComments(projectId);
      res.json(comments);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Add a comment to a project
  app.post("/api/giveaway/comments", requireVerifiedEmail, async (req, res) => {
    // SECURITY: Enforce terms acceptance on server side
    if (!req.jwtUser!.termsAccepted) {
      return res.status(403).json({ error: "Morate prihvatiti pravila pre komentarisanja" });
    }
    
    try {
      const { insertCommentSchema } = await import("@shared/schema");
      const validatedData = insertCommentSchema.parse(req.body);
      
      const comment = await storage.createComment({
        ...validatedData,
        userId: req.jwtUser!.id,
      });
      
      res.status(201).json(comment);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // ==================== ADMIN API ROUTES ====================
  
  // Get dashboard statistics
  app.get("/api/admin/stats", requireAdmin, async (_req, res) => {
    try {
      const stats = await storage.getAdminStats();
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get all users
  app.get("/api/admin/users", requireRole("producer"), async (_req, res) => {
    try {
      const allUsers = await storage.getAllUsers();
      res.json(allUsers.map(({ password, adminLoginToken, adminLoginExpiry, phoneHash, ...safe }: any) => safe));
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Search users for admin (used in dropdowns/assignments)
  app.get("/api/admin/users/search", requireRole("producer"), async (req, res) => {
    try {
      const query = req.query.q as string;
      const limit = parseInt(req.query.limit as string) || 20;

      if (!query || query.trim().length === 0) {
        return res.json({ users: [] });
      }

      const users = await storage.adminSearchUsers(query.trim(), limit);
      res.json({ users });
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Ban/unban/delete are open to producers, but only Super Admin may act on
  // staff accounts (admin/producer/editor/marketing) - otherwise a producer
  // could ban or delete the Super Admin and lock them out of their own panel.
  // Returns an error message to send with 403/404, or null if allowed.
  async function checkCanModerateUser(actorRole: string, targetId: number): Promise<{ status: number; error: string } | null> {
    const target = await storage.getUser(targetId);
    if (!target) return { status: 404, error: "Korisnik nije pronađen" };
    if (actorRole !== "admin" && target.role !== "user") {
      return { status: 403, error: "Samo glavni administrator može da menja naloge članova tima" };
    }
    return null;
  }

  // Ban a user
  app.post("/api/admin/users/:id/ban", requireRole("producer"), async (req, res) => {
    try {
      const userId = parseInt(req.params.id);
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      if (userId === req.jwtUser!.id) {
        return res.status(400).json({ error: "Ne možete banovati sami sebe" });
      }
      const denied = await checkCanModerateUser(req.jwtUser!.role, userId);
      if (denied) return res.status(denied.status).json({ error: denied.error });

      await storage.banUser(userId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Unban a user
  app.post("/api/admin/users/:id/unban", requireRole("producer"), async (req, res) => {
    try {
      const userId = parseInt(req.params.id);
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      const denied = await checkCanModerateUser(req.jwtUser!.role, userId);
      if (denied) return res.status(denied.status).json({ error: denied.error });

      await storage.unbanUser(userId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Delete a user
  app.delete("/api/admin/users/:id", requireRole("producer"), async (req, res) => {
    try {
      const userId = parseInt(req.params.id);
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      
      // Don't allow deleting yourself
      if (userId === req.jwtUser!.id) {
        return res.status(400).json({ error: "Ne možete obrisati sami sebe" });
      }
      const denied = await checkCanModerateUser(req.jwtUser!.role, userId);
      if (denied) return res.status(denied.status).json({ error: denied.error });

      await storage.deleteUser(userId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Toggle admin role
  app.post("/api/admin/users/:id/toggle-admin", requireAdmin, async (req, res) => {
    try {
      const userId = parseInt(req.params.id);
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      
      // Don't allow removing your own admin role
      if (userId === req.jwtUser!.id) {
        return res.status(400).json({ error: "Ne možete ukloniti sebi admin privilegije" });
      }
      
      await storage.toggleAdminRole(userId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Assign a restricted admin-panel staff role (producer/editor/marketing), or revoke back to plain user.
  // Granting "admin" itself stays on the separate toggle-admin route above. Super-admin only: assigning
  // panel access is a privilege decision, not a day-to-day action any of the restricted roles should make.
  app.patch("/api/admin/users/:id/staff-role", requireAdmin, async (req, res) => {
    try {
      const userId = parseInt(req.params.id, 10);
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      const { role } = req.body;
      if (!["user", "producer", "editor", "marketing"].includes(role)) {
        return res.status(400).json({ error: "Nevažeća uloga" });
      }
      if (userId === req.jwtUser!.id) {
        return res.status(400).json({ error: "Ne možete promeniti sopstvenu ulogu" });
      }
      await storage.updateUserRole(userId, role);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Update user rank (user, vip, legend, admin)
  app.patch("/api/users/:userId/rank", requireRole("producer"), async (req, res) => {
    try {
      const userId = parseInt(req.params.userId);
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      
      // Validate rank
      // "auto" = hand the user back to the earned-rank system: unlock and set
      // whatever their points earn right now (may be lower than before).
      const rankSchema = z.object({ 
        rank: z.enum(['user', 'vip', 'legend', 'admin', 'auto']) 
      });
      const parsed = rankSchema.parse(req.body);
      
      // Get user to notify them
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }

      const validated = parsed.rank === "auto"
        ? { rank: rankForPoints(await getActivityPoints(userId)) as 'user' | 'vip' | 'legend' }
        : { rank: parsed.rank };

      // Update rank; a manual pick locks it from the hourly auto-upgrade job
      await storage.updateUserRank(userId, validated.rank);
      await storage.setRankLocked(userId, parsed.rank !== "auto");
      
      // Notify user about rank change
      const rankNames: Record<string, string> = {
        user: 'Korisnik',
        vip: 'VIP',
        legend: 'Legenda',
        admin: 'Administrator'
      };
      notifyUser(
        userId,
        "Rank ažuriran",
        `Vaš rank je promenjen na: ${rankNames[validated.rank]}`
      );
      
      res.json({ success: true, message: "Rank uspešno ažuriran" });
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      }
      console.error("Error updating user rank:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get all projects (approved and pending) for admin
  app.get("/api/admin/all-projects", requireRole("producer"), async (_req, res) => {
    try {
      const projects = await storage.getAllProjectsForAdmin();
      res.json(projects);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get pending (unapproved) projects
  app.get("/api/admin/pending-projects", requireRole("producer"), async (_req, res) => {
    try {
      const projects = await storage.getPendingProjects();
      res.json(projects);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Approve a project
  app.post("/api/admin/projects/:id/approve", requireRole("producer"), async (req, res) => {
    try {
      const projectId = parseInt(req.params.id);
      if (isNaN(projectId)) {
        return res.status(400).json({ error: "Nevažeći ID projekta" });
      }
      
      await storage.approveProject(projectId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Delete a project
  app.delete("/api/admin/projects/:id", requireRole("producer"), async (req, res) => {
    try {
      const projectId = parseInt(req.params.id);
      if (isNaN(projectId)) {
        return res.status(400).json({ error: "Nevažeći ID projekta" });
      }
      
      await storage.deleteProject(projectId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Get all comments
  app.get("/api/admin/comments", requireRole("producer"), async (_req, res) => {
    try {
      const comments = await storage.getAllComments();
      res.json(comments);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Delete a comment
  app.delete("/api/admin/comments/:id", requireRole("producer"), async (req, res) => {
    try {
      const commentId = parseInt(req.params.id);
      if (isNaN(commentId)) {
        return res.status(400).json({ error: "Nevažeći ID komentara" });
      }
      
      await storage.deleteComment(commentId);
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Toggle giveaway active status
  app.post("/api/admin/giveaway/toggle", requireRole("producer"), async (req, res) => {
    try {
      const { isActive } = req.body;
      
      if (typeof isActive !== 'boolean') {
        return res.status(400).json({ error: "isActive mora biti boolean" });
      }
      
      await storage.setSetting('giveaway_active', isActive.toString());
      res.sendStatus(200);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ==================== CMS API ROUTES ====================

  // GET /api/cms/content?page=home - PUBLIC (for Home/Team pages to read content)
  app.get("/api/cms/content", async (req, res) => {
    try {
      const page = req.query.page as string | undefined;
      const content = await storage.listCmsContent(page);
      res.json(content);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/cms/content - batch upsert multiple content entries
  app.post("/api/cms/content", requireAdmin, async (req, res) => {
    try {
      const schema = z.array(insertCmsContentSchema);
      const validated = schema.parse(req.body);
      
      const results = [];
      for (const item of validated) {
        const result = await storage.upsertCmsContent(item);
        results.push(result);
      }
      res.json(results);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // PUT /api/cms/content/single - update single content item
  app.put("/api/cms/content/single", requireAdmin, async (req, res) => {
    try {
      const validated = insertCmsContentSchema.parse(req.body);
      const result = await storage.upsertCmsContent(validated);
      res.json(result);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // DELETE /api/cms/team-member/:memberIndex - delete team member
  app.delete("/api/cms/team-member/:memberIndex", requireAdmin, async (req, res) => {
    try {
      const memberIndex = parseInt(req.params.memberIndex);
      if (isNaN(memberIndex)) {
        return res.status(400).json({ error: "Nevažeći member index" });
      }

      // Delete all entries for this team member
      await storage.deleteCmsContentByPattern("team", "members", `member_${memberIndex}_`);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting team member:", error);
      res.status(500).json({ error: "Greška pri brisanju člana tima" });
    }
  });

  // GET /api/cms/media?page=home - PUBLIC (for frontend to read media paths)
  app.get("/api/cms/media", async (req, res) => {
    try {
      const page = req.query.page as string | undefined;
      const media = await storage.listCmsMedia(page);
      res.json(media);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/cms/media - upload image and save to database
  app.post("/api/cms/media", requireAdmin, multerUpload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "Fajl nije priložen" });
      }

      if (!(await verifyUploadedImageOrReject(req.file.path, res))) return;

      // Validacija metadata iz req.body
      const metadata = insertCmsMediaSchema.omit({ filePath: true }).parse({
        page: req.body.page,
        section: req.body.section,
        assetKey: req.body.assetKey,
      });

      // Create CMS directory if doesn't exist
      const cmsDir = path.join(process.cwd(), "attached_assets", "cms", metadata.page);
      await fs.promises.mkdir(cmsDir, { recursive: true });

      // Generate filename: page-section-assetKey-timestamp.ext
      const ext = path.extname(req.file.originalname);
      const filename = `${metadata.page}-${metadata.section}-${metadata.assetKey}-${Date.now()}${ext}`;
      const filePath = `attached_assets/cms/${metadata.page}/${filename}`;
      const fullPath = path.join(process.cwd(), filePath);

      // Move uploaded file to CMS directory
      await fs.promises.rename(req.file.path, fullPath);

      // Save to database
      const mediaEntry = await storage.upsertCmsMedia({
        ...metadata,
        filePath,
      });

      res.json(mediaEntry);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // DELETE /api/cms/media/:id
  app.delete("/api/cms/media/:id", requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }
      await storage.deleteCmsMedia(id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ============================================================================
  // VIDEO SPOTS API ROUTES
  // ============================================================================

  // GET /api/video-spots - PUBLIC (get all video spots ordered)
  app.get("/api/video-spots", async (_req, res) => {
    try {
      const spots = await storage.getVideoSpots();
      res.json(spots);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/video-spots - ADMIN (create new video spot)
  app.post("/api/video-spots", requireAdmin, async (req, res) => {
    try {
      const validated = insertVideoSpotSchema.parse(req.body);
      const newSpot = await storage.createVideoSpot(validated);
      res.json(newSpot);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // PUT /api/video-spots/:id - ADMIN (update video spot)
  app.put("/api/video-spots/:id", requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }
      const validated = insertVideoSpotSchema.parse(req.body);
      const updated = await storage.updateVideoSpot(id, validated);
      res.json(updated);
    } catch (error: any) {
      if (error.name === "ZodError") {
        res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      } else {
        res.status(500).json({ error: "Greška na serveru" });
      }
    }
  });

  // DELETE /api/video-spots/:id - ADMIN (delete video spot)
  app.delete("/api/video-spots/:id", requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }
      await storage.deleteVideoSpot(id);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // PUT /api/video-spots/:id/order - ADMIN (update spot order)
  app.put("/api/video-spots/:id/order", requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      const { order } = req.body;
      if (isNaN(id) || typeof order !== 'number') {
        return res.status(400).json({ error: "Nevažeći parametri" });
      }
      const updated = await storage.updateVideoSpotOrder(id, order);
      res.json(updated);
    } catch (error) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ============================================================================
  // USER SONGS ENDPOINTS (User-submitted YouTube songs with 36h rate limit)
  // ============================================================================

  // POST /api/user-songs - PROTECTED (create new user song with rate limiting)
  app.post("/api/user-songs", requireVerifiedEmail, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      
      // 1. Validate input
      const validated = insertUserSongSchema.parse(req.body);
      
      // 2. Check 36-hour rate limit
      const lastSubmissionTime = await storage.getUserLastSongSubmissionTime(userId);
      if (lastSubmissionTime) {
        const hoursSinceLastSubmission = (Date.now() - lastSubmissionTime.getTime()) / (1000 * 60 * 60);
        if (hoursSinceLastSubmission < 36) {
          const hoursRemaining = Math.ceil(36 - hoursSinceLastSubmission);
          return res.status(429).json({ 
            error: `Možete postaviti novu pesmu za ${hoursRemaining} ${hoursRemaining === 1 ? 'sat' : hoursRemaining < 5 ? 'sata' : 'sati'}`,
            hoursRemaining 
          });
        }
      }
      
      // 3. Create song (duplicate URL check is handled by DB unique constraint)
      const newSong = await storage.createUserSong({
        userId,
        songTitle: validated.songTitle,
        artistName: validated.artistName,
        youtubeUrl: validated.youtubeUrl,
      });
      
      // Notify all admins about new song submission
      const admins = await storage.getAdminUsers();
      admins.forEach(admin => {
        notifyUser(
          admin.id,
          "Nova pesma za odobrenje",
          `${req.jwtUser!.username} je poslao pesmu "${newSong.songTitle}" - ${newSong.artistName}`
        );
      });
      
      res.json(newSong);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      }
      // Check for duplicate YouTube URL error
      if (error.message?.includes('duplicate') || error.code === '23505') {
        return res.status(409).json({ error: "Ova pesma je već postavljena" });
      }
      console.error("Error creating user song:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // GET /api/user-songs - PROTECTED (get current user's songs)
  app.get("/api/user-songs", requireVerifiedEmail, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      const songs = await storage.getUserSongs(userId);
      res.json(songs);
    } catch (error) {
      console.error("Error fetching user songs:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // GET /api/user-songs/all - ADMIN (get all user songs with usernames)
  app.get("/api/user-songs/all", requireRole("producer"), async (req, res) => {
    try {
      const songs = await storage.getAllUserSongs();
      res.json(songs);
    } catch (error) {
      console.error("Error fetching all user songs:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // DELETE /api/user-songs/:id - PROTECTED (delete own song)
  app.delete("/api/user-songs/:id", requireVerifiedEmail, async (req, res) => {
    try {
      const songId = parseInt(req.params.id);
      const userId = req.jwtUser!.id;
      const isAdmin = req.jwtUser!.role === 'admin';
      
      if (isNaN(songId)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }
      
      // Verify ownership before deletion (admins can delete any)
      if (!isAdmin) {
        const song = await storage.getUserSongById(songId);
        if (!song) {
          return res.status(404).json({ error: "Pesma nije pronađena" });
        }
        if (song.userId !== userId) {
          return res.status(403).json({ error: "Nemate dozvolu da obrišete ovu pesmu" });
        }
      }
      
      await storage.deleteUserSong(songId);
      res.json({ success: true });
    } catch (error) {
      console.error("Error deleting user song:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/user-songs/:id/approve - ADMIN (approve a song)
  app.post("/api/user-songs/:id/approve", requireRole("producer"), async (req, res) => {
    try {
      const songId = parseInt(req.params.id);
      
      if (isNaN(songId)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }
      
      // Get song details to notify the user
      const song = await storage.getUserSongById(songId);
      if (!song) {
        return res.status(404).json({ error: "Pesma nije pronađena" });
      }
      
      await storage.approveUserSong(songId);
      
      // Notify the user that their song was approved
      notifyUser(
        song.userId, 
        "Pesma je odobrena",
        `Vaša pesma "${song.songTitle}" je odobrena i sada je vidljiva svima.`
      );
      
      res.json({ success: true });
    } catch (error) {
      console.error("Error approving user song:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // GET /api/user-songs/public - PUBLIC (get all approved songs with voting info)
  app.get("/api/user-songs/public", async (req, res) => {
    try {
      const userId = req.jwtUser?.id;
      const songs = await storage.getApprovedUserSongs(userId);
      res.json(songs);
    } catch (error) {
      console.error("Error fetching public user songs:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/user-songs/:id/vote - PROTECTED (toggle vote for a song)
  app.post("/api/user-songs/:id/vote", requireVerifiedEmail, async (req, res) => {
    try {
      const songId = parseInt(req.params.id);
      const userId = req.jwtUser!.id;
      
      if (isNaN(songId)) {
        return res.status(400).json({ error: "Nevažeći ID" });
      }
      
      const result = await storage.toggleUserSongVote(userId, songId);
      res.json(result);
    } catch (error) {
      console.error("Error toggling song vote:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ============================================================================
  // COMMUNITY CHAT ENDPOINTS
  // ============================================================================

  // GET /api/community-chat - Get community messages
  app.get("/api/community-chat", requireNotBanned, async (req, res) => {
    try {
      const limit = Math.min(Math.max(parseInt(req.query.limit as string) || 100, 1), 100);
      const messages = await storage.getCommunityMessages(limit);
      res.json(messages);
    } catch (error) {
      console.error("Error fetching community messages:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/community-chat - Send a community message
  app.post("/api/community-chat", requireVerifiedEmail, async (req, res) => {
    try {
      // Rate limit check using storage (persisted check)
      const canSend = await storage.canUserSendMessage(req.jwtUser!.id);
      if (!canSend) {
        return res.status(429).json({ 
          error: "Možete slati poruke samo jednom na 10 sekundi", 
          retryAfterSeconds: 10 
        });
      }

      // Validate message
      const validated = insertCommunityMessageSchema.parse(req.body);
      
      // Create message
      const createdMessage = await storage.createCommunityMessage(req.jwtUser!.id, validated.message);
      
      // Fetch enriched message data with username, rank, avatarUrl
      const messages = await storage.getCommunityMessages(1);
      const enrichedMessage = messages.find(m => m.id === createdMessage.id);
      
      if (!enrichedMessage) {
        throw new Error("Failed to fetch enriched message data");
      }
      
      // Broadcast to all online users
      const onlineUsers = getOnlineUsersSnapshot();
      if (wsHelpers.broadcastToUser) {
        onlineUsers.forEach(userId => {
          wsHelpers.broadcastToUser!(userId, {
            type: "community-chat:new",
            message: enrichedMessage
          });
        });
      }
      
      res.json(enrichedMessage);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      }
      if (error.message?.includes("10 sekundi")) {
        return res.status(429).json({ 
          error: error.message, 
          retryAfterSeconds: 10 
        });
      }
      console.error("Error creating community message:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // DELETE /api/community-chat/clear - Clear all community messages (ADMIN only)
  // NOTE: This route MUST come BEFORE /:id to avoid "clear" being matched as an ID
  app.delete("/api/community-chat/clear", requireRole("producer"), async (req, res) => {
    try {
      await storage.clearAllCommunityMessages();
      
      // Broadcast clear to all online users
      const onlineUsers = getOnlineUsersSnapshot();
      if (wsHelpers.broadcastToUser) {
        onlineUsers.forEach(userId => {
          wsHelpers.broadcastToUser!(userId, {
            type: "community-chat:clear"
          });
        });
      }
      
      res.json({ success: true, message: "Sve poruke su obrisane" });
    } catch (error) {
      console.error("Error clearing community messages:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // DELETE /api/community-chat/:id - Delete a community message
  app.delete("/api/community-chat/:id", requireNotBanned, async (req, res) => {
    try {
      const messageId = parseInt(req.params.id);
      
      if (isNaN(messageId)) {
        return res.status(400).json({ error: "Nevažeći ID poruke" });
      }
      
      const success = await storage.deleteCommunityMessage(messageId, req.jwtUser!.id);
      
      if (!success) {
        return res.status(403).json({ error: "Nemate dozvolu da obrišete ovu poruku" });
      }
      
      // Broadcast deletion to all online users
      const onlineUsers = getOnlineUsersSnapshot();
      if (wsHelpers.broadcastToUser) {
        onlineUsers.forEach(userId => {
          wsHelpers.broadcastToUser!(userId, {
            type: "community-chat:delete",
            payload: { id: messageId }
          });
        });
      }
      
      res.status(204).end();
    } catch (error) {
      console.error("Error deleting community message:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ============================================================================
  // SITE ANNOUNCEMENT ENDPOINTS
  // ============================================================================

  // GET /api/announcement - Get site announcement (PUBLIC)
  app.get("/api/announcement", async (req, res) => {
    try {
      const announcement = await storage.getSiteAnnouncement();
      res.json(announcement);
    } catch (error) {
      console.error("Error fetching site announcement:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // PATCH /api/announcement - Update site announcement (ADMIN only)
  app.patch("/api/announcement", requireAdmin, async (req, res) => {
    try {
      const validated = insertSiteAnnouncementSchema.parse(req.body);
      const updated = await storage.upsertSiteAnnouncement(validated);
      res.json(updated);
    } catch (error: any) {
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Validacija nije uspela", details: error.errors });
      }
      console.error("Error updating site announcement:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ==================== CALENDAR API ROUTES ====================

  // GET /api/admin/calendar?year=2026&month=6
  app.get("/api/admin/calendar", requireRole("producer"), async (req, res) => {
    try {
      const year = parseInt(req.query.year as string) || new Date().getFullYear();
      const month = parseInt(req.query.month as string) || new Date().getMonth() + 1;
      if (month < 1 || month > 12) return res.status(400).json({ error: "Neispravan mesec" });
      const days = await storage.getCalendarMonth(year, month);
      res.json(days);
    } catch (error) {
      console.error("Calendar fetch error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // PUT /api/admin/calendar/:date
  app.put("/api/admin/calendar/:date", requireRole("producer"), async (req, res) => {
    try {
      const { date } = req.params;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return res.status(400).json({ error: "Neispravan format datuma" });
      const { status, note } = req.body;
      const validStatuses = ["green", "red", "yellow", "blue", null, ""];
      if (!validStatuses.includes(status ?? null)) return res.status(400).json({ error: "Neispravani status" });
      const day = await storage.upsertCalendarDay(date, status || null, note || null, req.jwtUser!.id);
      res.json(day);
    } catch (error) {
      console.error("Calendar update error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ===== WEB PUSH =====
  app.get("/api/push/public-key", (_req, res) => {
    const key = getVapidPublicKey();
    if (!key) return res.status(503).json({ error: "Obaveštenja trenutno nisu dostupna" });
    res.json({ key });
  });

  app.get("/api/push/status", requireNotBanned, async (req, res) => {
    try {
      res.json({ subscribed: await hasSubscription(req.jwtUser!.id) });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/push/subscribe", requireNotBanned, async (req, res) => {
    try {
      const sub = req.body?.subscription;
      if (!sub || typeof sub.endpoint !== "string" || !/^https:\/\//.test(sub.endpoint) || sub.endpoint.length > 1000
          || typeof sub.keys?.p256dh !== "string" || typeof sub.keys?.auth !== "string") {
        return res.status(400).json({ error: "Nevažeća pretplata" });
      }
      await saveSubscription(req.jwtUser!.id, sub);
      res.json({ success: true });
      sendPushToUser(req.jwtUser!.id, { title: "Obaveštenja su uključena", body: "Javićemo ti za igru, tvoje poruke i status tvoje pesme. Šta dobijaš, biraš u Podešavanjima.", url: "/", tag: "push-welcome" });
    } catch (e) {
      console.error("[Push] subscribe error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/push/unsubscribe", requireNotBanned, async (req, res) => {
    try {
      if (typeof req.body?.endpoint !== "string") return res.status(400).json({ error: "Nevažeći zahtev" });
      await removeSubscription(req.body.endpoint, req.jwtUser!.id);
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ===== MESSAGING ENDPOINTS =====
  
  // Lookup by username - MUST BE BEFORE /api/users/:id
  app.get("/api/users/by-username/:username", requireNotBanned, async (req, res) => {
    try {
      const { username } = req.params;
      const user = await storage.getUserByUsername(username);
      if (!user) return res.status(404).json({ error: "Korisnik nije pronađen" });
      res.json({ id: user.id, username: user.username, avatarUrl: user.avatarUrl, avatarFrameUntil: user.avatarFrameUntil, createdAt: user.createdAt });
    } catch (e) {
      console.error("[Users] by-username error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Search users (verified users only) - MUST BE BEFORE /api/users/:id
  registerLiveRoutes(app, { requireVerifiedEmail, requireAdmin });

  // MixPrep sandbox (outside developer): its own router, only the SDK as a door into the site
  const mixprepRouter = createRouter();
  registerMixprep(mixprepRouter, createMixprepSdk({ requireVerifiedEmail, requireAdmin }));
  app.use("/api/mixprep", mixprepRouter);

  // MixPrep licence (site-owned, Super Admin only) - the SDK's license() reads it
  app.patch("/api/admin/users/:id/mixprep-license", requireAdmin, async (req, res) => {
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
      if (!(await storage.getUser(userId))) return res.status(404).json({ error: "Korisnik nije pronađen." });
      await storage.setMixprepLicense(userId, until);
      res.json({ mixprepLicenseUntil: until ? until.toISOString() : null });
    } catch (err) {
      console.error("[MixPrep] set licence failed", err);
      res.status(500).json({ error: "Greška na serveru." });
    }
  });

  app.get("/api/users/search", requireVerifiedEmail, async (req, res) => {
    try {
      const { q } = req.query;
      
      if (!q || typeof q !== 'string' || q.trim().length < 2) {
        return res.status(400).json({ error: "Query mora imati najmanje 2 karaktera" });
      }
      
      const results = await storage.searchUsers(q.trim(), req.jwtUser!.id);
      res.json(results);
    } catch (error: any) {
      console.error("[MESSAGING] User search error:", error);
      res.status(500).json({ error: "Greška pri pretrazi korisnika" });
    }
  });
  
  // Get user by ID (verified users only)
  app.get("/api/users/:id", requireVerifiedEmail, async (req, res) => {
    try {
      const userId = parseInt(req.params.id);
      
      if (isNaN(userId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.status(404).json({ error: "Korisnik nije pronađen" });
      }
      
      // Only expose public profile fields - never email to other users.
      // Blocked either way: no online status / last seen.
      const block = await storage.getBlockState(req.jwtUser!.id, userId);
      const hidePresence = block.blockedByMe || block.blockedMe;
      res.json({
        id: user.id,
        username: user.username,
        avatarUrl: user.avatarUrl,
        lastSeen: hidePresence ? null : user.lastSeen,
        online: hidePresence ? false : getOnlineUsersSnapshot().includes(userId),
        role: user.role,
        emailVerified: user.emailVerified,
        blockedByMe: block.blockedByMe,
        blockedMe: block.blockedMe,
      });
    } catch (error: any) {
      console.error("[MESSAGING] Get user error:", error);
      res.status(500).json({ error: "Greška pri učitavanju korisnika" });
    }
  });

  // ── Block / report ──
  app.post("/api/users/:id/block", requireVerifiedEmail, async (req, res) => {
    const other = parseInt(req.params.id);
    if (isNaN(other) || other === req.jwtUser!.id) return res.status(400).json({ error: "Nevažeći korisnik" });
    try {
      await storage.blockUser(req.jwtUser!.id, other);
      res.json({ success: true });
    } catch (e) {
      console.error("[MESSAGING] Block error:", e);
      res.status(500).json({ error: "Blokiranje nije uspelo" });
    }
  });

  app.delete("/api/users/:id/block", requireVerifiedEmail, async (req, res) => {
    const other = parseInt(req.params.id);
    if (isNaN(other)) return res.status(400).json({ error: "Nevažeći korisnik" });
    try {
      await storage.unblockUser(req.jwtUser!.id, other);
      res.json({ success: true });
    } catch (e) {
      console.error("[MESSAGING] Unblock error:", e);
      res.status(500).json({ error: "Odblokiranje nije uspelo" });
    }
  });

  app.post("/api/users/:id/report", requireVerifiedEmail, reportRateLimiter, async (req, res) => {
    const other = parseInt(String(req.params.id));
    if (isNaN(other) || other === req.jwtUser!.id) return res.status(400).json({ error: "Nevažeći korisnik" });
    const reason = String(req.body?.reason ?? "");
    if (!["harassment", "spam", "inappropriate", "scam", "other"].includes(reason)) return res.status(400).json({ error: "Izaberite razlog prijave" });
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
    try {
      if (!(await storage.getUser(other))) return res.status(404).json({ error: "Korisnik nije pronađen" });
      await storage.createUserReport({ reporterId: req.jwtUser!.id, reportedId: other, reason, note: note || null });
      if (req.body?.block === true) await storage.blockUser(req.jwtUser!.id, other);
      res.json({ success: true });
    } catch (e) {
      console.error("[MESSAGING] Report error:", e);
      res.status(500).json({ error: "Prijava nije poslata. Pokušajte ponovo." });
    }
  });

  app.get("/api/admin/reports", requireRole("producer"), async (req, res) => {
    try {
      res.json(await storage.getUserReports(req.query.all === "1"));
    } catch (e) {
      console.error("[Admin] Reports list error:", e);
      res.status(500).json({ error: "Prijave nisu učitane" });
    }
  });

  app.patch("/api/admin/reports/:id", requireRole("producer"), async (req, res) => {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
    try {
      await storage.setUserReportResolved(id, req.body?.resolved !== false);
      res.json({ success: true });
    } catch (e) {
      console.error("[Admin] Report update error:", e);
      res.status(500).json({ error: "Izmena nije sačuvana" });
    }
  });

  // Get all user conversations
  app.get("/api/conversations", requireVerifiedEmail, async (req, res) => {
    try {
      const conversations = await storage.getUserConversations(req.jwtUser!.id);
      res.json(conversations);
    } catch (error: any) {
      console.error("[MESSAGING] Get conversations error:", error);
      res.status(500).json({ error: "Greška pri učitavanju konverzacija" });
    }
  });

  // Get messages for specific conversation
  app.get("/api/messages/conversation/:userId", requireVerifiedEmail, async (req, res) => {
    try {
      const otherUserId = parseInt(req.params.userId);
      
      if (isNaN(otherUserId)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      
      const conversation = await storage.getConversation(req.jwtUser!.id, otherUserId);
      
      if (!conversation) {
        return res.json([]);
      }
      
      const beforeId = req.query.before ? parseInt(String(req.query.before)) : undefined;
      const messages = await storage.getConversationMessages(conversation.id, req.jwtUser!.id, {
        beforeId: beforeId && !isNaN(beforeId) ? beforeId : undefined,
        limit: 50,
      });
      // Loading an older page doesn't change what's read - no need to mark/broadcast again.
      if (beforeId) return res.json(messages);

      await storage.markMessagesAsRead(conversation.id, req.jwtUser!.id);

      if (wsHelpers.broadcastToUser) {
        const readEvent = {
          type: 'message_read',
          conversationId: conversation.id,
          readBy: req.jwtUser!.id,
        };
        // Notify the sender their messages were read
        wsHelpers.broadcastToUser(otherUserId, readEvent);
        // Also notify the reader so their own unread badge clears immediately
        wsHelpers.broadcastToUser(req.jwtUser!.id, readEvent);
      }
      
      res.json(messages);
    } catch (error: any) {
      console.error("[MESSAGING] Get messages error:", error);
      res.status(500).json({ error: "Greška pri učitavanju poruka" });
    }
  });

  // Send a message
  app.post("/api/messages/send", requireVerifiedEmail, messageRateLimiter, async (req, res) => {
    try {
      const { receiverId, content, imageUrl, replyToId, audioUrl, audioName, audioDuration } = req.body;
      
      if (!receiverId || typeof receiverId !== 'number') {
        return res.status(400).json({ error: "receiverId je obavezan" });
      }
      
      if (receiverId === req.jwtUser!.id) {
        return res.status(400).json({ error: "Ne možete slati poruke samom sebi" });
      }
      
      if (!content || typeof content !== 'string' || content.trim().length === 0) {
        return res.status(400).json({ error: "Poruka ne može biti prazna" });
      }
      
      if (content.length > 5000) {
        return res.status(400).json({ error: "Poruka može imati najviše 5000 karaktera" });
      }
      
      // Check if receiver exists and is not banned
      const receiver = await storage.getUser(receiverId);
      if (!receiver) {
        return res.status(404).json({ error: "Korisnik ne postoji" });
      }
      
      if (receiver.banned) {
        return res.status(403).json({ error: "Ne možete slati poruke banovanom korisniku" });
      }

      // Blocked either way: refuse, with a neutral message (doesn't say who blocked whom).
      const block = await storage.getBlockState(req.jwtUser!.id, receiverId);
      if (block.blockedByMe) return res.status(403).json({ error: "Blokirali ste ovog korisnika. Odblokirajte ga da biste mu pisali." });
      if (block.blockedMe) return res.status(403).json({ error: "Ne možete slati poruke ovom korisniku." });

      // Images must be ones uploaded through our chat upload - never an arbitrary
      // external URL (tracking pixels, other people's images).
      if (imageUrl != null && (typeof imageUrl !== "string" || !isOwnMessageImageUrl(imageUrl))) {
        return res.status(400).json({ error: "Slika mora biti otpremljena kroz dugme za slike" });
      }
      if (audioUrl != null && (typeof audioUrl !== "string" || !isOwnMessageAudioUrl(audioUrl))) {
        return res.status(400).json({ error: "Audio mora biti otpremljen kroz dugme za fajlove" });
      }

      // A reply may only quote a message from this same conversation.
      if (replyToId != null) {
        const quoted = typeof replyToId === "number" ? await storage.getMessageById(replyToId) : undefined;
        const me = req.jwtUser!.id;
        if (!quoted || !((quoted.senderId === me && quoted.receiverId === receiverId) || (quoted.senderId === receiverId && quoted.receiverId === me))) {
          return res.status(400).json({ error: "Poruka na koju odgovarate nije pronađena" });
        }
      }

      const message = await storage.sendMessage(
        req.jwtUser!.id,
        receiverId,
        content.trim(),
        imageUrl,
        typeof replyToId === 'number' ? replyToId : undefined,
        audioUrl ? {
          url: audioUrl,
          name: typeof audioName === "string" ? audioName.slice(0, 120) : null,
          duration: typeof audioDuration === "number" && audioDuration > 0 && audioDuration < 36000 ? Math.round(audioDuration) : null,
        } : undefined,
      );
      
      // Broadcast new_message event to receiver via WebSocket
      if (wsHelpers.broadcastToUser) {
        wsHelpers.broadcastToUser(receiverId, {
          type: 'new_message',
          message,
        });
        
        // Also broadcast to sender to update their own conversation list
        wsHelpers.broadcastToUser(req.jwtUser!.id, {
          type: 'new_message',
          message,
        });
      }

      const bare = content.trim().replace("📎", "").replace("🎵", "");
      const preview = audioUrl && !bare ? "Poslao/la ti je audio" : imageUrl && !bare ? "Poslao/la ti je sliku" : content.trim().slice(0, 120);
      sendPushToUserIfOffline(receiverId, {
        title: `Nova poruka od ${req.jwtUser!.username}`,
        body: preview,
        url: "/inbox",
        tag: `dm-${req.jwtUser!.id}`,
        category: "messages",
      });
      
      res.json(message);
    } catch (error: any) {
      console.error("[MESSAGING] Send message error:", error);
      res.status(500).json({ error: "Greška pri slanju poruke" });
    }
  });

  // Delete own messages in a conversation (soft-delete)
  app.delete("/api/messages/conversation/:userId", requireVerifiedEmail, async (req, res) => {
    try {
      const otherUserId = parseInt(req.params.userId);
      if (isNaN(otherUserId)) return res.status(400).json({ error: "Nevažeći ID" });
      await storage.deleteConversation(req.jwtUser!.id, otherUserId);
      res.json({ success: true });
    } catch (error: any) {
      res.status(500).json({ error: "Greška pri brisanju" });
    }
  });

  // DEPRECATED - Messages are now auto-marked as read when fetched (GET /api/messages/conversation/:userId)
  // This endpoint is kept for backward compatibility with cached JavaScript
  app.put("/api/messages/mark-read", requireVerifiedEmail, async (req, res) => {
    console.warn("[DEPRECATED] PUT /api/messages/mark-read called - browser cache issue! User needs hard refresh (Ctrl+F5)");
    res.json({ 
      success: true,
      deprecated: true,
      message: "Please perform a hard refresh of your browser (Ctrl+F5 or Ctrl+Shift+R)" 
    });
  });

  // Get unread message count
  app.get("/api/messages/unread-count", requireVerifiedEmail, async (req, res) => {
    try {
      const count = await storage.getUnreadMessageCount(req.jwtUser!.id);
      res.json({ count });
    } catch (error: any) {
      console.error("[MESSAGING] Get unread count error:", error);
      res.status(500).json({ error: "Greška pri učitavanju broja nepročitanih poruka" });
    }
  });

  // Delete a message (user can only delete their own messages)
  app.delete("/api/messages/:id", requireVerifiedEmail, async (req, res) => {
    try {
      const messageId = parseInt(req.params.id);
      
      if (isNaN(messageId)) {
        return res.status(400).json({ error: "Nevažeći ID poruke" });
      }
      
      // Get message details before deletion for WebSocket broadcast
      const message = await storage.getMessageById(messageId);
      
      const success = await storage.deleteMessage(messageId, req.jwtUser!.id);
      
      if (!success) {
        return res.status(403).json({ error: "Ne možete obrisati ovu poruku" });
      }
      
      // Broadcast message deletion to both sender and receiver via WebSocket
      if (message && wsHelpers.broadcastToUser) {
        const deletedMessageEvent = {
          type: 'message_deleted',
          messageId,
        };
        
        wsHelpers.broadcastToUser(message.senderId, deletedMessageEvent);
        wsHelpers.broadcastToUser(message.receiverId, deletedMessageEvent);
      }
      
      res.json({ success: true });
    } catch (error: any) {
      console.error("[MESSAGING] Delete message error:", error);
      res.status(500).json({ error: "Greška pri brisanju poruke" });
    }
  });

  // Edit a message (own messages only)
  app.patch("/api/messages/:id", requireVerifiedEmail, async (req, res) => {
    try {
      const messageId = parseInt(req.params.id);
      if (isNaN(messageId)) return res.status(400).json({ error: "Nevažeći ID" });
      const { content } = req.body;
      if (!content || typeof content !== "string" || !content.trim())
        return res.status(400).json({ error: "Poruka ne može biti prazna" });
      if (content.length > 5000) return res.status(400).json({ error: "Poruka predugačka" });
      const updated = await storage.editMessage(messageId, req.jwtUser!.id, content.trim());
      if (!updated) return res.status(403).json({ error: "Nije moguće izmeniti ovu poruku" });
      if (wsHelpers.broadcastToUser) {
        const otherUserId = updated.receiverId === req.jwtUser!.id ? updated.senderId : updated.receiverId;
        wsHelpers.broadcastToUser(otherUserId, { type: "message_edited", message: updated });
        wsHelpers.broadcastToUser(req.jwtUser!.id, { type: "message_edited", message: updated });
      }
      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ error: "Greška pri izmeni poruke" });
    }
  });

  // Toggle emoji reaction on a message
  app.post("/api/messages/:id/react", requireVerifiedEmail, async (req, res) => {
    try {
      const messageId = parseInt(req.params.id);
      if (isNaN(messageId)) return res.status(400).json({ error: "Nevažeći ID" });
      const { emoji } = req.body;
      if (!emoji || typeof emoji !== "string") return res.status(400).json({ error: "Emoji je obavezan" });
      const ALLOWED = ["❤️","👍","😂","😮","😢","🔥","👎","🎉"];
      if (!ALLOWED.includes(emoji)) return res.status(400).json({ error: "Emoji nije dozvoljen" });
      const result = await storage.toggleReaction(messageId, req.jwtUser!.id, emoji);
      const msg = await storage.getMessageById(messageId);
      if (msg && wsHelpers.broadcastToUser) {
        const otherUserId = msg.receiverId === req.jwtUser!.id ? msg.senderId : msg.receiverId;
        const event = { type: "message_reaction", messageId, userId: req.jwtUser!.id, emoji, added: result.added };
        wsHelpers.broadcastToUser(otherUserId, event);
        wsHelpers.broadcastToUser(req.jwtUser!.id, event);
      }
      res.json(result);
    } catch (e: any) {
      res.status(500).json({ error: "Greška pri reakciji" });
    }
  });

  // Link preview proxy
  app.get("/api/link-preview", requireVerifiedEmail, async (req, res) => {
    try {
      const url = req.query.url as string;
      if (!url || !url.startsWith("http")) return res.status(400).json({ error: "Nevažeći URL" });
      // safeFetchHtml refuses internal/private addresses, non-HTML and anything over 512KB.
      const { html } = await safeFetchHtml(url, { timeoutMs: 4000, maxBytes: 512 * 1024 });
      const getMeta = (prop: string, name?: string) => {
        const ogMatch = html.match(new RegExp(`<meta[^>]+property=["']${prop}["'][^>]+content=["']([^"']+)["']`, "i"))
          ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+property=["']${prop}["']`, "i"));
        if (ogMatch) return ogMatch[1];
        if (name) {
          const nm = html.match(new RegExp(`<meta[^>]+name=["']${name}["'][^>]+content=["']([^"']+)["']`, "i"))
            ?? html.match(new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+name=["']${name}["']`, "i"));
          if (nm) return nm[1];
        }
        return null;
      };
      const titleMatch = html.match(/<title[^>]*>([^<]+)<\/title>/i);
      const title = getMeta("og:title") ?? titleMatch?.[1]?.trim() ?? null;
      const description = getMeta("og:description", "description");
      const rawImage = getMeta("og:image") ?? getMeta("twitter:image");
      // only https images in the preview card
      const image = rawImage && /^https:\/\//i.test(rawImage) ? rawImage : null;
      const siteName = getMeta("og:site_name");
      res.json({ url, title, description, image, siteName });
    } catch (e: any) {
      res.status(400).json({ error: "Nije moguće učitati preview" });
    }
  });

  // ===== DASHBOARD ENDPOINTS =====

  // Get dashboard overview for logged-in user
  app.get("/api/dashboard/overview", requireVerifiedEmail, async (req, res) => {
    try {
      const overview = await storage.getDashboardOverview(req.jwtUser!.id);
      res.json(overview);
    } catch (error: any) {
      console.error("[DASHBOARD] Get overview error:", error);
      res.status(500).json({ error: "Greška pri učitavanju dashboard pregleda" });
    }
  });

  // Get user's projects
  app.get("/api/user/projects", requireVerifiedEmail, async (req, res) => {
    try {
      const projects = await storage.getUserProjects(req.jwtUser!.id);
      res.json(projects);
    } catch (error: any) {
      console.error("[DASHBOARD] Get user projects error:", error);
      res.status(500).json({ error: "Greška pri učitavanju projekata" });
    }
  });

  // Get user's contracts
  app.get("/api/user/contracts", requireVerifiedEmail, async (req, res) => {
    try {
      const contracts = await storage.getUserContracts(req.jwtUser!.id);
      res.json(contracts);
    } catch (error: any) {
      console.error("[DASHBOARD] Get user contracts error:", error);
      res.status(500).json({ error: "Greška pri učitavanju licenci" });
    }
  });

  // Download own contract PDF - regenerated on-the-fly from DB data (Railway filesystem is ephemeral)
  app.get("/api/user/contracts/:id/download", requireVerifiedEmail, async (req, res) => {
    try {
      const contractId = parseInt(req.params.id);
      if (isNaN(contractId)) {
        return res.status(400).json({ error: "Nevažeći ID licence" });
      }

      const contract = await storage.getContractById(contractId);
      if (!contract || contract.userId !== req.jwtUser!.id) {
        return res.status(404).json({ error: "Licenca nije pronađena" });
      }

      let pdfBuffer: Buffer;
      switch (contract.contractType) {
        case "mix_master":
          pdfBuffer = await generateMixMasterPDF(contract.contractData as MixMasterContract, contract.contractNumber, contract.verificationHash || "");
          break;
        case "copyright_transfer":
          pdfBuffer = await generateCopyrightTransferPDF(contract.contractData as CopyrightTransferContract, contract.contractNumber, contract.verificationHash || "");
          break;
        case "instrumental_sale":
          pdfBuffer = await generateInstrumentalSalePDF(contract.contractData as InstrumentalSaleContract, contract.contractNumber, contract.verificationHash || "");
          break;
        default:
          return res.status(400).json({ error: "Nepoznat tip licence" });
      }

      const filename = `licenca_${contract.contractNumber.replace(/[\/\\]/g, '_')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(pdfBuffer);
    } catch (error: any) {
      console.error("[CONTRACTS] User download error:", error);
      res.status(500).json({ error: "Greška pri preuzimanju licence" });
    }
  });

  // Get user's invoices
  app.get("/api/user/invoices", requireVerifiedEmail, async (req, res) => {
    try {
      const invoices = await storage.getUserInvoices(req.jwtUser!.id);
      res.json(invoices);
    } catch (error: any) {
      console.error("[DASHBOARD] Get user invoices error:", error);
      res.status(500).json({ error: "Greška pri učitavanju faktura" });
    }
  });

  // Update project status (admin only)
  app.put("/api/admin/projects/:id/status", requireRole("producer"), async (req, res) => {
    try {
      const projectId = parseInt(req.params.id);
      const { status } = req.body;

      if (isNaN(projectId)) {
        return res.status(400).json({ error: "Nevažeći ID projekta" });
      }

      if (!status || !['waiting', 'in_progress', 'completed', 'cancelled'].includes(status)) {
        return res.status(400).json({ error: "Nevažeći status. Dozvoljeni: waiting, in_progress, completed, cancelled" });
      }

      await storage.updateProjectStatus(projectId, status);
      
      // Get project info for notification
      const project = await storage.getProject(projectId);
      if (project) {
        // Notify the user about status change
        notifyUser(
          project.userId,
          "Status projekta ažuriran",
          `Status vašeg projekta "${project.title}" je promenjen na: ${status}`
        );
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error("[ADMIN] Update project status error:", error);
      res.status(500).json({ error: "Greška pri ažuriranju statusa projekta" });
    }
  });

  // ===== ADMIN KATASTAR ENDPOINTS =====

  // Get full client profile for Katastar (projects + contracts + invoices)
  app.get("/api/admin/katastar/:userId", requireRole("producer"), async (req, res) => {
    try {
      const userId = parseInt(req.params.userId);
      if (isNaN(userId)) return res.status(400).json({ error: "Nevažeći ID korisnika" });

      const [user, userProjects, userContracts, userInvoices] = await Promise.all([
        storage.getUser(userId),
        storage.getUserProjects(userId),
        storage.getUserContracts(userId),
        storage.getUserInvoices(userId),
      ]);

      if (!user) return res.status(404).json({ error: "Korisnik nije pronađen" });

      res.json({ user: sanitizeUser(user), projects: userProjects, contracts: userContracts, invoices: userInvoices });
    } catch (error: any) {
      console.error("[KATASTAR] Get client profile error:", error);
      res.status(500).json({ error: "Greška pri učitavanju profila klijenta" });
    }
  });

  // ===== ADMIN MESSAGING ENDPOINTS =====
  
  // Get all conversations (admin only)
  app.get("/api/admin/messages/conversations", requireRole("producer"), async (req, res) => {
    try {
      const conversations = await storage.adminGetAllConversations();
      res.json(conversations);
    } catch (error: any) {
      console.error("[ADMIN MESSAGING] Get all conversations error:", error);
      res.status(500).json({ error: "Greška pri učitavanju konverzacija" });
    }
  });

  // Get messages between two users (admin only)
  app.get("/api/admin/messages/conversation/:user1Id/:user2Id", requireRole("producer"), async (req, res) => {
    try {
      const user1Id = parseInt(req.params.user1Id);
      const user2Id = parseInt(req.params.user2Id);
      
      if (isNaN(user1Id) || isNaN(user2Id)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }
      
      // Log admin viewing this conversation
      await storage.adminLogConversationView(req.jwtUser!.id, user1Id, user2Id);
      
      const messages = await storage.adminGetConversationMessages(user1Id, user2Id);
      res.json(messages);
    } catch (error: any) {
      console.error("[ADMIN MESSAGING] Get conversation messages error:", error);
      res.status(500).json({ error: "Greška pri učitavanju poruka" });
    }
  });

  // Delete any message (admin only)
  app.delete("/api/admin/messages/:id", requireRole("producer"), async (req, res) => {
    try {
      const messageId = parseInt(req.params.id);
      
      if (isNaN(messageId)) {
        return res.status(400).json({ error: "Nevažeći ID poruke" });
      }
      
      await storage.adminDeleteMessage(messageId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[ADMIN MESSAGING] Delete message error:", error);
      res.status(500).json({ error: "Greška pri brisanju poruke" });
    }
  });

  // Get admin audit logs
  app.get("/api/admin/messages/audit-logs", requireRole("producer"), async (req, res) => {
    try {
      const logs = await storage.adminGetAuditLogs();
      res.json(logs);
    } catch (error: any) {
      console.error("[ADMIN MESSAGING] Get audit logs error:", error);
      res.status(500).json({ error: "Greška pri učitavanju audit logova" });
    }
  });

  // Export conversation to TXT file
  app.get("/api/admin/messages/export/:user1Id/:user2Id", requireRole("producer"), async (req, res) => {
    try {
      const user1Id = parseInt(req.params.user1Id);
      const user2Id = parseInt(req.params.user2Id);

      if (isNaN(user1Id) || isNaN(user2Id)) {
        return res.status(400).json({ error: "Nevažeći ID korisnika" });
      }

      const txtContent = await storage.adminExportConversation(user1Id, user2Id);

      const user1 = await storage.getUser(user1Id);
      const user2 = await storage.getUser(user2Id);
      const filename = `konverzacija_${user1?.username}_${user2?.username}_${Date.now()}.txt`;

      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(txtContent);
    } catch (error: any) {
      console.error("[ADMIN MESSAGING] Export conversation error:", error);
      res.status(500).json({ error: "Greška pri izvozu konverzacije" });
    }
  });

  // Get messaging statistics
  app.get("/api/admin/messages/stats", requireRole("producer"), async (req, res) => {
    try {
      const stats = await storage.adminGetMessagingStats();
      res.json(stats);
    } catch (error: any) {
      console.error("[ADMIN MESSAGING] Get stats error:", error);
      res.status(500).json({ error: "Greška pri učitavanju statistike" });
    }
  });

  // ========== CONTRACTS ==========

  // Helper function to sanitize client name for filename
  function sanitizeNameForFilename(name: string): string {
    return name
      .replace(/\s+/g, '') // Remove all spaces
      .replace(/[^a-zA-Z0-9]/g, '') // Remove special characters
      .substring(0, 30); // Limit to 30 characters
  }

  // Generate contract PDF
  app.post("/api/admin/contracts/generate", requireRole("producer"), async (req, res) => {
    try {
      const { contractType, contractData } = req.body;

      if (!contractType || !contractData) {
        return res.status(400).json({ error: "Tip licence i podaci su obavezni" });
      }

      // Validate contractData based on contract type
      let validatedData: any;
      try {
        switch (contractType) {
          case "mix_master":
            validatedData = mixMasterContractDataSchema.parse(contractData);
            break;
          case "copyright_transfer":
            validatedData = copyrightTransferContractDataSchema.parse(contractData);
            break;
          case "instrumental_sale":
            validatedData = instrumentalSaleContractDataSchema.parse(contractData);
            break;
          default:
            return res.status(400).json({ error: "Nevažeći tip licence" });
        }
      } catch (validationError: any) {
        console.error("[CONTRACTS] Validation error:", validationError);
        return res.status(400).json({ 
          error: "Validacija podataka nije uspela", 
          details: validationError.errors || validationError.message 
        });
      }

      // Get next license number
      const contractNumber = await storage.getNextContractNumber();

      // Generate HMAC-SHA256 verification hash (anti-falsification)
      const verificationHash = createHmac('sha256', process.env.SESSION_SECRET || 'leflow-license-secret')
        .update(`${contractNumber}|${contractType}|${Date.now()}`)
        .digest('hex');

      // Generate PDF based on contract type
      let pdfBuffer: Buffer;
      switch (contractType) {
        case "mix_master":
          pdfBuffer = await generateMixMasterPDF(validatedData as MixMasterContract, contractNumber, verificationHash);
          break;
        case "copyright_transfer":
          pdfBuffer = await generateCopyrightTransferPDF(validatedData as CopyrightTransferContract, contractNumber, verificationHash);
          break;
        case "instrumental_sale":
          pdfBuffer = await generateInstrumentalSalePDF(validatedData as InstrumentalSaleContract, contractNumber, verificationHash);
          break;
        default:
          return res.status(400).json({ error: "Nevažeći tip licence" });
      }

      // Save PDF to disk
      const contractsDir = path.join(process.cwd(), 'attached_assets', 'contracts');
      fs.mkdirSync(contractsDir, { recursive: true });

      // Extract client/buyer name based on contract type
      let clientName = '';
      if (contractType === 'mix_master') {
        clientName = validatedData.clientName || '';
      } else {
        clientName = validatedData.buyerName || '';
      }
      const sanitizedName = sanitizeNameForFilename(clientName);

      // Build filename
      const filename = sanitizedName
        ? `licenca_${contractNumber.replace(/-/g, '_')}_${sanitizedName}.pdf`
        : `licenca_${contractNumber.replace(/-/g, '_')}.pdf`;
      const pdfPath = path.join(contractsDir, filename);
      fs.writeFileSync(pdfPath, pdfBuffer);

      // Save license to database
      const contract = await storage.createContract({
        contractNumber,
        contractType,
        contractData,
        pdfPath: `attached_assets/contracts/${filename}`,
        clientEmail: contractData.clientEmail || null,
        verificationHash,
        createdBy: req.jwtUser!.id,
      });

      // Auto-send license email if client email provided
      if (contractData.clientEmail) {
        try {
          const pdfBase64 = pdfBuffer.toString('base64');
          const emailHtml = licenseDeliveryEmail({
            contractNumber: contract.contractNumber,
            contractType: contract.contractType,
            createdAt: new Date(contract.createdAt),
            verificationHash: contract.verificationHash,
          });
          await sendEmail({
            to: contractData.clientEmail,
            subject: `Licenca ${contract.contractNumber} - Studio LeFlow`,
            replyTo: 'podrska@studioleflow.com',
            html: emailHtml,
            attachments: [{
              filename,
              content: pdfBase64,
              encoding: 'base64',
              contentType: 'application/pdf',
            }],
          });
          console.log(`[CONTRACTS] License email auto-sent to ${contractData.clientEmail}`);
        } catch (emailError: any) {
          console.error("[CONTRACTS] Auto email failed:", emailError.message);
          // Don't fail the request if email fails - license is already saved
        }
      }

      res.json({
        success: true,
        contract: {
          id: contract.id,
          contractNumber: contract.contractNumber,
          contractType: contract.contractType,
          verificationHash: contract.verificationHash,
        }
      });
    } catch (error: any) {
      console.error("[CONTRACTS] Generate error:", error);
      res.status(500).json({ error: "Greška pri generisanju licence", detail: error?.message });
    }
  });

  // Get all contracts
  app.get("/api/admin/contracts", requireRole("producer"), async (req, res) => {
    try {
      const contracts = await storage.getAllContracts();
      res.json(contracts);
    } catch (error: any) {
      console.error("[CONTRACTS] Get all error:", error);
      res.status(500).json({ error: "Greška pri učitavanju licenci" });
    }
  });

  // Download contract PDF - regenerated on-the-fly from DB data (Railway filesystem is ephemeral)
  app.get("/api/admin/contracts/:id/download", requireRole("producer"), async (req, res) => {
    try {
      const contractId = parseInt(req.params.id);
      if (isNaN(contractId)) {
        return res.status(400).json({ error: "Nevažeći ID licence" });
      }

      const contract = await storage.getContractById(contractId);
      if (!contract) {
        return res.status(404).json({ error: "Licenca nije pronađena" });
      }

      let pdfBuffer: Buffer;
      switch (contract.contractType) {
        case "mix_master":
          pdfBuffer = await generateMixMasterPDF(contract.contractData as MixMasterContract, contract.contractNumber, contract.verificationHash || "");
          break;
        case "copyright_transfer":
          pdfBuffer = await generateCopyrightTransferPDF(contract.contractData as CopyrightTransferContract, contract.contractNumber, contract.verificationHash || "");
          break;
        case "instrumental_sale":
          pdfBuffer = await generateInstrumentalSalePDF(contract.contractData as InstrumentalSaleContract, contract.contractNumber, contract.verificationHash || "");
          break;
        default:
          return res.status(400).json({ error: "Nepoznat tip licence" });
      }

      const filename = `licenca_${contract.contractNumber.replace(/[\/\\]/g, '_')}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(pdfBuffer);
    } catch (error: any) {
      console.error("[CONTRACTS] Download error:", error);
      res.status(500).json({ error: "Greška pri preuzimanju licence" });
    }
  });

  // Send contract via email
  app.post("/api/admin/contracts/:id/send-email", requireRole("producer"), async (req, res) => {
    try {
      const contractId = parseInt(req.params.id);
      const { email } = req.body;

      if (isNaN(contractId)) {
        return res.status(400).json({ error: "Nevažeći ID licence" });
      }

      if (!email || !email.match(/^[^\s@]+@[^\s@]+\.[^\s@]+$/)) {
        return res.status(400).json({ error: "Nevažeća email adresa" });
      }

      const contract = await storage.getContractById(contractId);
      if (!contract) {
        return res.status(404).json({ error: "Licenca nije pronađena" });
      }

      // Regenerate PDF from DB data (filesystem is ephemeral on Railway)
      let pdfBuffer: Buffer;
      switch (contract.contractType) {
        case "mix_master":
          pdfBuffer = await generateMixMasterPDF(contract.contractData as MixMasterContract, contract.contractNumber, contract.verificationHash || "");
          break;
        case "copyright_transfer":
          pdfBuffer = await generateCopyrightTransferPDF(contract.contractData as CopyrightTransferContract, contract.contractNumber, contract.verificationHash || "");
          break;
        case "instrumental_sale":
          pdfBuffer = await generateInstrumentalSalePDF(contract.contractData as InstrumentalSaleContract, contract.contractNumber, contract.verificationHash || "");
          break;
        default:
          return res.status(400).json({ error: "Nepoznat tip licence" });
      }

      const emailFilename = `licenca_${contract.contractNumber.replace(/[\/\\]/g, '_')}.pdf`;
      const emailHtml = licenseDeliveryEmail({
        contractNumber: contract.contractNumber,
        contractType: contract.contractType,
        createdAt: new Date(contract.createdAt),
        verificationHash: contract.verificationHash,
      });

      await sendEmail({
        to: email,
        subject: `Licenca ${contract.contractNumber} - Studio LeFlow`,
            replyTo: 'podrska@studioleflow.com',
        html: emailHtml,
        attachments: [{ filename: emailFilename, content: pdfBuffer.toString('base64'), encoding: 'base64', contentType: 'application/pdf' }],
      });

      res.json({ success: true, message: "Email uspešno poslat" });
    } catch (error: any) {
      console.error("[CONTRACTS] Send email error:", error);
      res.status(500).json({ error: "Greška pri slanju email-a" });
    }
  });

  // Assign contract to user (or remove assignment with null)
  app.patch("/api/admin/contracts/:id/assign-user", requireRole("producer"), async (req, res) => {
    try {
      const contractId = parseInt(req.params.id);
      const { userId } = req.body;

      if (isNaN(contractId)) {
        return res.status(400).json({ error: "Nevažeći ID licence" });
      }

      // userId can be null to remove assignment
      let parsedUserId: number | null = null;
      
      if (userId !== null && userId !== undefined) {
        parsedUserId = parseInt(userId);
        if (isNaN(parsedUserId)) {
          return res.status(400).json({ error: "Nevažeći userId" });
        }

        // Check if user exists (only if userId is provided)
        const user = await storage.getUser(parsedUserId);
        if (!user) {
          return res.status(404).json({ error: "Korisnik nije pronađen" });
        }
      }

      // Update contract userId (can be null to remove assignment)
      await storage.updateContractUser(contractId, parsedUserId);

      // Auto-send license email to user's registered email when assigning
      if (parsedUserId !== null) {
        try {
          const user = await storage.getUser(parsedUserId);
          const contract = await storage.getContractById(contractId);
          if (user?.email && contract) {
            // Regenerate PDF from DB data (filesystem is ephemeral on Railway)
            let autoPdfBuffer: Buffer;
            switch (contract.contractType) {
              case "mix_master":
                autoPdfBuffer = await generateMixMasterPDF(contract.contractData as MixMasterContract, contract.contractNumber, contract.verificationHash || "");
                break;
              case "copyright_transfer":
                autoPdfBuffer = await generateCopyrightTransferPDF(contract.contractData as CopyrightTransferContract, contract.contractNumber, contract.verificationHash || "");
                break;
              case "instrumental_sale":
                autoPdfBuffer = await generateInstrumentalSalePDF(contract.contractData as InstrumentalSaleContract, contract.contractNumber, contract.verificationHash || "");
                break;
              default:
                throw new Error("Unknown contract type");
            }
            const autoFilename = `licenca_${contract.contractNumber.replace(/[\/\\]/g, '_')}.pdf`;
            const emailHtml = licenseDeliveryEmail({
              contractNumber: contract.contractNumber,
              contractType: contract.contractType,
              createdAt: new Date(contract.createdAt),
              verificationHash: contract.verificationHash,
            });
            await sendEmail({
              to: user.email,
              subject: `Licenca ${contract.contractNumber} - Studio LeFlow`,
            replyTo: 'podrska@studioleflow.com',
              html: emailHtml,
              attachments: [{ filename: autoFilename, content: autoPdfBuffer.toString('base64'), encoding: 'base64', contentType: 'application/pdf' }],
            });
            console.log(`[CONTRACTS] License auto-sent to user ${user.email} on assignment`);
          }
        } catch (emailError: any) {
          console.error("[CONTRACTS] Auto email on assign failed:", emailError.message);
          // Don't fail the request if email fails
        }
      }

      const message = parsedUserId === null
        ? "Dodela licence uspešno uklonjena"
        : "Licenca uspešno dodeljena korisniku";

      res.json({ success: true, message });
    } catch (error: any) {
      console.error("[CONTRACTS] Assign user error:", error);
      res.status(500).json({ error: "Greška pri dodeljivanju licence" });
    }
  });

  // Delete contract
  app.delete("/api/admin/contracts/:id", requireRole("producer"), async (req, res) => {
    try {
      const contractId = parseInt(req.params.id);
      
      if (isNaN(contractId)) {
        return res.status(400).json({ error: "Nevažeći ID licence" });
      }

      const contract = await storage.getContractById(contractId);
      if (!contract) {
        return res.status(404).json({ error: "Licenca nije pronađena" });
      }

      // Delete PDF file
      if (contract.pdfPath) {
        const pdfPath = path.join(process.cwd(), contract.pdfPath);
        if (fs.existsSync(pdfPath)) {
          fs.unlinkSync(pdfPath);
        }
      }

      // Delete from database
      await storage.deleteContract(contractId);

      res.json({ success: true, message: "Licenca uspešno obrisana" });
    } catch (error: any) {
      console.error("[CONTRACTS] Delete error:", error);
      res.status(500).json({ error: "Greška pri brisanju licence" });
    }
  });

  // ============================================================================
  // PUBLIC LICENSE VERIFICATION ENDPOINT
  // ============================================================================

  // Verify license by hash (public, no auth required)
  app.get("/api/verify/:hash", async (req, res) => {
    try {
      const { hash } = req.params;
      if (!hash || hash.length < 32) {
        return res.json({ valid: false });
      }
      const contract = await storage.getContractByHash(hash);
      if (!contract) {
        // the "Zaštita prava" certificate PDF prints the same /proveri/<hash> link
        const cert = await storage.getRightsProtectionByHash(hash);
        if (!cert) return res.json({ valid: false });
        return res.json({
          valid: true,
          kind: "certificate",
          licenseNumber: cert.certificateNumber,
          licenseType: cert.assetType === "audio" ? "Zaštita prava - pesma" : "Zaštita prava - logo i brend",
          issuedTo: cert.creatorName,
          subject: cert.title,
          issuedAt: cert.createdAt,
        });
      }
      const contractData = contract.contractData as any;
      const issuedTo = contract.contractType === 'mix_master'
        ? contractData.clientName
        : contractData.buyerName;
      const typeLabel = contract.contractType === 'mix_master'
        ? 'Mix & Master'
        : contract.contractType === 'copyright_transfer'
          ? 'Prenos autorskih prava'
          : 'Prodaja instrumentala';
      const subject = contract.contractType === 'mix_master'
        ? contractData.projectName
        : contract.contractType === 'copyright_transfer'
          ? contractData.songTitle
          : contractData.instrumentalName;
      res.json({
        valid: true,
        licenseNumber: contract.contractNumber,
        licenseType: typeLabel,
        issuedTo: issuedTo || 'N/A',
        subject: subject || 'N/A',
        issuedAt: contract.createdAt,
      });
    } catch (error) {
      res.status(500).json({ valid: false });
    }
  });

  // ============================================================================
  // INVOICE MANAGEMENT ENDPOINTS (Admin only)
  // ============================================================================

  // Create invoice
  app.post("/api/admin/invoices", requireRole("producer"), async (req, res) => {
    try {
      // Generate invoice number (will be done automatically in storage)
      const invoiceNumber = await storage.getNextInvoiceNumber();
      
      // Validate and prepare invoice data
      const invoiceData = insertInvoiceSchema.parse({
        ...req.body,
        invoiceNumber,
        createdBy: req.jwtUser!.id,
        currency: req.body.currency || "RSD",
        status: req.body.status || "pending",
      });

      const invoice = await storage.createInvoice(invoiceData);
      res.json(invoice);
    } catch (error: any) {
      console.error("[INVOICES] Create error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Nevažeći podaci", details: error.errors });
      }
      res.status(500).json({ error: "Greška pri kreiranju fakture" });
    }
  });

  // Get all invoices
  app.get("/api/admin/invoices", requireRole("producer"), async (req, res) => {
    try {
      const invoices = await storage.getAllInvoices();
      res.json(invoices);
    } catch (error: any) {
      console.error("[INVOICES] Get all error:", error);
      res.status(500).json({ error: "Greška pri učitavanju faktura" });
    }
  });

  // Update invoice status
  app.patch("/api/admin/invoices/:id/status", requireRole("producer"), async (req, res) => {
    try {
      const invoiceId = parseInt(req.params.id);
      const { status } = req.body;

      if (isNaN(invoiceId)) {
        return res.status(400).json({ error: "Nevažeći ID fakture" });
      }

      if (!status || !["pending", "paid", "cancelled"].includes(status)) {
        return res.status(400).json({ error: "Nevažeći status fakture" });
      }

      const paidDate = status === "paid" ? new Date() : undefined;
      await storage.updateInvoiceStatus(invoiceId, status, paidDate);

      res.json({ success: true, message: "Status fakture ažuriran" });
    } catch (error: any) {
      console.error("[INVOICES] Update status error:", error);
      res.status(500).json({ error: "Greška pri ažuriranju statusa fakture" });
    }
  });

  // Delete invoice
  app.delete("/api/admin/invoices/:id", requireRole("producer"), async (req, res) => {
    try {
      const invoiceId = parseInt(req.params.id);

      if (isNaN(invoiceId)) {
        return res.status(400).json({ error: "Nevažeći ID fakture" });
      }

      await storage.deleteInvoice(invoiceId);
      res.json({ success: true, message: "Faktura uspešno obrisana" });
    } catch (error: any) {
      console.error("[INVOICES] Delete error:", error);
      res.status(500).json({ error: "Greška pri brisanju fakture" });
    }
  });

  // ============================================================================
  // STUDIO JOBS (producer pipeline board)
  // ============================================================================

  app.get("/api/admin/jobs", requireRole("producer"), async (_req, res) => {
    try {
      const jobs = await storage.getAllJobs();
      res.json(jobs);
    } catch (error: any) {
      console.error("[JOBS] Get all error:", error);
      res.status(500).json({ error: "Greška pri učitavanju poslova" });
    }
  });

  app.post("/api/admin/jobs", requireRole("producer"), async (req, res) => {
    try {
      const jobData = insertStudioJobSchema.parse(req.body);
      const job = await storage.createJob({ ...jobData, createdBy: req.jwtUser!.id });
      res.json(job);
    } catch (error: any) {
      console.error("[JOBS] Create error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Nevažeći podaci", details: error.errors });
      }
      res.status(500).json({ error: "Greška pri kreiranju posla" });
    }
  });

  app.patch("/api/admin/jobs/:id/stage", requireRole("producer"), async (req, res) => {
    try {
      const jobId = parseInt(req.params.id, 10);
      const { stage } = req.body;
      if (isNaN(jobId)) return res.status(400).json({ error: "Nevažeći ID posla" });
      if (!stage || !(JOB_STAGES as readonly string[]).includes(stage)) {
        return res.status(400).json({ error: "Nevažeća faza posla" });
      }
      const job = await storage.getJob(jobId);
      if (!job) return res.status(404).json({ error: "Posao nije pronađen" });
      await storage.updateJobStage(jobId, stage);

      if (stage !== job.stage) {
        const STAGE_PUSH: Record<string, string> = {
          snimanje: "je u fazi snimanja",
          mix: "je na miksu",
          mastering: "je na masteringu",
          revizija: "čeka tvoju reviziju",
          isporuceno: "je isporučena",
        };
        const phrase = STAGE_PUSH[stage];
        if (phrase) sendPushToUser(job.userId, { title: "Gde je moja pesma", body: `"${job.title}" ${phrase}.`, url: "/dashboard", tag: `job-${jobId}`, category: "jobs" });
      }

      // Auto review-request: fires once, the first time a job is delivered -
      // reviewRequestedAt guards against re-sending if the producer moves it
      // back out of "isporuceno" and delivers it again later.
      if (stage === "isporuceno" && job.stage !== "isporuceno" && !job.reviewRequestedAt) {
        storage.markReviewRequested(jobId).catch(() => {});
        notifyUser(job.userId, "Posao je isporučen!", "Ostavite nam recenziju ili utisak na Dashboard-u.");
        storage.getUser(job.userId).then(client => {
          if (!client) return;
          return sendEmail({
            to: client.email,
            subject: `"${job.title}" je isporučena - Studio LeFlow`,
            replyTo: 'podrska@studioleflow.com',
            html: reviewRequestEmail({ jobTitle: job.title, username: client.username }),
          });
        }).catch(error => console.error("[JOBS] Review request email failed:", error));
      }

      res.json({ success: true });
    } catch (error: any) {
      console.error("[JOBS] Update stage error:", error);
      res.status(500).json({ error: "Greška pri ažuriranju faze posla" });
    }
  });

  app.patch("/api/admin/jobs/:id", requireRole("producer"), async (req, res) => {
    try {
      const jobId = parseInt(req.params.id, 10);
      if (isNaN(jobId)) return res.status(400).json({ error: "Nevažeći ID posla" });
      const jobData = insertStudioJobSchema.partial().parse(req.body);
      await storage.updateJob(jobId, jobData);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[JOBS] Update error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Nevažeći podaci", details: error.errors });
      }
      res.status(500).json({ error: "Greška pri ažuriranju posla" });
    }
  });

  app.delete("/api/admin/jobs/:id", requireRole("producer"), async (req, res) => {
    try {
      const jobId = parseInt(req.params.id, 10);
      if (isNaN(jobId)) return res.status(400).json({ error: "Nevažeći ID posla" });
      await storage.deleteJob(jobId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[JOBS] Delete error:", error);
      res.status(500).json({ error: "Greška pri brisanju posla" });
    }
  });

  // Client-facing "gde mi je pesma" - read-only stage view for the caller's
  // own jobs on the Radna tabla, surfaced as a panel on the Dashboard.
  app.get("/api/user/jobs", requireVerifiedEmail, async (req, res) => {
    try {
      const jobs = await storage.getUserJobs(req.jwtUser!.id);
      res.json(jobs);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/admin/jobs/analytics", requireRole("producer"), async (_req, res) => {
    try {
      const analytics = await storage.getJobStageAnalytics();
      res.json(analytics);
    } catch (error) {
      console.error("[JOBS] Analytics error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin moderation for client-submitted testimonials - the real, sourced
  // quotes CLAUDE.md's "no fake testimonials" rule points to instead.
  // Public: approved client testimonials for the homepage (hidden there when empty)
  app.get("/api/testimonials", async (_req, res) => {
    try {
      res.json(await storage.getApprovedTestimonials(6));
    } catch (error) {
      console.error("Public testimonials error:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/admin/testimonials", requireRole("producer", "marketing"), async (_req, res) => {
    try {
      const list = await storage.getAllTestimonials();
      res.json(list);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.patch("/api/admin/testimonials/:id", requireRole("producer", "marketing"), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const { status } = req.body;
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      if (status !== "approved" && status !== "rejected") {
        return res.status(400).json({ error: "Nevažeći status" });
      }
      await storage.updateTestimonialStatus(id, status);
      // Studio Coins for an approved testimonial (paid once; never tied to a Google review)
      if (status === "approved") {
        const paidTo = await storage.awardTestimonialCoins(id);
        if (paidTo) {
          notifyUser(paidTo, `+${TESTIMONIAL_COINS} SC`, "Hvala na utisku! Coini su u tvom novčaniku.");
          sendPushToUser(paidTo, { title: `+${TESTIMONIAL_COINS} Studio Coins`, body: "Hvala na utisku! Coini su u tvom novčaniku.", url: "/prodavnica", tag: "coins", category: "rewards" });
        }
      }
      res.json({ success: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Client-submitted brief (reference tracks/mood description) for one of
  // their own jobs, ideally sent before the session starts. Upsert - one per
  // job, editable until the producer reads/acts on it.
  app.post("/api/user/jobs/:id/brief", requireVerifiedEmail, async (req, res) => {
    try {
      const jobId = parseInt(req.params.id, 10);
      if (isNaN(jobId)) return res.status(400).json({ error: "Nevažeći ID posla" });
      const job = await storage.getJob(jobId);
      if (!job || job.userId !== req.jwtUser!.id) {
        return res.status(404).json({ error: "Posao nije pronađen" });
      }
      const data = upsertJobBriefSchema.parse(req.body);
      const brief = await storage.upsertJobBrief(jobId, req.jwtUser!.id, data);
      res.json(brief);
    } catch (error: any) {
      if (error?.issues) return res.status(400).json({ error: "Nevažeći podaci" });
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Client-submitted testimonial for one of their own jobs - prompted after
  // delivery (see the review-request email/notification above). One per job.
  app.post("/api/user/testimonials", requireVerifiedEmail, async (req, res) => {
    try {
      const data = insertTestimonialSchema.omit({ userId: true }).parse(req.body);
      const job = await storage.getJob(data.jobId);
      if (!job || job.userId !== req.jwtUser!.id) {
        return res.status(404).json({ error: "Posao nije pronađen" });
      }
      const existing = await storage.getTestimonialForJob(data.jobId);
      if (existing) return res.status(409).json({ error: "Utisak je već poslat za ovaj posao" });
      const testimonial = await storage.createTestimonial({ ...data, userId: req.jwtUser!.id });
      res.status(201).json(testimonial);
    } catch (error: any) {
      if (error?.issues) return res.status(400).json({ error: "Nevažeći podaci" });
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ============================================================================
  // NEWS ARTICLES (/news portal - editor/marketing/admin manage, public reads)
  // ============================================================================

  // Public: paginated list of published articles
  app.get("/api/news", async (req, res) => {
    try {
      const limit = Math.min(parseInt(String(req.query.limit ?? "20"), 10) || 20, 50);
      const offset = Math.max(parseInt(String(req.query.offset ?? "0"), 10) || 0, 0);
      const category = isNewsCategory(req.query.category) ? req.query.category : undefined;
      const articles = await storage.getPublishedArticles(limit, offset, category);
      res.json(articles);
    } catch (error: any) {
      console.error("[NEWS] Get published error:", error);
      res.status(500).json({ error: "Greška pri učitavanju vesti" });
    }
  });

  // Public: single published article by slug
  app.get("/api/news/:slug", async (req, res) => {
    try {
      const article = await storage.getArticleBySlugPublic(req.params.slug);
      if (!article) return res.status(404).json({ error: "Vest nije pronađena" });
      // linked release for the "Poslušaj" card (public fields only)
      const link = article.smartLinkSlug ? await storage.getSmartLinkBySlug(article.smartLinkSlug) : undefined;
      res.json({
        ...article,
        readingMinutes: readingMinutes(article.content),
        release: link ? { slug: link.slug, title: link.title, artist: link.artist, coverUrl: link.coverUrl } : null,
      });
    } catch (error: any) {
      console.error("[NEWS] Get by slug error:", error);
      res.status(500).json({ error: "Greška pri učitavanju vesti" });
    }
  });

  // Admin: list all articles (draft + published)
  app.get("/api/admin/news", requireRole("editor", "marketing"), async (_req, res) => {
    try {
      const articles = await storage.getAllArticlesAdmin();
      res.json(articles);
    } catch (error: any) {
      console.error("[NEWS] Get all error:", error);
      res.status(500).json({ error: "Greška pri učitavanju vesti" });
    }
  });

  // Admin: single article by id (for the edit form)
  app.get("/api/admin/news/:id", requireRole("editor", "marketing"), async (req, res) => {
    try {
      const articleId = parseInt(req.params.id, 10);
      if (isNaN(articleId)) return res.status(400).json({ error: "Nevažeći ID vesti" });
      const article = await storage.getArticleById(articleId);
      if (!article) return res.status(404).json({ error: "Vest nije pronađena" });
      res.json(article);
    } catch (error: any) {
      console.error("[NEWS] Get by id error:", error);
      res.status(500).json({ error: "Greška pri učitavanju vesti" });
    }
  });

  app.post("/api/admin/news", requireRole("editor", "marketing"), async (req, res) => {
    try {
      const articleData = insertNewsArticleSchema.parse(req.body);
      const article = await storage.createArticle({ ...articleData, createdBy: req.jwtUser!.id });
      res.json(article);
    } catch (error: any) {
      console.error("[NEWS] Create error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Nevažeći podaci", details: error.errors });
      }
      if (error?.code === "23505") {
        return res.status(400).json({ error: "Ovaj slug je već zauzet - izaberi drugi" });
      }
      res.status(500).json({ error: "Greška pri kreiranju vesti" });
    }
  });

  app.patch("/api/admin/news/:id", requireRole("editor", "marketing"), async (req, res) => {
    try {
      const articleId = parseInt(req.params.id, 10);
      if (isNaN(articleId)) return res.status(400).json({ error: "Nevažeći ID vesti" });
      const articleData = insertNewsArticleSchema.partial().parse(req.body);
      await storage.updateArticle(articleId, articleData);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[NEWS] Update error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Nevažeći podaci", details: error.errors });
      }
      if (error?.code === "23505") {
        return res.status(400).json({ error: "Ovaj slug je već zauzet - izaberi drugi" });
      }
      res.status(500).json({ error: "Greška pri ažuriranju vesti" });
    }
  });

  app.delete("/api/admin/news/:id", requireRole("editor", "marketing"), async (req, res) => {
    try {
      const articleId = parseInt(req.params.id, 10);
      if (isNaN(articleId)) return res.status(400).json({ error: "Nevažeći ID vesti" });
      await storage.deleteArticle(articleId);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[NEWS] Delete error:", error);
      res.status(500).json({ error: "Greška pri brisanju vesti" });
    }
  });

  app.post("/api/upload/news-cover", requireRole("editor", "marketing"), uploadRateLimiter, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const buf = req.file.buffer;
      const type = await fileTypeFromBuffer(buf);
      if (!type || !type.mime.startsWith("image/")) return res.status(400).json({ error: "Samo slike su dozvoljene" });
      const url = await uploadImageToCloudinary(buf, "studioleflow/news", `news_${Date.now()}`);
      res.json({ url });
    } catch {
      res.status(500).json({ error: "Greška pri uploadu slike" });
    }
  });

  // ============================================================================
  // RIGHTS PROTECTION ("Zaštita prava") - internal evidence tool, producer/admin only.
  // NOT an official copyright registration - see disclaimer text on the generated certificate.
  // ============================================================================

  function formatBelgradeDateTime(date: Date): string {
    const parts = new Intl.DateTimeFormat('sv', {
      timeZone: 'Europe/Belgrade',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(date).reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {} as Record<string, string>);
    return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute}`;
  }

  app.post("/api/upload/rights-protection-file", uploadRateLimiter, requireRole("producer"), upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      if (req.file.size > 25 * 1024 * 1024) return res.status(400).json({ error: "Fajl ne sme biti veći od 25MB" });

      const buf = req.file.buffer;
      const detectedType = await fileTypeFromBuffer(buf);
      const isAudio = detectedType?.mime === "audio/mpeg";
      const isImage = detectedType?.mime === "image/png" || detectedType?.mime === "image/jpeg";
      if (!isAudio && !isImage) {
        return res.status(400).json({ error: "Dozvoljeni su samo MP3 audio fajlovi ili PNG/JPG slike" });
      }

      const fileHash = createHash('sha256').update(buf).digest('hex');
      const assetType: "audio" | "image" = isAudio ? "audio" : "image";
      const folder = "studioleflow/rights-protection";
      const url = isAudio
        ? await uploadAudioToCloudinary(buf, folder, req.file.originalname)
        : await uploadRawImageToCloudinary(buf, folder, `zp_${Date.now()}`);

      let fingerprint: number[] | null = null;
      if (isAudio) {
        fingerprint = await computeFingerprint(buf);
      }

      res.json({
        assetType,
        url,
        fileHash,
        fileSizeBytes: req.file.size,
        originalFilename: req.file.originalname,
        mimeType: detectedType!.mime,
        fingerprint,
      });
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] Upload error:", error);
      res.status(500).json({ error: "Greška pri otpremanju fajla" });
    }
  });

  app.post("/api/admin/rights-protection", requireRole("producer"), async (req, res) => {
    try {
      const { fingerprint, ...body } = req.body;
      const data = insertRightsProtectionSchema.parse(body);
      const certificateNumber = await storage.getNextRightsProtectionNumber();
      const verificationHash = createHmac('sha256', process.env.SESSION_SECRET || 'leflow-license-secret')
        .update(`${certificateNumber}|${data.fileHash}|${Date.now()}`)
        .digest('hex');

      const entry = await storage.createRightsProtection({
        ...data,
        certificateNumber,
        verificationHash,
        uploadedBy: req.jwtUser!.id,
        fingerprint: Array.isArray(fingerprint) ? JSON.stringify(fingerprint) : null,
      });
      res.json(entry);
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] Create error:", error);
      if (error.name === "ZodError") {
        return res.status(400).json({ error: "Nevažeći podaci", details: error.errors });
      }
      if (error?.code === "23505") {
        return res.status(400).json({ error: "Broj sertifikata je već zauzet - pokušajte ponovo" });
      }
      res.status(500).json({ error: "Greška pri kreiranju evidencije" });
    }
  });

  app.get("/api/admin/rights-protection", requireRole("producer"), async (_req, res) => {
    try {
      const entries = await storage.getAllRightsProtections();
      res.json(entries);
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] List error:", error);
      res.status(500).json({ error: "Greška pri učitavanju evidencije" });
    }
  });

  app.delete("/api/admin/rights-protection/:id", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      await storage.deleteRightsProtection(id);
      res.json({ success: true });
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] Delete error:", error);
      res.status(500).json({ error: "Greška pri brisanju evidencije" });
    }
  });

  // one PDF for both the admin and the owning client (Dashboard)
  async function sendRightsCertificate(res: Response, entry: RightsProtection) {
    const pdfBuffer = await generateRightsProtectionCertificatePDF({
      assetType: entry.assetType as "audio" | "image",
      title: entry.title,
      creatorName: entry.creatorName,
      clientName: entry.clientName,
      notes: entry.notes,
      claimedCreationDate: entry.claimedCreationDate,
      originalFilename: entry.originalFilename,
      fileSizeBytes: entry.fileSizeBytes,
      fileHash: entry.fileHash,
      uploadedAt: formatBelgradeDateTime(entry.createdAt),
    }, entry.certificateNumber, entry.verificationHash);
    const filename = `sertifikat_${entry.certificateNumber.replace(/-/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(pdfBuffer);
  }

  app.get("/api/admin/rights-protection/:id/certificate", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const entry = await storage.getRightsProtectionById(id);
      if (!entry) return res.status(404).json({ error: "Evidencija nije pronađena" });
      await sendRightsCertificate(res, entry);
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] Certificate error:", error);
      res.status(500).json({ error: "Greška pri generisanju sertifikata" });
    }
  });

  // assign a certificate to a client account (or clear it with userId: null)
  app.patch("/api/admin/rights-protection/:id/owner", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const raw = req.body?.userId;
      const ownerId = raw === null ? null : Number(raw);
      if (ownerId !== null && (!Number.isInteger(ownerId) || ownerId <= 0)) return res.status(400).json({ error: "Nevažeći korisnik" });
      if (ownerId !== null && !(await storage.getUser(ownerId))) return res.status(404).json({ error: "Korisnik nije pronađen" });
      const updated = await storage.setRightsProtectionOwner(id, ownerId);
      if (!updated) return res.status(404).json({ error: "Evidencija nije pronađena" });
      res.json({ id: updated.id, ownerId: updated.ownerId });
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] Owner error:", error);
      res.status(500).json({ error: "Greška pri dodeli vlasnika" });
    }
  });

  // the client's own certificates (Dashboard)
  app.get("/api/user/certificates", requireVerifiedEmail, async (req, res) => {
    try {
      res.json(await storage.getUserRightsProtections(req.jwtUser!.id));
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] User list error:", error);
      res.status(500).json({ error: "Greška pri učitavanju sertifikata" });
    }
  });

  app.get("/api/user/certificates/:id/download", requireVerifiedEmail, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const entry = await storage.getRightsProtectionById(id);
      if (!entry || entry.ownerId !== req.jwtUser!.id) return res.status(404).json({ error: "Sertifikat nije pronađen" });
      await sendRightsCertificate(res, entry);
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] User download error:", error);
      res.status(500).json({ error: "Greška pri generisanju sertifikata" });
    }
  });

  app.post("/api/admin/rights-protection/compare", requireRole("producer"), upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const buf = req.file.buffer;
      const detectedType = await fileTypeFromBuffer(buf);
      if (detectedType?.mime !== "audio/mpeg") {
        return res.status(400).json({ error: "Poređenje otiska je dostupno samo za MP3 fajlove" });
      }

      const suspectHash = createHash('sha256').update(buf).digest('hex');
      const suspectFingerprint = await computeFingerprint(buf);

      const entries = await storage.getAllRightsProtections();
      const audioEntries = entries.filter(e => e.assetType === "audio");

      const matches = audioEntries
        .map(e => {
          const exactMatch = e.fileHash === suspectHash;
          let similarity = exactMatch ? 100 : 0;
          if (!exactMatch && suspectFingerprint && e.fingerprint) {
            try {
              const storedFingerprint: number[] = JSON.parse(e.fingerprint);
              similarity = compareFingerprint(suspectFingerprint, storedFingerprint);
            } catch {
              similarity = 0;
            }
          }
          return { id: e.id, title: e.title, creatorName: e.creatorName, exactMatch, similarity };
        })
        .filter(m => m.exactMatch || m.similarity > 0)
        .sort((a, b) => (b.exactMatch ? 1 : 0) - (a.exactMatch ? 1 : 0) || b.similarity - a.similarity);

      res.json({ exactMatch: matches.some(m => m.exactMatch), matches });
    } catch (error: any) {
      console.error("[RIGHTS-PROTECTION] Compare error:", error);
      res.status(500).json({ error: "Greška pri poređenju snimka" });
    }
  });

  // ============================================================================
  // ANALYTICS ENDPOINTS (Admin only, with caching)
  // ============================================================================

  // GET /api/admin/analytics/summary - Cached analytics summary
  app.get("/api/admin/analytics/summary", requireAdmin, async (_req, res) => {
    try {
      const cacheKey = 'analytics:summary';
      const cached = getCachedData<any>(cacheKey);
      
      if (cached) {
        return res.json(cached);
      }

      // Gather all metrics in parallel
      const [
        newUsersToday,
        newUsersWeek,
        newUsersMonth,
        topProjects,
        approvedSongsToday,
        approvedSongsWeek,
        approvedSongsMonth,
        contractStats,
        unreadConversations,
      ] = await Promise.all([
        storage.getNewUsersCount('today'),
        storage.getNewUsersCount('week'),
        storage.getNewUsersCount('month'),
        storage.getTopProjects(10),
        storage.getApprovedSongsCount('today'),
        storage.getApprovedSongsCount('week'),
        storage.getApprovedSongsCount('month'),
        storage.getContractStats(),
        storage.getUnreadConversationsCount(),
      ]);

      const summary = {
        newUsers: {
          today: newUsersToday,
          week: newUsersWeek,
          month: newUsersMonth,
        },
        approvedSongs: {
          today: approvedSongsToday,
          week: approvedSongsWeek,
          month: approvedSongsMonth,
        },
        topProjects: topProjects.slice(0, 5),
        contracts: contractStats,
        unreadConversations,
        activeUsers: getOnlineUsersSnapshot().length,
      };

      setCachedData(cacheKey, summary);
      res.json(summary);
    } catch (error) {
      console.error("Error fetching analytics summary:", error);
      res.status(500).json({ error: "Greška pri učitavanju analitike" });
    }
  });

  // GET /api/admin/analytics/active-users - Current active users
  app.get("/api/admin/analytics/active-users", requireAdmin, async (_req, res) => {
    try {
      const onlineUserIds = getOnlineUsersSnapshot();
      
      // Fetch user details for online users
      const onlineUsers = await Promise.all(
        onlineUserIds.map(async (userId) => {
          const user = await storage.getUser(userId);
          if (!user) return null;
          return {
            id: user.id,
            username: user.username,
            email: user.email,
            avatarUrl: user.avatarUrl,
            role: user.role,
          };
        })
      );

      const validUsers = onlineUsers.filter(u => u !== null);
      res.json({ count: validUsers.length, users: validUsers });
    } catch (error) {
      console.error("Error fetching active users:", error);
      res.status(500).json({ error: "Greška pri učitavanju aktivnih korisnika" });
    }
  });

  // ========== ANALYTICS ==========

  // GET /api/admin/analytics/top-projects - Top projects with optional limit
  app.get("/api/admin/analytics/top-projects", requireAdmin, async (req, res) => {
    try {
      const limit = parseInt(req.query.limit as string) || 10;
      const cacheKey = `analytics:top-projects:${limit}`;
      
      const cached = getCachedData<any>(cacheKey);
      if (cached) {
        return res.json(cached);
      }

      const topProjects = await storage.getTopProjects(limit);
      setCachedData(cacheKey, topProjects);
      
      res.json(topProjects);
    } catch (error) {
      console.error("Error fetching top projects:", error);
      res.status(500).json({ error: "Greška pri učitavanju top projekata" });
    }
  });

  // ─── Daily Game ─────────────────────────────────────────────────────────────

  // GET /api/game/upcoming - public, returns next scheduled challenge date+time (no song info)
  app.get("/api/game/upcoming", async (_req, res) => {
    try {
      const next = await storage.getNextUpcomingChallenge();
      if (!next) return res.json(null);
      // Compute whether it's already open
      const belgNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
      const belgHour = belgNow.getHours();
      const belgMin = belgNow.getMinutes();
      const todayStr = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date());
      const isToday = next.challengeDate === todayStr;
      const nowMins = belgHour * 60 + belgMin;
      const openMins = next.openHour * 60 + next.openMinute;
      const isOpen = isToday && nowMins >= openMins;
      const minutesUntil = isToday && !isOpen ? openMins - nowMins : 0;
      res.json({ challengeDate: next.challengeDate, openHour: next.openHour, openMinute: next.openMinute, isToday, isOpen, minutesUntil });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // In-memory clip fetch counter (resets on deploy, which is acceptable)
  // Limits how many times a user can download today's clip - prevents refresh-to-replay abuse
  const clipFetchCounts = new Map<string, number>();

  // GET /api/game/clip - proxy today's audio clip through the server to avoid browser CORS on Cloudinary
  app.get("/api/game/clip", requireVerifiedEmail, requirePhoneForGames, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      const today = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date());
      const trackKey = `${userId}_${today}`;
      const fetchCount = clipFetchCounts.get(trackKey) ?? 0;
      if (fetchCount >= 6) {
        return res.status(429).send("Limit reached");
      }
      clipFetchCounts.set(trackKey, fetchCount + 1);

      const challenge = await storage.getTodayChallenge();
      if (!challenge?.clipUrl) return res.status(404).send("No clip");

      const belgNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
      const nowMins = belgNow.getHours() * 60 + belgNow.getMinutes();
      if (nowMins < challenge.openHour * 60 + challenge.openMinute) {
        return res.status(403).send("Not open yet");
      }

      // Only the playable snippet ever leaves the server (see server/game-clip.ts).
      const slice = await getClipSlice(challenge.clipUrl, challenge.clipStartSeconds ?? 0);
      res.setHeader('Content-Type', 'audio/mpeg');
      res.setHeader('Cache-Control', 'no-store');
      res.send(slice);
    } catch (e) {
      res.status(500).send("Server error");
    }
  });

  // GET /api/game/today - challenge info for current user (no correct answers)
  app.get("/api/game/today", requireVerifiedEmail, async (req, res) => {
    try {
      const today = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date());
      const challenge = await storage.getTodayChallenge();
      if (!challenge) return res.json({ available: false, reason: "no_challenge" });

      const belgNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
      const belgHour = belgNow.getHours();
      const belgMin = belgNow.getMinutes();
      const nowTotalMins = belgHour * 60 + belgMin;
      const openTotalMins = challenge.openHour * 60 + challenge.openMinute;
      if (nowTotalMins < openTotalMins) {
        const minutesUntil = openTotalMins - nowTotalMins;
        return res.json({ available: false, reason: "not_yet", minutesUntil, openHour: challenge.openHour, openMinute: challenge.openMinute });
      }

      const guess = await storage.getUserGuessForDate(req.jwtUser!.id as number, today);
      const streak = await storage.getGameStreak(req.jwtUser!.id as number, today);
      const spin = await storage.getSpin(req.jwtUser!.id as number, today);
      const bonusListens = spin?.reward === "extra_listen" ? 1 : 0;
      const maxListens = perksFor(req.jwtUser!.rank).gameListens + bonusListens;
      const listensUsed = await storage.getListensUsed(req.jwtUser!.id as number, today);
      const { correctAnswers, clipUrl, ...safeChallenge } = challenge;
      res.json({
        available: true,
        challenge: { ...safeChallenge, hasClip: !!clipUrl },
        alreadyPlayed: !!guess,
        guess,
        streak,
        bonusListens, // "Ploča dana" reward
        maxListens,
        listensLeft: Math.max(0, maxListens - listensUsed),
      });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── Ploča dana (daily spin) ──────────────────────────────────────────────
  // Outcome is decided server-side in storage.performSpin(); the client only
  // animates to the reward it receives. See server/spin.ts.
  const belgradeToday = () => new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date());
  const spinPayload = (spin: { reward: string; createdAt: Date } | undefined, voucher: any) => spin ? {
    reward: spin.reward,
    ...SPIN_REWARDS[spin.reward as SpinReward],
    voucher: voucher ? { code: voucher.code, expiresAt: voucher.expiresAt } : null,
  } : null;

  const spinSwitches = async () => ({
    enabled: (await storage.getSetting(SETTING_SPIN_ENABLED))?.value !== "false",
    shopEnabled: (await storage.getSetting(SETTING_SHOP_ENABLED))?.value !== "false",
  });

  app.get("/api/spin/today", requireVerifiedEmail, async (req, res) => {
    try {
      const today = belgradeToday();
      const { enabled, shopEnabled } = await spinSwitches();
      if (!enabled) return res.json({ enabled: false });
      const spin = await storage.getSpin(req.jwtUser!.id, today);
      let voucher = null;
      if (spin?.reward === "studio_50") voucher = (await storage.getUserVouchers(req.jwtUser!.id)).find(v => v.spinId === spin.id) ?? null;
      res.json({
        enabled: true,
        date: today,
        spun: !!spin,
        result: spinPayload(spin, voucher),
        balance: await storage.getCoinBalance(req.jwtUser!.id),
        shopEnabled,
        streak: await storage.getSpinStreak(req.jwtUser!.id, today),
        streakEvery: SPIN_STREAK_DAYS,
        streakCoins: SPIN_STREAK_COINS,
      });
    } catch (e) {
      console.error("[Spin] today error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/spin", spinRateLimiter, requireVerifiedEmail, requirePhoneForGames, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      const today = belgradeToday();
      if (!(await spinSwitches()).enabled) return res.status(403).json({ error: "Ploča dana je trenutno isključena." });
      const ip = getSpinIp(req);
      const challenge = await storage.getTodayChallenge();
      const guess = challenge ? await storage.getUserGuessForDate(userId, today) : null;
      const ipLimit = (await storage.getSetting(SETTING_SPIN_IP_LIMIT))?.value !== "false";
      const outcome = await storage.performSpin(userId, today, { canExtraListen: !!challenge && !guess, ip, ipLimit });
      if ("blocked" in outcome) {
        return res.status(429).json({ error: "Ploča je za danas već iskorišćena. Pokušaj ponovo sutra." });
      }
      const { spin, voucher, created } = outcome;
      res.json({
        created, result: spinPayload(spin, voucher),
        coins: COIN_REWARDS[spin.reward as SpinReward] ?? 0,
        streak: outcome.streak ?? await storage.getSpinStreak(userId, today),
        streakBonus: outcome.streakBonus ?? 0,
        balance: await storage.getCoinBalance(userId),
      });
    } catch (e) {
      console.error("[Spin] error:", e);
      res.status(500).json({ error: "Ploča trenutno ne radi. Pokušajte ponovo za minut." });
    }
  });

  app.get("/api/spin/history", requireVerifiedEmail, async (req, res) => {
    try {
      const rows = await storage.getUserSpins(req.jwtUser!.id, 30);
      res.json(rows.map(r => ({ date: r.spinDate, reward: r.reward, title: SPIN_REWARDS[r.reward as SpinReward]?.title ?? r.reward })));
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── Studio Coins + shop ─────────────────────────────────────────────────
  // Coins are earned only (Ploča dana, correct Pogodi Pesmu answers) and are
  // never sold for money. Prices/stock are set by staff in admin "Prodavnica".
  const shopRateLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, message: { error: "Previše pokušaja. Pokušajte ponovo za nekoliko minuta." }, standardHeaders: true, legacyHeaders: false });

  app.get("/api/me/coins", requireVerifiedEmail, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      const [balance, history] = await Promise.all([storage.getCoinBalance(userId), storage.getCoinHistory(userId, 50)]);
      const label = (r: { reason: string; note: string | null }) =>
        r.reason === "spin" ? "Ploča dana" : r.reason === "game" ? "Tačan odgovor u Pogodi Pesmu"
        : r.reason === "purchase" ? (r.note ?? "Kupovina") : (r.note ?? "Od studija");
      res.json({ balance, history: history.map(h => ({ id: h.id, amount: h.amount, label: label(h), createdAt: h.createdAt })) });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/shop", requireVerifiedEmail, async (req, res) => {
    try {
      const { shopEnabled } = await spinSwitches();
      if (!shopEnabled) return res.json({ enabled: false });
      const [items, balance] = await Promise.all([storage.getShopItems(false), storage.getCoinBalance(req.jwtUser!.id)]);
      res.json({
        enabled: true,
        balance,
        items: items.map(i => ({
          id: i.id, kind: i.kind, title: i.title, description: i.description, priceSc: i.priceSc,
          percentOff: i.percentOff, durationDays: i.durationDays,
          left: i.monthlyStock == null ? null : Math.max(0, i.monthlyStock - i.soldThisMonth),
        })),
        frameUntil: req.jwtUser!.avatarFrameUntil ?? null,
      });
    } catch (e) {
      console.error("[Shop] list error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/shop/buy", shopRateLimiter, requireVerifiedEmail, async (req, res) => {
    try {
      if (!(await spinSwitches()).shopEnabled) return res.status(403).json({ error: "Prodavnica je trenutno zatvorena." });
      const itemId = Number(req.body?.itemId);
      if (!Number.isInteger(itemId)) return res.status(400).json({ error: "Nevažeći artikal" });
      const month = belgradeToday().slice(0, 7);
      const r = await storage.buyShopItem(req.jwtUser!.id, itemId, month);
      if (!r.ok) {
        const msg: Record<string, string> = {
          not_found: "Artikal ne postoji.",
          inactive: "Ovaj artikal trenutno nije u ponudi.",
          sold_out: "Rasprodato za ovaj mesec. Nove količine stižu prvog u mesecu.",
          balance: "Nemaš dovoljno Studio Coina.",
          staff: "Nalozi zaposlenih u studiju ne mogu da kupuju popuste.",
          new_account: `Popuste mogu da kupe nalozi stari bar ${STUDIO_MIN_ACCOUNT_DAYS} dana${r.eligibleFrom ? ` - za tebe od ${r.eligibleFrom.toLocaleDateString("sr-RS", { timeZone: "Europe/Belgrade" })}` : ""}.`,
          active_voucher: "Već imaš neiskorišćen vaučer. Iskoristi ga, pa možeš da kupiš sledeći.",
        };
        return res.status(r.error === "not_found" ? 404 : 409).json({ error: msg[r.error] ?? "Kupovina nije uspela." });
      }
      if (r.voucher) console.log(`[Shop] user ${req.jwtUser!.id} bought "${r.title}" -> voucher ${r.voucher.code}`);
      res.json({
        title: r.title,
        balance: r.balance,
        voucher: r.voucher ? { code: r.voucher.code, expiresAt: r.voucher.expiresAt } : null,
        frameUntil: r.frameUntil,
      });
    } catch (e) {
      console.error("[Shop] buy error:", e);
      res.status(500).json({ error: "Kupovina nije uspela. Pokušajte ponovo." });
    }
  });

  // Admin: catalogue + manual coin grants
  const shopItemSchema = z.object({
    kind: z.enum(["studio_voucher", "avatar_frame"]),
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().max(400).nullable().optional(),
    priceSc: z.number().int().min(1).max(1_000_000),
    percentOff: z.number().int().min(1).max(100).nullable().optional(),
    durationDays: z.number().int().min(1).max(365).nullable().optional(),
    monthlyStock: z.number().int().min(0).max(10_000).nullable().optional(),
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  });

  app.get("/api/admin/shop/items", requireRole("producer"), async (_req, res) => {
    try { res.json(await storage.getShopItems(true)); } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.post("/api/admin/shop/items", requireAdmin, async (req, res) => {
    try {
      const parsed = shopItemSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "Proverite polja artikla" });
      if (parsed.data.kind === "studio_voucher" && !parsed.data.percentOff) return res.status(400).json({ error: "Unesite procenat popusta" });
      res.json(await storage.createShopItem(parsed.data as any));
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.patch("/api/admin/shop/items/:id", requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      const parsed = shopItemSchema.partial().safeParse(req.body);
      if (isNaN(id) || !parsed.success) return res.status(400).json({ error: "Proverite polja artikla" });
      const row = await storage.updateShopItem(id, parsed.data as any);
      if (!row) return res.status(404).json({ error: "Artikal nije pronađen" });
      res.json(row);
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.post("/api/admin/coins/grant", requireAdmin, async (req, res) => {
    try {
      const username = String(req.body?.username ?? "").trim();
      const amount = Number(req.body?.amount);
      const note = req.body?.note ? String(req.body.note).slice(0, 120) : null;
      if (!username || !Number.isInteger(amount) || amount === 0 || Math.abs(amount) > 100_000) return res.status(400).json({ error: "Unesite korisnika i ceo broj coina" });
      const user = await storage.getUserByUsername(username);
      if (!user) return res.status(404).json({ error: "Korisnik nije pronađen" });
      await storage.addCoins(user.id, amount, "admin", note);
      res.json({ username: user.username, balance: await storage.getCoinBalance(user.id) });
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  // ─── Notification preferences (Podešavanja → Obaveštenja) ────────────────
  app.get("/api/me/notification-prefs", requireVerifiedEmail, async (req, res) => {
    try {
      const prefs = await storage.getNotificationPrefs(req.jwtUser!.id);
      res.json({ categories: NOTIFICATION_CATEGORIES, prefs: Object.fromEntries(NOTIFICATION_CATEGORIES.map(c => [c.key, prefs[c.key] !== false])) });
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.put("/api/me/notification-prefs", requireVerifiedEmail, async (req, res) => {
    try {
      const body = req.body?.prefs ?? {};
      const current = await storage.getNotificationPrefs(req.jwtUser!.id);
      for (const c of NOTIFICATION_CATEGORIES) if (typeof body[c.key] === "boolean") current[c.key] = body[c.key];
      await storage.setNotificationPrefs(req.jwtUser!.id, current);
      res.json({ prefs: Object.fromEntries(NOTIFICATION_CATEGORIES.map(c => [c.key, current[c.key] !== false])) });
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  // ─── Pozovi prijatelja ────────────────────────────────────────────────────
  app.get("/api/me/referral", requireVerifiedEmail, async (req, res) => {
    try {
      const code = await storage.getOrCreateReferralCode(req.jwtUser!.id);
      const base = process.env.APP_URL || "https://studioleflow.com";
      res.json({ code, link: `${base.replace(/\/$/, "")}/registracija?ref=${code}`, coins: REFERRAL_COINS, activeDays: REFERRAL_ACTIVE_DAYS, ...(await storage.getReferralStats(req.jwtUser!.id)) });
    } catch (e) {
      console.error("[Referral] get error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Called by the client right after the first login of a fresh account that
  // arrived through someone's ?ref= link (stored in localStorage meanwhile).
  app.post("/api/me/referral/claim", requireVerifiedEmail, async (req, res) => {
    try {
      const code = String(req.body?.code ?? "").trim().toLowerCase();
      if (!/^[a-z0-9]{4,12}$/.test(code)) return res.status(400).json({ error: "Nevažeći kod" });
      const r = await storage.claimReferral(req.jwtUser!.id, code, getTrustedClientIp(req));
      res.json({ result: r });
    } catch (e) {
      console.error("[Referral] claim error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── Error log ("Greške") ─────────────────────────────────────────────────
  // Browser errors from visitors. Public (errors happen before/without login),
  // so it is rate limited and every field is trimmed.
  const clientErrorLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false, message: { error: "Previše zahteva." } });
  app.post("/api/client-errors", clientErrorLimiter, (req, res) => {
    const b = req.body ?? {};
    const message = String(b.message ?? "").slice(0, 500);
    const stack = b.stack ? String(b.stack).slice(0, 4000) : null;
    // noise that isn't ours: browser extensions, cross-origin "Script error."
    if (!message || /chrome-extension:|moz-extension:|safari-extension:/.test(stack ?? "") || message === "Script error.") return res.status(204).end();
    recordError({ source: "client", message, stack, route: b.url ? `stranica ${String(b.url).slice(0, 200)}` : null, userId: req.jwtUser?.id ?? null });
    res.status(204).end();
  });

  app.get("/api/admin/errors", requireAdmin, async (req, res) => {
    try { res.json(await storage.getErrorLogs(req.query.all === "1")); } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.patch("/api/admin/errors/:id", requireAdmin, async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id) || typeof req.body?.resolved !== "boolean") return res.status(400).json({ error: "Nevažeći zahtev" });
      await storage.setErrorResolved(id, req.body.resolved);
      res.json({ ok: true });
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  // ─── Admin: economy overview ──────────────────────────────────────────────
  app.get("/api/admin/shop/stats", requireRole("producer"), async (_req, res) => {
    try {
      res.json(await storage.getEconomyStats(belgradeToday().slice(0, 7)));
    } catch (e) {
      console.error("[Shop] stats error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── Pogodi Pesmu archive (practice: no points, no coins) ─────────────────
  const archiveClipCounts = new Map<string, number>();
  const archiveLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 60, message: { error: "Previše pokušaja. Pokušajte ponovo za nekoliko minuta." }, standardHeaders: true, legacyHeaders: false });
  const isPastDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d < belgradeToday();

  app.get("/api/game/archive", requireVerifiedEmail, async (req, res) => {
    try {
      const rows = await storage.getPastChallenges(belgradeToday(), req.jwtUser!.id);
      res.json(rows.filter(r => r.hasClip).map((r, i, arr) => ({ date: r.challengeDate, number: arr.length - i })));
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.get("/api/game/archive/:date/clip", requireVerifiedEmail, async (req, res) => {
    try {
      const date = String(req.params.date ?? "");
      if (!isPastDate(date)) return res.status(404).send("Not found");
      const key = `${req.jwtUser!.id}_${belgradeToday()}`;
      const n = archiveClipCounts.get(key) ?? 0;
      if (n >= 60) return res.status(429).send("Limit reached");
      archiveClipCounts.set(key, n + 1);
      const ch = await storage.getChallengeByDate(date);
      if (!ch?.clipUrl) return res.status(404).send("No clip");
      const slice = await getClipSlice(ch.clipUrl, ch.clipStartSeconds ?? 0);
      res.setHeader("Content-Type", "audio/mpeg");
      res.setHeader("Cache-Control", "no-store");
      res.send(slice);
    } catch { res.status(500).send("Server error"); }
  });

  app.post("/api/game/archive/:date/guess", archiveLimiter, requireVerifiedEmail, async (req, res) => {
    try {
      const date = String(req.params.date ?? "");
      const answer = String(req.body?.answer ?? "").trim();
      if (!isPastDate(date)) return res.status(404).json({ error: "Igra nije pronađena" });
      if (!answer || answer.length > 200) return res.status(400).json({ error: "Upišite odgovor" });
      const ch = await storage.getChallengeByDate(date);
      if (!ch) return res.status(404).json({ error: "Igra nije pronađena" });
      const variants = String(ch.correctAnswers).split(",").map((v: string) => v.trim()).filter(Boolean);
      const correct = variants.some((v: string) => v.toLowerCase() === answer.toLowerCase());
      res.json({ correct, answer: variants[0] ?? "" });
    } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.get("/api/me/vouchers", requireVerifiedEmail, async (req, res) => {
    try {
      const list = await storage.getUserVouchers(req.jwtUser!.id);
      res.json(list.map(v => ({ id: v.id, code: v.code, type: v.type, title: v.title, percentOff: v.percentOff, expiresAt: v.expiresAt, redeemedAt: v.redeemedAt, createdAt: v.createdAt })));
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── WhatsApp account verification (prize games) ─────────────────────────
  // See server/phone-verify.ts. The gate only blocks when the admin switch is on
  // AND the WhatsApp side is configured, so a half-finished setup never locks
  // players out.
  // function declarations (hoisted): the game/spin routes above use them
  async function phoneRequired() {
    return whatsappConfig().configured && (await storage.getSetting(SETTING_PHONE_REQUIRED))?.value === "true";
  }

  async function requirePhoneForGames(req: any, res: any, next: any) {
    try {
      if (!(await phoneRequired())) return next();
      const u = await storage.getUser(req.jwtUser!.id);
      if (u?.phoneVerifiedAt) return next();
      return res.status(403).json({ error: "Za igre sa nagradama potvrdi nalog preko WhatsApp-a. Traje par sekundi.", needsPhone: true });
    } catch (e) {
      console.error("[Phone] gate error:", e);
      return next(); // never lock players out because of our own error
    }
  }

  const phoneStartLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 10,
    keyGenerator: (req: any) => `phone:${req.jwtUser?.id ?? "anon"}`,
    message: { error: "Previše pokušaja. Pokušajte ponovo za sat vremena." },
    standardHeaders: true,
    legacyHeaders: false,
  });

  app.get("/api/phone-verify/status", requireVerifiedEmail, async (req, res) => {
    try {
      const u = await storage.getUser(req.jwtUser!.id);
      res.json({ required: await phoneRequired(), configured: whatsappConfig().configured, verified: !!u?.phoneVerifiedAt });
    } catch (e) {
      console.error("[Phone] status error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/phone-verify/start", requireVerifiedEmail, phoneStartLimiter, async (req, res) => {
    try {
      const cfg = whatsappConfig();
      if (!cfg.configured) return res.status(503).json({ error: "Potvrda preko WhatsApp-a trenutno nije dostupna." });
      const userId = req.jwtUser!.id;
      const u = await storage.getUser(userId);
      if (u?.phoneVerifiedAt) return res.json({ verified: true });
      let code = generatePhoneCode();
      const expiresAt = new Date(Date.now() + PHONE_CODE_TTL_MS);
      for (let i = 0; i < 3; i++) {
        try { await storage.createPhoneCode(userId, code, expiresAt); break; }
        catch (e: any) { if (e?.code !== "23505" || i === 2) throw e; code = generatePhoneCode(); }
      }
      res.json({ verified: false, code, link: whatsappLink(cfg.number, code), expiresAt });
    } catch (e) {
      console.error("[Phone] start error:", e);
      res.status(500).json({ error: "Kod nije napravljen. Pokušajte ponovo." });
    }
  });

  // Meta webhook verification handshake (done once when the webhook is set up)
  app.get("/api/whatsapp/webhook", (req, res) => {
    const cfg = whatsappConfig();
    if (cfg.verifyToken && req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === cfg.verifyToken) {
      return res.status(200).send(String(req.query["hub.challenge"] ?? ""));
    }
    res.sendStatus(403);
  });

  // Incoming WhatsApp messages. Always answer 200 quickly (Meta retries otherwise);
  // anything without a valid signature is ignored.
  app.post("/api/whatsapp/webhook", async (req, res) => {
    const cfg = whatsappConfig();
    if (!cfg.configured || !verifyMetaSignature(req.rawBody as Buffer, req.get("x-hub-signature-256") ?? undefined, cfg.appSecret)) {
      return res.sendStatus(cfg.configured ? 401 : 404);
    }
    res.sendStatus(200);
    try {
      for (const m of parseInboundMessages(req.body)) {
        const code = extractPhoneCode(m.text);
        if (!code) continue;
        const r = await storage.consumePhoneCode(code, hashPhone(m.from, process.env.SESSION_SECRET || "dev-secret"));
        if (r.userId && (r.status === "ok" || r.status === "already")) {
          broadcastToUser(r.userId, { type: "phone_verified" });
        } else if (r.userId && r.status === "phone_taken") {
          broadcastToUser(r.userId, { type: "phone_verify_failed", reason: "phone_taken" });
        }
      }
    } catch (e) {
      console.error("[Phone] webhook error:", e);
    }
  });

  // ─── Admin "Zaštita igara" (anti-abuse for Pogodi Pesmu + Ploča dana) ─────
  const maskIp = (ip: string) => ip.includes(":")
    ? ip.split(":").slice(0, 2).join(":") + ":…"
    : ip.split(".").slice(0, 2).join(".") + ".x.x";
  const ipLimitSwitches = async () => ({
    gameIpLimit: (await storage.getSetting(SETTING_GAME_IP_LIMIT))?.value !== "false",
    spinIpLimit: (await storage.getSetting(SETTING_SPIN_IP_LIMIT))?.value !== "false",
    phoneRequired: (await storage.getSetting(SETTING_PHONE_REQUIRED))?.value === "true",
    phoneConfigured: whatsappConfig().configured,
  });

  app.get("/api/admin/anti-abuse/overview", requireRole("producer"), async (_req, res) => {
    try {
      const today = belgradeToday();
      const since = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date(Date.now() - 30 * 86400_000));
      const [day, groups, switches, challenge] = await Promise.all([
        storage.getGameDayOverview(today),
        storage.getSharedIpGroups(since),
        ipLimitSwitches(),
        storage.getTodayChallenge(),
      ]);
      res.json({
        date: today,
        hasChallenge: !!challenge,
        ...day,
        spins: day.spins.map(s => ({ ...s, title: SPIN_REWARDS[s.reward as SpinReward]?.title ?? s.reward })),
        sharedIps: groups.map(g => ({ ...g, ip: maskIp(g.ip) })),
        switches,
      });
    } catch (e) {
      console.error("[AntiAbuse] overview error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.put("/api/admin/anti-abuse/settings", requireAdmin, async (req, res) => {
    try {
      const { gameIpLimit, spinIpLimit, phoneRequired: wantPhone } = req.body ?? {};
      if (typeof gameIpLimit === "boolean") await storage.setSetting(SETTING_GAME_IP_LIMIT, String(gameIpLimit));
      if (typeof spinIpLimit === "boolean") await storage.setSetting(SETTING_SPIN_IP_LIMIT, String(spinIpLimit));
      if (typeof wantPhone === "boolean") await storage.setSetting(SETTING_PHONE_REQUIRED, String(wantPhone));
      res.json(await ipLimitSwitches());
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/anti-abuse/reset-listens", requireRole("producer"), async (req, res) => {
    try {
      const userId = Number(req.body?.userId);
      if (!Number.isInteger(userId)) return res.status(400).json({ error: "Nevažeći korisnik" });
      await storage.resetListens(userId, belgradeToday());
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/anti-abuse/delete-guess", requireRole("producer"), async (req, res) => {
    try {
      const userId = Number(req.body?.userId);
      if (!Number.isInteger(userId)) return res.status(400).json({ error: "Nevažeći korisnik" });
      const today = belgradeToday();
      const removed = await storage.deleteGuess(userId, today);
      if (!removed) return res.status(404).json({ error: "Korisnik danas nije poslao odgovor" });
      await storage.resetListens(userId, today);
      console.log(`[AntiAbuse] guess of user ${userId} for ${today} removed by staff ${req.jwtUser!.id}`);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Super Admin only: undo your own spin for today, to test the Ploča again.
  app.post("/api/admin/spin/reset", requireAdmin, async (req, res) => {
    try {
      const removed = await storage.resetSpin(req.jwtUser!.id, belgradeToday());
      res.json({ ok: true, removed });
    } catch (e) {
      console.error("[Spin] reset error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Ploča dana switches (Super Admin only - it's a business decision).
  app.get("/api/admin/spin-settings", requireRole("producer"), async (_req, res) => {
    try { res.json(await spinSwitches()); } catch { res.status(500).json({ error: "Greška na serveru" }); }
  });

  app.put("/api/admin/spin-settings", requireAdmin, async (req, res) => {
    try {
      const { enabled, shopEnabled } = req.body ?? {};
      if (typeof enabled === "boolean") await storage.setSetting(SETTING_SPIN_ENABLED, String(enabled));
      if (typeof shopEnabled === "boolean") await storage.setSetting(SETTING_SHOP_ENABLED, String(shopEnabled));
      res.json(await spinSwitches());
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/admin/vouchers", requireRole("producer"), async (_req, res) => {
    try {
      res.json(await storage.getAllVouchers());
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.patch("/api/admin/vouchers/:id", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      if (typeof req.body?.redeemed !== "boolean") return res.status(400).json({ error: "Nevažeći podaci" });
      const updated = await storage.setVoucherRedeemed(id, req.body.redeemed, req.jwtUser!.id);
      if (!updated) return res.status(404).json({ error: "Vaučer nije pronađen" });
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/game/listen - spend one listen before the client plays the snippet.
  // The counter lives in the DB, so clearing browser storage gives nothing.
  app.post("/api/game/listen", requireVerifiedEmail, requirePhoneForGames, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      const today = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date());
      const challenge = await storage.getTodayChallenge();
      if (!challenge) return res.status(404).json({ error: "Nema izazova za danas" });
      const belgNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
      if (belgNow.getHours() * 60 + belgNow.getMinutes() < challenge.openHour * 60 + challenge.openMinute) {
        return res.status(403).json({ error: "Igra još nije otvorena" });
      }
      if (await storage.getUserGuessForDate(userId, today)) return res.status(409).json({ error: "Već ste odigrali danas" });
      const spin = await storage.getSpin(userId, today);
      const max = perksFor(req.jwtUser!.rank).gameListens + (spin?.reward === "extra_listen" ? 1 : 0);
      const used = await storage.useListen(userId, today, max);
      if (used === null) return res.status(429).json({ error: "Iskoristili ste sva slušanja za danas", listensLeft: 0 });
      res.json({ listensLeft: Math.max(0, max - used), maxListens: max });
    } catch (e) {
      console.error("[Game] listen error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // POST /api/game/guess
  app.post("/api/game/guess", requireVerifiedEmail, requirePhoneForGames, async (req, res) => {
    try {
      const { answer } = req.body;
      if (!answer || typeof answer !== 'string' || !answer.trim()) {
        return res.status(400).json({ error: "Odgovor je obavezan" });
      }
      if (answer.trim().length > 200) {
        return res.status(400).json({ error: "Odgovor je predugačak" });
      }
      const today = new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(new Date());
      const challenge2 = await storage.getTodayChallenge();
      if (!challenge2) return res.status(404).json({ error: "Nema izazova za danas" });
      const belgNow2 = new Date(new Date().toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
      if (belgNow2.getHours() * 60 + belgNow2.getMinutes() < challenge2.openHour * 60 + challenge2.openMinute) {
        return res.status(403).json({ error: "Igra još nije otvorena" });
      }

      const existing = await storage.getUserGuessForDate(req.jwtUser!.id as number, today);
      if (existing) return res.status(409).json({ error: "Već ste odigrali danas" });

      // One answer per network per day - stops trying several answers through extra accounts.
      const ip = getTrustedClientIp(req);
      const ipTaken = "Odgovor za današnju igru je već poslat. Pokušaj ponovo sutra.";
      const gameIpLimit = (await storage.getSetting(SETTING_GAME_IP_LIMIT))?.value !== "false";
      if (gameIpLimit && ip && await storage.hasGuessFromIp(ip, today)) return res.status(429).json({ error: ipTaken });

      // With the IP limit off, a second answer from the same IP must not trip the
      // partial unique index - store it without the IP in that case.
      const storeIp = gameIpLimit ? ip : (ip && await storage.hasGuessFromIp(ip, today) ? null : ip);

      const result = await storage.submitGuess(req.jwtUser!.id as number, today, answer, storeIp);
      res.json(result);
    } catch (e: any) {
      // Unique violations from parallel requests (same account or same IP): never reveal correctness.
      if (e?.code === '23505') {
        const onIp = String(e?.constraint ?? '').includes('ip');
        return res.status(onIp ? 429 : 409).json({ error: onIp ? "Odgovor za današnju igru je već poslat. Pokušaj ponovo sutra." : "Već ste odigrali danas" });
      }
      if (e.message === 'Challenge not found') return res.status(404).json({ error: "Nema izazova za danas" });
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // GET /api/game/leaderboard
  app.get("/api/game/leaderboard", requireVerifiedEmail, async (req, res) => {
    try {
      const weekStart = getWeekStart();
      const [leaderboard, prize] = await Promise.all([
        storage.getWeeklyLeaderboard(weekStart),
        storage.getWeeklyPrize(weekStart),
      ]);
      res.json({ weekStart, leaderboard, prize, coinRewards: LEADERBOARD_COINS });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin: GET /api/admin/game/challenges
  app.get("/api/admin/game/challenges", requireRole("producer"), async (_req, res) => {
    res.json(await storage.adminGetChallenges());
  });

  // Admin: POST /api/admin/game/challenges
  app.post("/api/admin/game/challenges", requireRole("producer"), async (req, res) => {
    try {
      const { challengeDate, clipUrl, correctAnswers, clipStartSeconds, openHour, openMinute } = req.body;
      if (!challengeDate || !correctAnswers) {
        return res.status(400).json({ error: "Datum i tačan odgovor su obavezni" });
      }
      await storage.adminUpsertChallenge({
        challengeDate,
        clipUrl: clipUrl || null,
        correctAnswers,
        clipStartSeconds: clipStartSeconds != null ? Number(clipStartSeconds) : 30,
        openHour: openHour != null ? parseInt(String(openHour), 10) : 17,
        openMinute: openMinute != null ? parseInt(String(openMinute), 10) : 0,
      });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin: DELETE /api/admin/game/challenges/:id
  app.delete("/api/admin/game/challenges/:id", requireRole("producer"), async (req, res) => {
    try {
      await storage.adminDeleteChallenge(Number(req.params.id));
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Greška pri brisanju izazova" });
    }
  });

  // Admin: DELETE /api/admin/game/reset-my-guess - reset admin's own guess for today (for testing)
  app.delete("/api/admin/game/reset-my-guess", requireRole("producer"), async (req, res) => {
    try {
      await storage.adminResetMyGuess(req.jwtUser!.id as number);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Greška pri resetovanju" });
    }
  });

  // Admin: GET /api/admin/game/prizes
  app.get("/api/admin/game/prizes", requireRole("producer"), async (_req, res) => {
    res.json(await storage.adminGetWeeklyPrizes());
  });

  // Admin: POST /api/admin/game/prizes
  app.post("/api/admin/game/prizes", requireRole("producer"), async (req, res) => {
    try {
      const { weekStart, discountPct, prizeDescription, promoCode } = req.body;
      if (!weekStart || !discountPct || !prizeDescription) {
        return res.status(400).json({ error: "Nedeljа, popust i opis su obavezni" });
      }
      await storage.adminUpsertWeeklyPrize({ weekStart, discountPct: Number(discountPct), prizeDescription, promoCode });
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Admin: POST /api/admin/game/prizes/:weekStart/set-winner
  app.post("/api/admin/game/prizes/:weekStart/set-winner", requireRole("producer"), async (req, res) => {
    try {
      const result = await storage.adminSetPrizeWinner(req.params.weekStart);
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ===== CLIENT PORTAL ROUTES =====

  // Multer instance for portal audio (50MB limit)
  const portalUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

  // --- Admin Portal Routes ---

  app.get("/api/admin/portals", requireRole("producer"), async (_req, res) => {
    try {
      const portals = await storage.getAllPortals();
      res.json(portals);
    } catch (e) {
      console.error("[Portal] GET /api/admin/portals error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/portals", requireRole("producer"), async (req, res) => {
    try {
      const { name, clientName } = req.body;
      if (!name?.trim() || !clientName?.trim()) return res.status(400).json({ error: "Naziv projekta i ime klijenta su obavezni" });
      const { randomBytes } = await import("crypto");
      const shareToken = randomBytes(16).toString("hex");
      const portal = await storage.createPortal({ name: name.trim(), clientName: clientName.trim(), shareToken, createdBy: req.jwtUser!.id });
      res.json(portal);
    } catch (e) {
      console.error("[Portal] POST /api/admin/portals error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.delete("/api/admin/portals/:id", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      await storage.deletePortal(id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/admin/portals/:id/versions", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const versions = await storage.getPortalVersions(id);
      res.json(versions);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/portals/:id/versions", requireRole("producer"), portalUpload.single("audio"), async (req, res) => {
    try {
      const portalId = parseInt(req.params.id ?? "");
      if (isNaN(portalId)) return res.status(400).json({ error: "Nevažeći ID" });
      if (!req.file) return res.status(400).json({ error: "Fajl nije priložen" });
      const { versionName } = req.body;
      if (!versionName?.trim()) return res.status(400).json({ error: "Naziv verzije je obavezan" });
      const portal = await storage.getPortalById(portalId);
      if (!portal) return res.status(404).json({ error: "Portal nije pronađen" });
      const audioUrl = await uploadAudioToCloudinary(req.file.buffer, "studioleflow/portal-versions", req.file.originalname);
      const version = await storage.createPortalVersion({ portalId, versionName: versionName.trim(), audioUrl });
      res.json(version);
    } catch (e: any) {
      res.status(500).json({ error: e.message || "Greška pri uploadu" });
    }
  });

  app.delete("/api/admin/portals/versions/:versionId", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.versionId);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      await storage.deletePortalVersion(id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.patch("/api/admin/portals/comments/:commentId/resolve", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.commentId);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      await storage.resolvePortalComment(id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/portals/versions/:versionId/comment", requireRole("producer"), async (req, res) => {
    try {
      const versionId = parseInt(req.params.versionId);
      if (isNaN(versionId)) return res.status(400).json({ error: "Nevažeći ID" });
      const { text, timestampSeconds } = req.body;
      if (!text?.trim()) return res.status(400).json({ error: "Tekst komentara je obavezan" });
      const comment = await storage.addPortalComment({
        versionId,
        authorName: "Studio LeFlow",
        authorType: "producer",
        timestampSeconds: parseInt(timestampSeconds) || 0,
        text: text.trim(),
      });
      res.json(comment);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/admin/portals/versions/:versionId/comments", requireRole("producer"), async (req, res) => {
    try {
      const id = parseInt(req.params.versionId);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const comments = await storage.getPortalComments(id);
      res.json(comments);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // --- Public Portal Routes (no auth, token-based) ---

  app.get("/api/portal/:token", async (req, res) => {
    try {
      const portal = await storage.getPortalByToken(req.params.token);
      if (!portal) return res.status(404).json({ error: "Portal nije pronađen" });
      const versions = await storage.getPortalVersions(portal.id);
      res.json({ portal, versions });
    } catch (e) {
      console.error("[Portal] GET /api/portal/:token error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/portal/:token/versions/:versionId/comments", async (req, res) => {
    try {
      const portal = await storage.getPortalByToken(req.params.token);
      if (!portal) return res.status(404).json({ error: "Portal nije pronađen" });
      const versionId = parseInt(req.params.versionId);
      if (isNaN(versionId)) return res.status(400).json({ error: "Nevažeći ID" });
      const versions = await storage.getPortalVersions(portal.id);
      if (!versions.some(v => v.id === versionId)) return res.status(404).json({ error: "Verzija nije pronađena" });
      const comments = await storage.getPortalComments(versionId);
      res.json(comments);
    } catch (e) {
      console.error("[Portal] GET comments error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/portal/:token/versions/:versionId/comments", async (req, res) => {
    try {
      const portal = await storage.getPortalByToken(req.params.token);
      if (!portal) return res.status(404).json({ error: "Portal nije pronađen" });
      const versionId = parseInt(req.params.versionId);
      if (isNaN(versionId)) return res.status(400).json({ error: "Nevažeći ID" });
      const versions = await storage.getPortalVersions(portal.id);
      if (!versions.some(v => v.id === versionId)) return res.status(404).json({ error: "Verzija nije pronađena" });
      const { text, timestampSeconds } = req.body;
      if (!text?.trim()) return res.status(400).json({ error: "Komentar ne može biti prazan" });
      const comment = await storage.addPortalComment({
        versionId,
        authorName: portal.clientName,
        authorType: "client",
        timestampSeconds: parseInt(timestampSeconds) || 0,
        text: text.trim(),
      });
      res.json(comment);
    } catch (e) {
      console.error("[Portal] POST comment error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // --- Smart Links ---

  app.post("/api/admin/smart-links/fetch-meta", requireRole("producer", "marketing"), async (req, res) => {
    try {
      const { url } = req.body;
      if (!url) return res.status(400).json({ error: "URL je obavezan" });

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8000);

      const r = await fetch(
        `https://api.song.link/v1-alpha.1/links?url=${encodeURIComponent(url)}&userCountry=RS`,
        { signal: controller.signal }
      );
      clearTimeout(timeout);

      if (!r.ok) return res.status(400).json({ error: "Pesma nije pronađena. Proveri link." });

      const data = await r.json() as any;
      const entity = data.entitiesByUniqueId?.[data.entityUniqueId];
      const links = data.linksByPlatform ?? {};

      res.json({
        title: entity?.title ?? "",
        artist: entity?.artistName ?? "",
        coverUrl: entity?.thumbnailUrl ?? "",
        spotifyUrl: links.spotify?.url ?? "",
        youtubeUrl: links.youtube?.url ?? links.youtubeMusic?.url ?? "",
        appleMusicUrl: links.appleMusic?.url ?? "",
        soundcloudUrl: links.soundcloud?.url ?? "",
        tidalUrl: links.tidal?.url ?? "",
        deezerUrl: links.deezer?.url ?? "",
      });
    } catch (e: any) {
      if (e.name === "AbortError") return res.status(408).json({ error: "Zahtev je predugo trajao. Pokušaj ponovo." });
      res.status(500).json({ error: "Greška pri pretrazi pesme" });
    }
  });

  // Homepage "Odabrani radovi": the full ordered selection replaces the old one.
  app.put("/api/admin/smart-links/showcase", requireRole("producer", "marketing"), async (req, res) => {
    const parsed = z.object({
      items: z.array(z.object({
        id: z.number().int().positive(),
        credit: z.string().trim().max(60).nullable().optional(),
      })).max(12, "Najviše 12 pesama"),
    }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message || "Neispravni podaci" });
    const ids = parsed.data.items.map(i => i.id);
    if (new Set(ids).size !== ids.length) return res.status(400).json({ error: "Pesma je dodata dva puta" });
    try {
      await storage.setSmartLinkShowcase(parsed.data.items.map(i => ({ id: i.id, credit: i.credit || null })));
      res.json({ success: true });
    } catch (e) {
      console.error("[SmartLink] Showcase save error:", e);
      res.status(500).json({ error: "Čuvanje nije uspelo" });
    }
  });

  app.get("/api/admin/smart-links", requireRole("producer", "marketing"), async (_req, res) => {
    try {
      const links = await storage.getAllSmartLinks();
      res.json(links);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Minimal user list for the "Dodeli korisniku" dropdown - gated the same as
  // the other smart-link routes (producer/marketing), unlike /api/admin/users
  // (producer-only) which also exposes broader account fields.
  app.get("/api/admin/smart-links/assignable-users", requireRole("producer", "marketing"), async (_req, res) => {
    try {
      const allUsers = await storage.getAllUsers();
      res.json(allUsers.map(u => ({ id: u.id, username: u.username })));
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/admin/smart-links", requireRole("producer", "marketing"), async (req, res) => {
    try {
      const parsed = insertSmartLinkSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Nevažeći podaci" });
      const link = await storage.createSmartLink(parsed.data);
      res.json(link);
    } catch (e: any) {
      if (e?.code === "23505") return res.status(409).json({ error: "Slug već postoji. Izaberite drugi." });
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.patch("/api/admin/smart-links/:id", requireRole("producer", "marketing"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const parsed = insertSmartLinkSchema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Nevažeći podaci" });
      const before = await storage.getSmartLinkById(id);
      const link = await storage.updateSmartLink(id, parsed.data);
      if ("userId" in parsed.data && link.userId != null && link.userId !== before?.userId) {
        notifyUser(
          link.userId,
          "Dodeljen vam je smart link",
          `Sada možete da menjate cover i platform linkove za "${link.title}" iz svog dashboard-a.`
        );
      }
      res.json(link);
    } catch (e: any) {
      if (e?.code === "23505") return res.status(409).json({ error: "Slug već postoji. Izaberite drugi." });
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.delete("/api/admin/smart-links/:id", requireRole("producer", "marketing"), async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      await storage.deleteSmartLink(id);
      res.json({ ok: true });
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Upload cover image to Cloudinary for smart links. Gated to any verified user
  // (not just staff) because an assigned smart-link "owner" can also update their
  // cover from the dashboard - the actual DB write is ownership-checked separately
  // on PATCH /api/user/smart-links/:id, so a loose gate here is safe.
  app.post("/api/upload/smart-link-cover", requireVerifiedEmail, uploadRateLimiter, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije pronađen" });
      const buf = req.file.buffer;
      const type = await fileTypeFromBuffer(buf);
      if (!type || !type.mime.startsWith("image/")) return res.status(400).json({ error: "Samo slike su dozvoljene" });
      const url = await uploadImageToCloudinary(buf, "studioleflow/smart-links", `smart_cover_${Date.now()}`);
      res.json({ url });
    } catch {
      res.status(500).json({ error: "Greška pri uploadu slike" });
    }
  });

  // User-facing: smart links the caller has been assigned as "owner" of by an
  // admin/producer (see PATCH /api/admin/smart-links/:id above, which sets
  // userId). The owner may edit their own cover/title/artist/platform URLs,
  // but never the slug (would break already-shared links/QR codes) or userId.
  app.get("/api/user/smart-links", requireVerifiedEmail, async (req, res) => {
    try {
      const links = await storage.getSmartLinksByUserId(req.jwtUser!.id);
      res.json(links);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.patch("/api/user/smart-links/:id", requireVerifiedEmail, async (req, res) => {
    try {
      const id = parseInt(req.params.id);
      if (isNaN(id)) return res.status(400).json({ error: "Nevažeći ID" });
      const link = await storage.getSmartLinkById(id);
      if (!link) return res.status(404).json({ error: "Link nije pronađen" });
      if (link.userId !== req.jwtUser!.id) return res.status(403).json({ error: "Nemate pristup ovom linku" });

      const ownerEditableSchema = insertSmartLinkSchema
        .pick({ title: true, artist: true, coverUrl: true, spotifyUrl: true, youtubeUrl: true, appleMusicUrl: true, soundcloudUrl: true, tidalUrl: true, deezerUrl: true })
        .partial()
        .extend({
          // Unlike admin (staff, trusted), a regular owner's cover must come from
          // the upload endpoint (Cloudinary) - not an arbitrary external image URL
          // on a public brand page.
          coverUrl: z.string().refine(v => !v || v.includes("res.cloudinary.com"), "Cover mora biti otpremljen kroz upload dugme").optional().nullable(),
        });
      const parsed = ownerEditableSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: parsed.error.errors[0]?.message ?? "Nevažeći podaci" });

      const updated = await storage.updateSmartLink(id, parsed.data);
      res.json(updated);
    } catch {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Public: lightweight list of all smart links, for the music.studioleflow.com
  // root hub page (no click stats/platform URLs - those are admin-only fields).
  // Public: "Odabrani radovi" carousel on the homepage, in the order staff set.
  app.get("/api/smart-links/showcase", async (_req, res) => {
    try {
      const links = await storage.listShowcaseSmartLinks();
      res.json(links.map(l => ({ slug: l.slug, title: l.title, artist: l.artist, coverUrl: l.coverUrl, credit: l.showcaseCredit })));
    } catch (e) {
      console.error("[SmartLink] Showcase list error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/smart-links", async (req, res) => {
    try {
      // music.studioleflow.com lists every song; ?featured=1 is the main site's header card,
      // which shows only songs staff picked (not every client's release). No click stats here.
      const links = await storage.listPublicSmartLinks(req.query.featured === "1");
      res.json(links.map(l => ({ slug: l.slug, title: l.title, artist: l.artist, coverUrl: l.coverUrl })));
    } catch (e: any) {
      console.error("[SmartLink] List error:", e?.message);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Public: get smart link by slug
  app.get("/api/l/:slug", async (req, res) => {
    try {
      const link = await storage.getSmartLinkBySlug(req.params.slug);
      if (!link) {
        console.log(`[SmartLink] 404 slug="${req.params.slug}"`);
        return res.status(404).json({ error: `Link nije pronađen (slug: ${req.params.slug})` });
      }
      res.json(link);
    } catch (e: any) {
      console.error(`[SmartLink] 500 slug="${req.params.slug}":`, e?.message);
      res.status(500).json({ error: `Greška na serveru: ${e?.message ?? "nepoznata greška"}` });
    }
  });

  // Public: record a click on a platform
  app.post("/api/l/:slug/click", async (req, res) => {
    try {
      const link = await storage.getSmartLinkBySlug(req.params.slug);
      if (!link) return res.status(404).json({ error: "Link nije pronađen" });
      const { platform } = req.body;
      const allowed = ["spotify", "youtube", "apple_music", "soundcloud", "tidal", "deezer"];
      if (!platform || !allowed.includes(platform)) return res.status(400).json({ error: "Nevažeća platforma" });
      await storage.recordSmartLinkClick(link.id, platform, getClientIp(req));
      res.json({ ok: true });
    } catch (error) {
      console.error("Greška pri beleženju klika na smart linku:", error);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // OG meta tag handler for smart links, served from the music.studioleflow.com
  // subdomain (no /l/ prefix) - returns server-rendered HTML to social crawlers
  // so Instagram/WhatsApp/Discord show a rich link preview with cover art.
  // Real users get next() → SPA handles rendering as normal (see App.tsx's
  // hostname-based routing for the music.studioleflow.com subdomain).
  const CRAWLER_UA = /facebookexternalhit|Twitterbot|LinkedInBot|Slackbot|TelegramBot|WhatsApp|Instagram|Pinterest|Googlebot|bingbot|Discordbot|Applebot|vkShare|Iframely|Embedly/i;
  const LINK_SUBDOMAIN = "music.studioleflow.com";

  function escOg(s: string): string {
    return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function ogImageUrl(coverUrl: string | null | undefined, appUrl: string): string {
    if (!coverUrl) return `${appUrl}/leflow-logo-white.png`;
    // Inject Cloudinary transformation for 1200×630 OG image
    if (coverUrl.includes("res.cloudinary.com")) {
      return coverUrl.replace("/upload/", "/upload/w_1200,h_630,c_fill,g_center,q_auto,f_auto/");
    }
    return coverUrl;
  }

  function platformList(link: any): string {
    const names: string[] = [];
    if (link.spotifyUrl) names.push("Spotify");
    if (link.appleMusicUrl) names.push("Apple Music");
    if (link.youtubeUrl) names.push("YouTube");
    if (link.soundcloudUrl) names.push("SoundCloud");
    if (link.tidalUrl) names.push("Tidal");
    if (link.deezerUrl) names.push("Deezer");
    if (!names.length) return "Slušaj na svim platformama";
    if (names.length === 1) return `Slušaj na ${names[0]}`;
    return `Slušaj na ${names.slice(0, -1).join(", ")} i ${names[names.length - 1]}`;
  }

  // Legacy /l/:slug path (main domain) → 301 redirect to the canonical
  // music.studioleflow.com/:slug subdomain. Keeps old shared links working.
  app.get("/l/:slug", (req, res, next) => {
    if (req.hostname === LINK_SUBDOMAIN) return next();
    res.redirect(301, `https://${LINK_SUBDOMAIN}/${encodeURIComponent(req.params.slug)}`);
  });

  app.get("/:slug", async (req, res, next) => {
    if (req.hostname !== LINK_SUBDOMAIN) return next();
    if (!CRAWLER_UA.test(req.headers["user-agent"] ?? "")) return next();
    try {
      const link = await storage.getSmartLinkBySlug(req.params.slug);
      if (!link) return next();
      const appUrl = `https://${LINK_SUBDOMAIN}`;
      const pageUrl = `${appUrl}/${link.slug}`;
      const title = escOg(`${link.title} - ${link.artist}`);
      const desc = escOg(`${platformList(link)} - Studio LeFlow`);
      const img = escOg(ogImageUrl(link.coverUrl, "https://studioleflow.com"));
      res.setHeader("Content-Type", "text/html; charset=utf-8");
      res.setHeader("Cache-Control", "public, max-age=3600");
      res.send(`<!DOCTYPE html>
<html lang="sr">
<head>
<meta charset="UTF-8">
<title>${title}</title>
<meta name="description" content="${desc}">
<meta property="og:type" content="music.song">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:image" content="${img}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:url" content="${escOg(pageUrl)}">
<meta property="og:site_name" content="Studio LeFlow">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}">
<meta name="twitter:image" content="${img}">
</head>
<body><script>location.replace(${JSON.stringify(pageUrl)})</script></body>
</html>`);
    } catch {
      next();
    }
  });

  app.post("/api/portal/:token/versions/:versionId/approve", async (req, res) => {
    try {
      const portal = await storage.getPortalByToken(req.params.token);
      if (!portal) return res.status(404).json({ error: "Portal nije pronađen" });
      const versionId = parseInt(req.params.versionId);
      if (isNaN(versionId)) return res.status(400).json({ error: "Nevažeći ID" });
      // Version IDs are sequential - make sure this version belongs to the portal
      // the token resolved to, or one client could approve another client's track.
      const versions = await storage.getPortalVersions(portal.id);
      if (!versions.some(v => v.id === versionId)) return res.status(404).json({ error: "Verzija nije pronađena" });
      await storage.approvePortalVersion(versionId, portal.clientName);
      res.json({ ok: true });
    } catch (e) {
      console.error("[Portal] POST approve error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── Community Feed ────────────────────────────────────────────────────────

  app.get("/api/posts", requireNotBanned, async (req, res) => {
    try {
      const limit = Math.min(Number(req.query.limit) || 30, 50);
      const offset = Number(req.query.offset) || 0;
      const viewerId = req.jwtUser?.id;
      const feedPosts = await storage.getPosts(viewerId, limit, offset);
      res.json(feedPosts);
    } catch (e) {
      console.error("[Feed] GET /api/posts error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/posts/user/:userId", requireNotBanned, async (req, res) => {
    try {
      const userId = parseInt(req.params.userId, 10);
      if (isNaN(userId)) return res.status(400).json({ error: "Nevažeći ID korisnika" });
      const viewerId = req.jwtUser?.id;
      const userPosts = await storage.getPostsByUser(userId, viewerId);
      res.json(userPosts);
    } catch (e) {
      console.error("[Feed] GET /api/posts/user/:userId error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/posts", requireNotBanned, async (req, res) => {
    try {
      const userId = req.jwtUser!.id;
      const { type, content, audioUrl, imageUrl, collabTag } = req.body;
      const validTypes = ["status", "audio", "image", "collab"];
      if (!type || !validTypes.includes(type)) return res.status(400).json({ error: "Nevažeći tip objave" });
      if (type === "status" && (!content || content.trim().length === 0)) return res.status(400).json({ error: "Status ne može biti prazan" });
      if (content && content.length > 1000) return res.status(400).json({ error: "Tekst ne može biti duži od 1000 karaktera" });
      const post = await storage.createPost({ userId, type, content: content?.trim(), audioUrl, imageUrl, collabTag });
      res.status(201).json(post);
    } catch (e) {
      console.error("[Feed] POST /api/posts error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.delete("/api/posts/:id", requireNotBanned, async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      if (isNaN(postId)) return res.status(400).json({ error: "Nevažeći ID objave" });
      const userId = req.jwtUser!.id;
      const deleted = await storage.deletePost(postId, userId);
      if (!deleted) return res.status(404).json({ error: "Objava nije pronađena ili nemate dozvolu" });
      res.json({ ok: true });
    } catch (e) {
      console.error("[Feed] DELETE /api/posts/:id error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/posts/:id/like", requireNotBanned, async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      if (isNaN(postId)) return res.status(400).json({ error: "Nevažeći ID objave" });
      const userId = req.jwtUser!.id;
      const result = await storage.togglePostLike(postId, userId);
      res.json(result);

      // Notify post owner (only on like, not unlike)
      if (result.liked) {
        const allPosts = await storage.getPosts(undefined, 1000, 0);
        const post = allPosts.find(p => p.id === postId);
        if (post && post.userId !== userId) {
          const liker = await storage.getUser(userId);
          const notif = await storage.createNotification({
            userId: post.userId,
            fromUserId: userId,
            type: "like",
            postId,
            message: `${liker?.username ?? "Neko"} je lajkovao tvoju objavu`,
          });
          broadcastToUser(post.userId, { type: "feed_notification", notification: { ...notif, fromUsername: liker?.username ?? null, fromAvatarUrl: liker?.avatarUrl ?? null } });
          sendPushToUserIfOffline(post.userId, { title: "Zajednica", body: notif.message, url: "/zajednica", tag: `post-${postId}`, category: "community" });
        }
      }
    } catch (e) {
      console.error("[Feed] POST /api/posts/:id/like error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/posts/:id/comments", requireNotBanned, async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      if (isNaN(postId)) return res.status(400).json({ error: "Nevažeći ID objave" });
      const postComments = await storage.getPostComments(postId);
      res.json(postComments);
    } catch (e) {
      console.error("[Feed] GET /api/posts/:id/comments error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/posts/:id/comments", requireNotBanned, async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      if (isNaN(postId)) return res.status(400).json({ error: "Nevažeći ID objave" });
      const userId = req.jwtUser!.id;
      const { content } = req.body;
      if (!content || content.trim().length === 0) return res.status(400).json({ error: "Komentar ne može biti prazan" });
      if (content.length > 500) return res.status(400).json({ error: "Komentar ne može biti duži od 500 karaktera" });
      const comment = await storage.createPostComment({ postId, userId, content: content.trim() });
      res.status(201).json(comment);

      // Notify post owner + mentioned users
      const allPosts = await storage.getPosts(undefined, 1000, 0);
      const post = allPosts.find(p => p.id === postId);
      const commenter = await storage.getUser(userId);
      if (post && post.userId !== userId) {
        const notif = await storage.createNotification({
          userId: post.userId,
          fromUserId: userId,
          type: "comment",
          postId,
          message: `${commenter?.username ?? "Neko"} je komentarisao tvoju objavu`,
        });
        broadcastToUser(post.userId, { type: "feed_notification", notification: { ...notif, fromUsername: commenter?.username ?? null, fromAvatarUrl: commenter?.avatarUrl ?? null } });
        sendPushToUserIfOffline(post.userId, { title: "Zajednica", body: notif.message, url: "/zajednica", tag: `post-${postId}`, category: "community" });
      }
      // Mentions: @username
      const mentions = [...content.matchAll(/@(\w+)/g)].map(m => m[1]);
      for (const mentionedName of mentions) {
        const mentioned = await storage.getUserByUsername(mentionedName);
        if (mentioned && mentioned.id !== userId && mentioned.id !== post?.userId) {
          const notif = await storage.createNotification({
            userId: mentioned.id,
            fromUserId: userId,
            type: "mention",
            postId,
            message: `${commenter?.username ?? "Neko"} te pomenuo u komentaru`,
          });
          broadcastToUser(mentioned.id, { type: "feed_notification", notification: { ...notif, fromUsername: commenter?.username ?? null, fromAvatarUrl: commenter?.avatarUrl ?? null } });
          sendPushToUserIfOffline(mentioned.id, { title: "Zajednica", body: notif.message, url: "/zajednica", tag: `post-${postId}`, category: "community" });
        }
      }
    } catch (e) {
      console.error("[Feed] POST /api/posts/:id/comments error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.delete("/api/posts/:postId/comments/:commentId", requireNotBanned, async (req, res) => {
    try {
      const commentId = parseInt(req.params.commentId, 10);
      if (isNaN(commentId)) return res.status(400).json({ error: "Nevažeći ID komentara" });
      const userId = req.jwtUser!.id;
      const deleted = await storage.deletePostComment(commentId, userId);
      if (!deleted) return res.status(404).json({ error: "Komentar nije pronađen" });
      res.json({ ok: true });
    } catch (e) {
      console.error("[Feed] DELETE comment error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.delete("/api/admin/posts/:id", requireRole("producer"), async (req, res) => {
    try {
      const postId = parseInt(req.params.id, 10);
      if (isNaN(postId)) return res.status(400).json({ error: "Nevažeći ID objave" });
      const deleted = await storage.deletePostAdmin(postId);
      if (!deleted) return res.status(404).json({ error: "Objava nije pronađena" });
      res.json({ ok: true });
    } catch (e) {
      console.error("[Feed] DELETE admin post error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/upload/post-image", uploadRateLimiter, requireNotBanned, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije priložen" });
      const buf = req.file.buffer;
      const ft = await fileTypeFromBuffer(buf);
      if (!ft || !["image/jpeg", "image/png", "image/webp", "image/gif"].includes(ft.mime)) {
        return res.status(400).json({ error: "Dozvoljena su samo JPEG, PNG, WebP i GIF fajlovi" });
      }
      const userId = req.jwtUser!.id;
      const url = await uploadRawImageToCloudinary(buf, "studioleflow/posts", `post_${userId}_${Date.now()}`);
      res.json({ url });
    } catch (e) {
      console.error("[Upload] post-image error:", e);
      res.status(500).json({ error: "Greška pri otpremanju slike" });
    }
  });

  app.post("/api/upload/post-audio", uploadRateLimiter, requireNotBanned, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) return res.status(400).json({ error: "Fajl nije priložen" });
      const buf = req.file.buffer;
      const ft = await fileTypeFromBuffer(buf);
      if (!ft || !["audio/mpeg", "audio/wav", "audio/ogg", "audio/aac", "audio/flac"].includes(ft.mime)) {
        return res.status(400).json({ error: "Dozvoljena su samo MP3, WAV, OGG, AAC i FLAC fajlovi" });
      }
      const userId = req.jwtUser!.id;
      const url = await uploadAudioToCloudinary(buf, "studioleflow/posts", `post_audio_${userId}_${Date.now()}`);
      res.json({ url });
    } catch (e) {
      console.error("[Upload] post-audio error:", e);
      res.status(500).json({ error: "Greška pri otpremanju audio fajla" });
    }
  });

  // ─── Notifications ────────────────────────────────────────────────────────

  app.get("/api/notifications", requireNotBanned, async (req, res) => {
    try {
      const notifs = await storage.getNotifications(req.jwtUser!.id);
      res.json(notifs);
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/notifications/unread-count", requireNotBanned, async (req, res) => {
    try {
      const count = await storage.getUnreadNotificationCount(req.jwtUser!.id);
      res.json({ count });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.post("/api/notifications/mark-read", requireNotBanned, async (req, res) => {
    try {
      await storage.markNotificationsRead(req.jwtUser!.id);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // ─── Verified artist + collab ─────────────────────────────────────────────

  app.patch("/api/admin/users/:id/verified", requireRole("producer"), async (req, res) => {
    try {
      const userId = parseInt(req.params.id, 10);
      const { value } = req.body;
      if (typeof value !== "boolean") return res.status(400).json({ error: "value mora biti boolean" });
      await storage.setVerifiedArtist(userId, value);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.patch("/api/me/collab", requireNotBanned, async (req, res) => {
    try {
      const { available } = req.body;
      if (typeof available !== "boolean") return res.status(400).json({ error: "available mora biti boolean" });
      await storage.setAvailableForCollab(req.jwtUser!.id, available);
      res.json({ ok: true });
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Opt-in public artist page. Only verified artists can turn it on; the bio is
  // plain text (rendered as text, never HTML).
  app.patch("/api/me/public-profile", requireVerifiedEmail, async (req, res) => {
    try {
      const { publicProfile, bio } = req.body ?? {};
      if (typeof publicProfile !== "boolean") return res.status(400).json({ error: "Nevažeći zahtev" });
      if (bio != null && (typeof bio !== "string" || bio.length > 300)) return res.status(400).json({ error: "Biografija može imati najviše 300 karaktera" });
      if (publicProfile && !req.jwtUser!.isVerifiedArtist) {
        return res.status(403).json({ error: "Javni profil je dostupan verifikovanim izvođačima" });
      }
      await storage.setPublicProfile(req.jwtUser!.id, publicProfile, bio?.trim() || null);
      res.json({ success: true });
    } catch (e) {
      console.error("[Profile] public-profile error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/public/artists/:username", async (req, res) => {
    try {
      const artist = await storage.getPublicArtist(req.params.username);
      if (!artist) return res.status(404).json({ error: "Profil nije pronađen" });
      res.json(artist);
    } catch (e) {
      console.error("[Profile] public artist error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  // Earned-rank progress for the dashboard (ranks themselves are upgraded by
  // the hourly job in engagement-jobs.ts, never on this read)
  app.get("/api/me/activity", requireNotBanned, async (req, res) => {
    try {
      const points = await getActivityPoints(req.jwtUser!.id);
      const rank = req.jwtUser!.rank;
      const next = rank === "user" ? { rank: "vip", label: "VIP", at: RANK_THRESHOLDS.vip }
        : rank === "vip" ? { rank: "legend", label: "Legenda", at: RANK_THRESHOLDS.legend }
        : null;
      res.json({ points, rank, earnedRank: rankForPoints(points), next, rules: POINT_RULES, perks: RANK_PERKS, rankLocked: req.jwtUser!.rankLocked });
    } catch (e) {
      console.error("[Activity] error:", e);
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  app.get("/api/collab-users", requireNotBanned, async (req, res) => {
    try {
      const collabUsers = await storage.getCollabUsers();
      res.json(collabUsers);
    } catch (e) {
      res.status(500).json({ error: "Greška na serveru" });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}

function getWeekStart(date?: Date): string {
  const belgrade = new Date((date ?? new Date()).toLocaleString('en-US', { timeZone: 'Europe/Belgrade' }));
  const day = belgrade.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  belgrade.setDate(belgrade.getDate() + diff);
  return new Intl.DateTimeFormat('sv', { timeZone: 'Europe/Belgrade' }).format(belgrade);
}
