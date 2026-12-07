// Fictional data for demo mode (/demo). Every name, email and number here is
// invented - nothing comes from the real database. Dates are relative to now
// so the demo never looks stale.

const DAY = 86_400_000;
const ago = (days: number, hours = 0) => new Date(Date.now() - days * DAY - hours * 3_600_000).toISOString();
const ahead = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const dateOnly = (iso: string) => iso.slice(0, 10);

export const DEMO_USER = {
  id: 1,
  username: "demo.admin",
  email: "demo@example.com",
  role: "admin",
  rank: "legend",
  rankLocked: false,
  banned: false,
  termsAccepted: true,
  emailVerified: true,
  avatarUrl: null,
  avatarFrameUntil: null,
  notificationPrefs: {},
  referralCode: "DEMO2026",
  lastSeen: ago(0),
  phoneVerifiedAt: null,
  isVerifiedArtist: true,
  availableForCollab: false,
  publicProfile: false,
  bio: "",
  createdAt: ago(420),
};

const NAMES = ["nina.beats", "marko.vox", "dj.sava", "lena.k", "tamara.mc", "luka.prod", "ivan.rap", "sara.voice", "ognjen.gtr", "jovana.lyrics", "filip.808", "maja.sings"];

export const USERS = [
  DEMO_USER,
  ...NAMES.map((username, i) => ({
    ...DEMO_USER,
    id: i + 2,
    username,
    email: `${username.replace(/[^a-z]/g, "")}@example.com`,
    role: i === 4 ? "producer" : "user",
    rank: i % 5 === 0 ? "vip" : i === 7 ? "legend" : "user",
    isVerifiedArtist: i % 3 === 0,
    availableForCollab: i % 2 === 0,
    publicProfile: true,
    referralCode: `REF${100 + i}`,
    banned: i === 10,
    emailVerified: i !== 11,
    lastSeen: ago(i % 6, i),
    createdAt: ago(30 + i * 23),
  })),
];

const user = (id: number) => USERS.find(u => u.id === id)!;

// ─── Studio work ────────────────────────────────────────────────────────────
const JOB_SEED: Array<[string, number, string, number]> = [
  ["Ponoć na Dorćolu - singl", 2, "mix", 3],
  ["Bez reči (akustična verzija)", 9, "revizija", 1],
  ["EP Sever - 4 pesme", 3, "snimanje", 6],
  ["Leto 26", 5, "mastering", 2],
  ["Reklama za festival (voice over)", 8, "isporuceno", 15],
  ["Prvi demo", 12, "novi_upit", 0],
  ["Trap instrumental za Jovanu", 11, "mix", 9],
  ["Duet - Tamo gde reka staje", 6, "novi_upit", 1],
  ["Podkast intro i outro", 10, "isporuceno", 31],
];

export const JOBS = JOB_SEED.map(([title, userId, stage, days], i) => ({
  id: 100 + i,
  title,
  userId,
  stage,
  contractId: i % 3 === 0 ? 300 + i : null,
  invoiceId: i % 2 === 0 ? 400 + i : null,
  portalId: i < 4 ? 500 + i : null,
  notes: i === 0 ? "Klijent želi topliji vokal u refrenu." : null,
  deliveryDate: stage === "isporuceno" ? null : dateOnly(ahead(3 + i * 2)),
  createdAt: ago(days + 10),
  updatedAt: ago(days),
  username: user(userId).username,
  avatarUrl: null,
  contractNumber: i % 3 === 0 ? `LF-2026-00${40 + i}` : null,
  invoiceNumber: i % 2 === 0 ? `R-2026-0${120 + i}` : null,
  brief: { description: "Moderan pop zvuk, referenca je zvuk sa poslednjeg albuma koji smo radili. Vokal napred, bas topao.", referenceLinks: ["https://example.com/referenca"] },
}));

const JOB_ANALYTICS = {
  avgDaysByStage: [
    { stage: "novi_upit", avgDays: 1.2, sampleCount: 24 },
    { stage: "snimanje", avgDays: 4.5, sampleCount: 19 },
    { stage: "mix", avgDays: 3.8, sampleCount: 18 },
    { stage: "mastering", avgDays: 1.6, sampleCount: 17 },
    { stage: "revizija", avgDays: 2.1, sampleCount: 12 },
  ],
  stuckJobs: [{ jobId: 106, title: "Trap instrumental za Jovanu", stage: "mix", daysInStage: 9 }],
};

const CONTRACT_TYPES = ["mix_master", "copyright_transfer", "instrumental_sale"] as const;
export const CONTRACTS = [2, 3, 5, 9, 11, 6].map((uid, i) => ({
  id: 300 + i,
  contractNumber: `LF-2026-00${40 + i}`,
  contractType: CONTRACT_TYPES[i % 3],
  contractData: { clientName: user(uid).username, songTitle: JOB_SEED[i]?.[0] ?? "Pesma" },
  pdfPath: null,
  clientEmail: user(uid).email,
  verificationHash: `demo${i}`,
  createdAt: ago(5 + i * 12),
  createdBy: 1,
  userId: uid,
  username: user(uid).username,
}));

// Invoices stay empty on purpose: even invented amounts would read as the
// studio's prices, and prices are never shown (owner rule).
// ─── Smart links ────────────────────────────────────────────────────────────
const LINK_SEED: Array<[string, string, number, number]> = [
  ["Ponoć na Dorćolu", "nina.beats", 2, 1840],
  ["Leto 26", "lena.k", 5, 962],
  ["Sever", "dj.sava", 4, 611],
  ["Bez reči", "sara.voice", 9, 274],
  ["Tamo gde reka staje", "tamara.mc", 6, 88],
];
export const SMART_LINKS = LINK_SEED.map(([title, artist, userId, clicks], i) => {
  const unique = Math.round(clicks * 0.71);
  return {
    id: 600 + i,
    slug: title.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-"),
    title,
    artist,
    coverUrl: "",
    spotifyUrl: "https://example.com/spotify",
    youtubeUrl: "https://example.com/youtube",
    appleMusicUrl: i % 2 ? "" : "https://example.com/apple",
    soundcloudUrl: "",
    tidalUrl: "",
    deezerUrl: i === 0 ? "https://example.com/deezer" : "",
    userId,
    featured: i === 0,
    createdAt: ago(10 + i * 20),
    totalClicks: clicks,
    uniqueClicks: unique,
    clicksByPlatform: { spotify: Math.round(clicks * 0.55), youtube: Math.round(clicks * 0.3), apple_music: Math.round(clicks * 0.15) },
    uniqueByPlatform: { spotify: Math.round(unique * 0.55), youtube: Math.round(unique * 0.3), apple_music: Math.round(unique * 0.15) },
    weekUnique: Math.round(unique / 9),
    prevWeekUnique: Math.round(unique / 11),
  };
});

// ─── Client portal ──────────────────────────────────────────────────────────
export const PORTALS = JOBS.slice(0, 4).map((j, i) => ({
  id: 500 + i,
  name: j.title,
  clientName: j.username,
  shareToken: `demo-portal-${i}`,
  createdBy: 1,
  createdAt: j.createdAt,
  versionsCount: 1 + (i % 3),
  unresolvedComments: i === 0 ? 3 : i === 1 ? 1 : 0,
}));

const portalVersions = (portalId: number) =>
  Array.from({ length: 1 + ((portalId - 500) % 3) }, (_, v) => ({
    id: portalId * 10 + v,
    portalId,
    versionName: `Mix v${v + 1}`,
    audioUrl: "",
    approved: false,
    approvedAt: null,
    approvedByName: null,
    createdAt: ago(8 - v * 2),
    commentCount: v === 0 ? 3 : 0,
  }));

const portalComments = (versionId: number) => [
  { id: versionId * 10 + 1, versionId, timestampSeconds: 42, text: "Vokal malo glasniji u prvom refrenu.", authorType: "client", authorName: "Klijent", resolved: false, createdAt: ago(3) },
  { id: versionId * 10 + 2, versionId, timestampSeconds: 102, text: "Ovde bi bas mogao da bude puniji.", authorType: "client", authorName: "Klijent", resolved: false, createdAt: ago(3) },
  { id: versionId * 10 + 3, versionId, timestampSeconds: 150, text: "Dodao sam malo reverba na back vokale.", authorType: "producer", authorName: "Studio", resolved: true, createdAt: ago(2) },
];

// ─── Content ────────────────────────────────────────────────────────────────
const NEWS = [
  ["Otvoreni termini za januar", "published", 2],
  ["Kako da pripremite pesmu za snimanje", "published", 9],
  ["Novi mikrofon u studiju", "draft", 0],
].map(([title, status, days], i) => ({
  id: 700 + i,
  title,
  slug: String(title).toLowerCase().replace(/[^a-z]+/g, "-"),
  excerpt: "Kratak opis članka za listu vesti.",
  content: "<p>Tekst članka.</p>",
  coverImage: null,
  tags: "studio",
  seoTitle: null,
  seoDescription: null,
  seoKeywords: null,
  category: "studio",
  smartLinkSlug: null,
  status,
  publishedAt: status === "published" ? ago(Number(days)) : null,
  createdAt: ago(Number(days) + 1),
  updatedAt: ago(Number(days)),
  authorUsername: "demo.admin",
}));

const TESTIMONIALS = [
  [9, 104, "Sve je bilo profesionalno i brzo, a zvuk je tačno ono što sam zamišljala.", "approved"],
  [12, 108, "Odlična saradnja, preporučujem svima koji snimaju prvi put.", "pending"],
  [5, 103, "Master zvuči glasno i čisto na svim platformama.", "approved"],
].map(([userId, jobId, text, status], i) => ({
  id: 800 + i,
  userId,
  jobId,
  text,
  status,
  createdAt: ago(4 + i * 6),
  username: user(Number(userId)).username,
  avatarUrl: null,
  jobTitle: JOBS.find(j => j.id === jobId)?.title ?? "Pesma",
}));

const PROJECTS = [
  ["Noćna vožnja", "Pop", 2, true, 48],
  ["Kiša nad Zemunom", "R&B", 9, true, 37],
  ["Beton", "Hip-hop", 8, true, 29],
  ["Svetla grada", "Elektronska", 4, false, 0],
  ["Poslednji voz", "Rok", 10, false, 0],
].map(([title, genre, userId, approved, votes], i) => ({
  id: 900 + i,
  title,
  description: "Demo pesma za giveaway.",
  genre,
  mp3Url: "",
  userId,
  uploadDate: ago(3 + i * 4),
  votesCount: votes,
  currentMonth: new Date().toISOString().slice(0, 7),
  approved,
  username: user(Number(userId)).username,
  status: "in_progress",
}));

// ─── Shop, game, newsletter ─────────────────────────────────────────────────
const SHOP_ITEMS = [
  { id: 1, kind: "studio_voucher", title: "10% popusta na mix", description: "Važi 60 dana.", priceSc: 400, percentOff: 10, durationDays: null, monthlyStock: 5, active: true, sortOrder: 1, soldThisMonth: 2 },
  { id: 2, kind: "studio_voucher", title: "20% popusta na snimanje", description: "Važi 60 dana.", priceSc: 900, percentOff: 20, durationDays: null, monthlyStock: 2, active: true, sortOrder: 2, soldThisMonth: 1 },
  { id: 3, kind: "avatar_frame", title: "Hrastov ram za avatar", description: null, priceSc: 150, percentOff: null, durationDays: 30, monthlyStock: null, active: true, sortOrder: 3, soldThisMonth: 7 },
];

const ECONOMY = {
  month: new Date().toISOString().slice(0, 7),
  issuedByReason: { game_correct: 4200, spin: 1850, referral: 600, streak: 900 },
  spentMonth: 3150,
  outstanding: 18400,
  holders: 64,
  purchasesMonth: [{ title: "10% popusta na mix", count: 2, sc: 800 }, { title: "Hrastov ram za avatar", count: 7, sc: 1050 }],
  vouchers: { issuedMonth: 3, redeemedMonth: 1, issuedAll: 27, redeemedAll: 15, open: 9, expired: 3 },
  referrals: { pending: 4, verified: 11, rejected: 2 },
};

const VOUCHERS = [3, 6, 9].map((uid, i) => ({
  id: 1000 + i,
  code: `LF-DEMO-${i + 1}`,
  type: "percent",
  title: i ? "10% popusta na mix" : "20% popusta na snimanje",
  userId: uid,
  username: user(uid).username,
  email: user(uid).email,
  expiresAt: ahead(30 + i * 10),
  redeemedAt: i === 2 ? ago(1) : null,
  createdAt: ago(10 + i),
}));

const ANTI_ABUSE = {
  date: dateOnly(ago(0)),
  hasChallenge: true,
  players: [2, 3, 6, 9, 12].map((uid, i) => ({
    userId: uid, username: user(uid).username, listensUsed: 1 + (i % 3), answered: i !== 4,
    correct: i === 4 ? null : i % 2 === 0, answer: i === 4 ? null : "Demo izvođač - Demo pesma", guessedAt: i === 4 ? null : ago(0, 5 - i),
  })),
  spins: [3, 5].map((uid, i) => ({ userId: uid, username: user(uid).username, reward: "coins", title: `${20 + i * 30} Studio Coins`, createdAt: ago(0, 2 + i) })),
  sharedIps: [],
  switches: { gameIpLimit: true, spinIpLimit: true, phoneRequired: false, phoneConfigured: false },
};

const SUBSCRIBERS = Array.from({ length: 14 }, (_, i) => ({
  id: 1100 + i,
  email: `pretplatnik${i + 1}@example.com`,
  status: i < 11 ? "confirmed" : "pending",
  confirmationToken: null,
  confirmedAt: i < 11 ? ago(5 + i * 7) : null,
  subscribedAt: ago(5 + i * 7),
  unsubscribedAt: null,
}));

const ERRORS = [
  { id: 1, source: "client", message: "Slika se nije učitala na profilu", stack: null, route: "/u/:username", status: null, count: 3, lastUserId: null, firstSeen: ago(6), lastSeen: ago(1), resolvedAt: null },
  { id: 2, source: "server", message: "Isteklo vreme za upload", stack: null, route: "POST /api/upload/song", status: 504, count: 1, lastUserId: 5, firstSeen: ago(12), lastSeen: ago(12), resolvedAt: ago(10) },
];

function calendar(search: URLSearchParams) {
  const now = new Date();
  const year = Number(search.get("year")) || now.getFullYear();
  const month = Number(search.get("month")) || now.getMonth() + 1;
  const days = new Date(year, month, 0).getDate();
  const statuses = ["green", "green", "yellow", "red", "blue", null, "green"] as const;
  return Array.from({ length: days }, (_, d) => ({
    date: `${year}-${String(month).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`,
    status: statuses[(d * 3) % statuses.length],
    note: d % 9 === 0 ? "Snimanje vokala" : null,
  }));
}

// ─── Router ─────────────────────────────────────────────────────────────────
type Fixture = { status: number; body: unknown };
// admin Flowline tab (invented accounts; no prices anywhere)
const aheadH = (days: number, hours = 0) => new Date(Date.now() + days * DAY + hours * 3_600_000).toISOString();
const FLOWLINE = {
  config: { streaming: true, trialEnabled: true, trialMinutes: 60, trialsPerNetwork: 2, maxListeners: 10, deviceMoveDays: 30 },
  stats: { licences: 3, trials: 1, expiringSoon: 1, trials7: 4, trials30: 9, live: 1, listeners: 2 },
  sessions: [
    { id: "k7m2qx9a", ownerId: 101, ownerName: "beatsbymilos", startedAt: ago(0, 0.4), online: true, listeners: ["nina.vox", "lazar_mc"], allowed: 3, note: "sad ide verzija B", muted: false, url: "https://studioleflow.com/flowline/k7m2qx9a" },
  ],
  accounts: [
    { id: 101, username: "beatsbymilos", email: "milos@primer.rs", until: ahead(160), active: true, trial: false, daysLeft: 160, minutesLeft: 230400, trialStartedAt: ago(40), deviceBoundAt: ago(39) },
    { id: 102, username: "studio.krug", email: "krug@primer.rs", until: ahead(5), active: true, trial: false, daysLeft: 5, minutesLeft: 7200, trialStartedAt: null, deviceBoundAt: ago(85) },
    { id: 103, username: "mix_by_ana", email: "ana@primer.rs", until: aheadH(0, 0.6), active: true, trial: true, daysLeft: 1, minutesLeft: 36, trialStartedAt: ago(0, 0.4), deviceBoundAt: ago(0, 0.4) },
    { id: 104, username: "dj.vuk", email: "vuk@primer.rs", until: ahead(300), active: true, trial: false, daysLeft: 300, minutesLeft: 432000, trialStartedAt: null, deviceBoundAt: null },
    { id: 105, username: "producer_lena", email: "lena@primer.rs", until: ago(3), active: false, trial: true, daysLeft: 0, minutesLeft: 0, trialStartedAt: ago(3, 1), deviceBoundAt: ago(3, 1) },
  ],
  refusals: [
    { at: ago(0, 2), userId: 110, username: "lena2", reason: "taken" },
    { at: ago(1, 5), userId: 111, username: "probni_nalog", reason: "email" },
  ],
};

const ok = (body: unknown): Fixture => ({ status: 200, body });

export function demoGet(path: string, search: URLSearchParams): Fixture | undefined {
  const u2 = user(2);
  switch (path) {
    case "/api/user": return ok(DEMO_USER);

    // admin - overview
    case "/api/admin/stats": return ok({ totalUsers: 214, totalProjects: 86, totalVotes: 1312, totalComments: 457 });
    case "/api/admin/analytics/summary": return ok({
      newUsers: { today: 3, week: 17, month: 58 },
      approvedSongs: { today: 1, week: 6, month: 21 },
      topProjects: PROJECTS.filter(p => p.approved).map(p => ({ id: p.id, title: p.title, username: p.username, votesCount: p.votesCount })),
      contracts: { total: 47, byType: { mix_master: 29, copyright_transfer: 11, instrumental_sale: 7 } },
      unreadConversations: 4,
      activeUsers: 38,
    });
    case "/api/admin/users": return ok(USERS);
    case "/api/mixprep/me": return ok({ id: DEMO_USER.id, username: DEMO_USER.username, license: { active: true, until: "2027-01-07T22:59:59.000Z", daysLeft: 31 }, otherDevice: false });
    case "/api/mixprep/admin/usage": return ok({ users: [{ userId: 2, username: "nina.beats", license: { active: true, until: "2027-01-07T22:59:59.000Z", daysLeft: 31 }, version: "0.1.1", lastSeenAt: new Date(Date.now() - 3 * 3600_000).toISOString() }] });
    case "/api/admin/smart-links/assignable-users": return ok(USERS.map(u => ({ id: u.id, username: u.username })));

    // admin - studio
    case "/api/admin/jobs": return ok(JOBS);
    case "/api/admin/jobs/analytics": return ok(JOB_ANALYTICS);
    case "/api/admin/contracts": return ok(CONTRACTS);
    case "/api/admin/invoices": return ok([]);
    case "/api/admin/portals": return ok(PORTALS);
    case "/api/admin/testimonials": return ok(TESTIMONIALS);
    case "/api/admin/calendar": return ok(calendar(search));
    case "/api/admin/rights-protection": return ok([
      { id: 1, certificateNumber: "ZP-2026-0007", assetType: "audio", title: "Ponoć na Dorćolu", creatorName: "nina.beats", clientName: null, notes: null, claimedCreationDate: null, fileUrl: "", originalFilename: "ponoc-na-dorcolu.wav", fileSizeBytes: 41_200_000, mimeType: "audio/wav", fileHash: "0".repeat(64), fingerprint: "[]", verificationHash: "0".repeat(64), uploadedBy: 1, ownerId: USERS[1]?.id ?? null, createdAt: ago(12), uploadedByUsername: "demo.admin" },
      { id: 2, certificateNumber: "ZP-2026-0006", assetType: "image", title: "Logo - Sever", creatorName: "Sever", clientName: null, notes: null, claimedCreationDate: null, fileUrl: "", originalFilename: "sever-logo.png", fileSizeBytes: 820_000, mimeType: "image/png", fileHash: "1".repeat(64), fingerprint: null, verificationHash: "1".repeat(64), uploadedBy: 1, ownerId: null, createdAt: ago(20), uploadedByUsername: "demo.admin" },
    ]);

    // admin - content
    case "/api/admin/news": return ok(NEWS);
    case "/api/admin/smart-links": return ok(SMART_LINKS);
    case "/api/admin/pending-projects": return ok(PROJECTS.filter(p => !p.approved));
    case "/api/giveaway/projects": return ok(PROJECTS.filter(p => p.approved));
    case "/api/admin/comments": return ok([]);
    case "/api/user-songs/all": return ok([]);
    case "/api/giveaway/settings": return ok({ isActive: true });
    case "/api/announcement": return ok({ isActive: false, message: "" });
    case "/api/challenge": return ok(null);

    // admin - messages
    case "/api/admin/messages/stats": return ok({ totalMessages: 1284, totalConversations: 96, deletedMessages: 7, activeConversations: 23 });
    case "/api/admin/messages/conversations": return ok([]);
    case "/api/admin/messages/audit-logs": return ok([]);
    case "/api/admin/reports": return ok([]);

    // admin - shop, game, system
    case "/api/admin/shop/items": return ok(SHOP_ITEMS);
    case "/api/admin/shop/stats": return ok(ECONOMY);
    case "/api/admin/vouchers": return ok(VOUCHERS);
    case "/api/admin/spin-settings": return ok({ enabled: true, shopEnabled: true });
    case "/api/admin/anti-abuse/overview": return ok(ANTI_ABUSE);
    case "/api/admin/game/challenges": return ok([]);
    case "/api/admin/game/prizes": return ok([]);
    case "/api/admin/errors": return ok(ERRORS);
    case "/api/admin/flowline": return ok(FLOWLINE);
    case "/api/admin/desktop-app/download-url": return ok({ url: null, updatedAt: null });
    case "/api/newsletter/subscribers": return ok(SUBSCRIBERS);
    case "/api/newsletter/stats": return ok({ total: 14, confirmed: 11, pending: 3, unsubscribed: 0 });

    // the demo user's own dashboard
    case "/api/dashboard/overview": return ok({ totalProjects: 3, projectsByStatus: { in_progress: 2, completed: 1 }, totalContracts: 2, totalInvoices: 0, pendingInvoices: 0, overdueInvoices: 0, totalAmountPending: "0", unreadMessages: 0 });
    case "/api/user/jobs": return ok(JOBS.slice(0, 3).map(j => ({ ...j, hasTestimonial: false })));
    case "/api/user/projects": return ok(PROJECTS.slice(0, 3));
    case "/api/user/contracts": return ok(CONTRACTS.slice(0, 2));
    case "/api/user/invoices": return ok([]);
    case "/api/user/smart-links": return ok(SMART_LINKS.slice(0, 2));
    case "/api/me/vouchers": return ok([]);
    case "/api/me/coins": return ok({ balance: 1240, history: [] });
    case "/api/me/referral": return ok({ code: "demo", link: "https://studioleflow.com/registracija?ref=demo", coins: 100, activeDays: 3, invited: 2, rewarded: 1, pending: 1 });
    case "/api/me/flowline": return ok({ license: { active: true, until: ahead(23), daysLeft: 23, minutesLeft: 23 * 1440, trial: false, trialAvailable: false, trialMinutes: 60 }, live: null, invites: [] });
    case "/api/user/certificates": return ok([{ id: 1, certificateNumber: "ZP-2026-0007", assetType: "audio", title: "Ponoć na Dorćolu", creatorName: "Demo izvođač", verificationHash: "0".repeat(64), createdAt: ago(12) }]);
    case "/api/me/activity": return ok({
      points: 1240, rank: "legend", earnedRank: "legend", next: null,
      rules: [{ label: "Tačan odgovor u Pogodi Pesmu", points: 10 }, { label: "Objava u zajednici", points: 5 }],
      perks: { user: { gameListens: 2, giveawayUploads: 1 }, vip: { gameListens: 3, giveawayUploads: 2 }, legend: { gameListens: 4, giveawayUploads: 3 } },
      rankLocked: false,
    });
    case "/api/messages/unread-count": return ok({ count: 0 });
    case "/api/notifications": return ok([]);
    case "/api/notifications/unread-count": return ok({ count: 0 });
    case "/api/conversations": return ok([]);
  }

  let m: RegExpMatchArray | null;
  if ((m = path.match(/^\/api\/admin\/katastar\/(\d+)$/))) {
    const id = Number(m[1]);
    const u = USERS.find(x => x.id === id) ?? u2;
    return ok({
      user: u,
      projects: PROJECTS.filter(p => p.userId === u.id),
      contracts: CONTRACTS.filter(c => c.userId === u.id),
      invoices: [],
    });
  }
  if ((m = path.match(/^\/api\/admin\/portals\/(\d+)\/versions$/))) return ok(portalVersions(Number(m[1])));
  if ((m = path.match(/^\/api\/admin\/portals\/versions\/(\d+)\/comments$/))) return ok(portalComments(Number(m[1])));
  if (path.startsWith("/api/admin/messages/conversation")) return ok([]);
  return undefined;
}

/** Private areas never fall through to the real server, even unauthenticated. */
export const PRIVATE_PREFIXES = ["/api/admin", "/api/user", "/api/me", "/api/dashboard", "/api/messages", "/api/conversations", "/api/notifications", "/api/inbox"];
