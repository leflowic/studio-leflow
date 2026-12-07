import { sql } from "drizzle-orm";
import { pgTable, text, varchar, timestamp, serial, integer, boolean, unique, uniqueIndex, json, index, pgEnum, numeric, type AnyPgColumn } from "drizzle-orm/pg-core";
import { relations } from "drizzle-orm";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Enums for type-safe status fields
export const projectStatusEnum = pgEnum("project_status", ["waiting", "in_progress", "completed", "cancelled"]);
export const invoiceStatusEnum = pgEnum("invoice_status", ["pending", "paid", "overdue", "cancelled"]);
export const userRankEnum = pgEnum("user_rank", ["user", "vip", "legend", "admin"]);

// Studio job pipeline stages (kept as plain strings, not a pg enum, so the table matches its
// raw-SQL bootstrap migration in server/index.ts without needing a Postgres CREATE TYPE step)
export const JOB_STAGES = ["novi_upit", "snimanje", "mix", "mastering", "revizija", "isporuceno"] as const;
export type JobStage = typeof JOB_STAGES[number];

// Session table - managed by connect-pg-simple for express-session
export const session = pgTable("session", {
  sid: varchar("sid").primaryKey(),
  sess: json("sess").notNull(),
  expire: timestamp("expire").notNull(),
});

export const contactSubmissions = pgTable("contact_submissions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  email: text("email").notNull(),
  phone: text("phone").notNull(),
  service: text("service").notNull(),
  preferredDate: text("preferred_date"),
  demoUrl: text("demo_url"),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertContactSubmissionSchema = createInsertSchema(contactSubmissions).omit({
  id: true,
  createdAt: true,
}).extend({
  email: z.string().email("Unesite validnu email adresu"),
  phone: z.string().trim().refine((v) => v === "" || v.length >= 6, "Unesite validan broj telefona"),
  name: z.string().min(2, "Ime mora imati najmanje 2 karaktera"),
  message: z.string().min(10, "Poruka mora imati najmanje 10 karaktera"),
  service: z.string().min(1, "Izaberite uslugu"),
  demoUrl: z.string().trim().max(500, "Link je predugačak")
    .refine((v) => v === "" || /^https?:\/\/\S+$/i.test(v), "Unesite ceo link (počinje sa https://)")
    .optional()
    .nullable(),
});

export type InsertContactSubmission = z.infer<typeof insertContactSubmissionSchema>;
export type ContactSubmission = typeof contactSubmissions.$inferSelect;

// Users table - for authentication and user management
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  username: text("username").notNull().unique(),
  googleId: text("google_id").unique(),
  role: text("role").notNull().default("user"), // "user" or "admin"
  rank: userRankEnum("rank").notNull().default("user"), // "user", "vip", "legend", "admin"
  // Set when staff pick a rank by hand: the hourly earned-rank job then leaves
  // this user alone (no auto-promotion back after a manual demotion).
  rankLocked: boolean("rank_locked").notNull().default(false),
  banned: boolean("banned").notNull().default(false),
  termsAccepted: boolean("terms_accepted").notNull().default(false),
  emailVerified: boolean("email_verified").notNull().default(false),
  verificationCode: text("verification_code"),
  passwordResetToken: text("password_reset_token"),
  passwordResetExpiry: timestamp("password_reset_expiry"),
  adminLoginToken: text("admin_login_token"),
  adminLoginExpiry: timestamp("admin_login_expiry"),
  usernameLastChanged: timestamp("username_last_changed"),
  avatarUrl: text("avatar_url"),
  avatarFrameUntil: timestamp("avatar_frame_until"), // Studio Coins shop: oak ring around the avatar until this time
  liveLicenseUntil: timestamp("live_license_until"), // Flowline plugin licence (set in admin Korisnici); null = none
  liveTrialStartedAt: timestamp("live_trial_started_at"), // Flowline 7-day trial, once per account; null = not used
  liveDeviceHash: text("live_device_hash"), // Flowline licence is locked to this computer (hashed id from the plugin); null = not bound yet
  liveDeviceBoundAt: timestamp("live_device_bound_at"), // when it was bound / last moved (moves: once per 30 days)
  mixprepLicenseUntil: timestamp("mixprep_license_until"), // MixPrep plugin licence (see docs/features/mixprep.md); null = none
  notificationPrefs: json("notification_prefs").$type<Record<string, boolean>>(), // per-category opt-outs (see NOTIFICATION_CATEGORIES); missing key = on
  referralCode: text("referral_code").unique(), // "Pozovi prijatelja" link code, created on first request
  lastSeen: timestamp("last_seen"),
  // WhatsApp account verification (prize games). Only an HMAC of the number is kept.
  phoneVerifiedAt: timestamp("phone_verified_at"),
  phoneHash: text("phone_hash").unique(),
  isVerifiedArtist: boolean("is_verified_artist").notNull().default(false),
  availableForCollab: boolean("available_for_collab").notNull().default(false),
  // Opt-in public artist page at /izvodjac/:username (verified artists only)
  publicProfile: boolean("public_profile").notNull().default(false),
  bio: text("bio"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Pending Users table - for unverified registrations
// Users stay here until they verify their email, then they are moved to users table
// NOTE: password is already hashed before insertion
// Flowline free trial marks (server/live-trial.ts): every computer id, hardware id
// and normalised email that already started a trial. device_hash holds the mark.
// ip_address is set on the computer row only (trials per network), purged after 90 days.
export const liveTrialDevices = pgTable("live_trial_devices", {
  deviceHash: text("device_hash").primaryKey(),
  userId: integer("user_id").notNull(),
  ipAddress: text("ip_address"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const pendingUsers = pgTable("pending_users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(), // Pre-hashed password
  username: text("username").notNull().unique(),
  verificationCode: text("verification_code").notNull(),
  ipAddress: text("ip_address").notNull(),
  userAgent: text("user_agent"), // For fraud detection heuristics
  termsAccepted: boolean("terms_accepted").notNull(), // No default - must be explicitly submitted
  createdAt: timestamp("created_at").defaultNow().notNull(),
  expiresAt: timestamp("expires_at").notNull(), // Auto-delete after 24 hours
}, (table) => ({
  // Composite index for faster cleanup queries
  emailExpiresIdx: index("pending_users_email_expires_idx").on(table.email, table.expiresAt),
}));

// Registration Attempts table - for IP-based rate limiting and flood protection
export const registrationAttempts = pgTable("registration_attempts", {
  id: serial("id").primaryKey(),
  ipAddress: text("ip_address").notNull(),
  attemptedAt: timestamp("attempted_at").defaultNow().notNull(),
  email: text("email"), // Track which email was attempted for fraud detection
  userAgent: text("user_agent"), // For bot detection
}, (table) => ({
  // Composite index for sliding-window rate limit queries
  ipAttemptedIdx: index("registration_attempts_ip_attempted_idx").on(table.ipAddress, table.attemptedAt),
  // Email index for fraud detection (same IP trying multiple emails)
  emailIdx: index("registration_attempts_email_idx").on(table.email),
}));

// Projects table - for uploaded MP3s
export const projects = pgTable("projects", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  genre: text("genre").notNull(),
  mp3Url: text("mp3_url").notNull(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  uploadDate: timestamp("upload_date").defaultNow().notNull(),
  votesCount: integer("votes_count").notNull().default(0),
  currentMonth: text("current_month").notNull(), // e.g., "2025-01" to track monthly limit
  approved: boolean("approved").notNull().default(false), // Admin must approve before project is visible
  status: projectStatusEnum("status").notNull().default("waiting"),
});

// Votes table - for upvoting projects
export const votes = pgTable("votes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  ipAddress: text("ip_address").notNull(),
  votedAt: timestamp("voted_at").defaultNow().notNull(),
}, (table) => ({
  // Prevent duplicate votes: user can only vote once per project
  uniqueUserProject: unique().on(table.userId, table.projectId),
  // Also prevent same IP from voting multiple times on same project
  uniqueIpProject: unique().on(table.ipAddress, table.projectId),
}));

// Comments table - for project comments
export const comments = pgTable("comments", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull().references(() => projects.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Settings table - for giveaway toggle and other settings
export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  key: text("key").notNull().unique(),
  value: text("value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Site Announcement table - singleton for homepage announcement banner
export const siteAnnouncement = pgTable("site_announcement", {
  id: serial("id").primaryKey(),
  isActive: boolean("is_active").notNull().default(false),
  message: text("message").notNull().default(""),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertSiteAnnouncementSchema = createInsertSchema(siteAnnouncement).omit({
  id: true,
  updatedAt: true,
}).extend({
  message: z.string().max(500, "Poruka može imati maksimalno 500 karaktera"),
});

export type InsertSiteAnnouncement = z.infer<typeof insertSiteAnnouncementSchema>;
export type SiteAnnouncement = typeof siteAnnouncement.$inferSelect;

// CMS Page and Section enums
export const cmsPages = ["home", "team"] as const;
export const cmsSections = ["hero", "services", "equipment", "cta", "members", "beforeafter"] as const;
export const cmsContentTypes = ["text", "image", "html"] as const;

export type CmsPage = typeof cmsPages[number];
export type CmsSection = typeof cmsSections[number];
export type CmsContentType = typeof cmsContentTypes[number];

// CMS Content table - for editable text/html content on the site
export const cmsContent = pgTable("cms_content", {
  id: serial("id").primaryKey(),
  page: text("page").notNull(), // "home", "team"
  section: text("section").notNull(), // "hero", "services", "equipment", "cta", "members"
  contentKey: text("content_key").notNull(), // unique identifier e.g. "hero_title", "service_1_title"
  contentValue: text("content_value").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  // Unique constraint: one value per page+section+key combination
  uniquePageSectionKey: unique().on(table.page, table.section, table.contentKey),
}));

// CMS Media table - for uploaded images
export const cmsMedia = pgTable("cms_media", {
  id: serial("id").primaryKey(),
  page: text("page").notNull(), // "home", "team"
  section: text("section").notNull(), // "hero", "services", "equipment", "members"
  assetKey: text("asset_key").notNull(), // e.g., "hero_background", "team_member_1"
  filePath: text("file_path").notNull(), // relative path: "attached_assets/cms/home/hero_bg.png"
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  // Unique constraint: one image per page+section+assetKey combination
  uniquePageSectionAsset: unique().on(table.page, table.section, table.assetKey),
}));

// Video Spots table - for studio music video portfolio
export const videoSpots = pgTable("video_spots", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  artist: text("artist").notNull(),
  youtubeUrl: text("youtube_url").notNull(),
  order: integer("order").notNull().default(0), // for custom ordering
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// User Songs table - for user-submitted YouTube songs (protected section)
export const userSongs = pgTable("user_songs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  songTitle: text("song_title").notNull(),
  artistName: text("artist_name").notNull(),
  youtubeUrl: text("youtube_url").notNull().unique(), // Duplicate protection
  submittedAt: timestamp("submitted_at").defaultNow().notNull(),
  approved: boolean("approved").notNull().default(false), // Admin must approve
  votesCount: integer("votes_count").notNull().default(0), // Cached vote count for sorting
}, (table) => ({
  // Index for efficient rate limiting queries (find user's last submission)
  userSubmittedIdx: index("user_songs_user_submitted_idx").on(table.userId, table.submittedAt),
  // Index for fetching approved songs
  approvedIdx: index("user_songs_approved_idx").on(table.approved),
  // Index for sorting by votes
  votesCountIdx: index("user_songs_votes_count_idx").on(table.votesCount),
}));

// User Song Votes table - for voting on user-submitted songs
export const userSongVotes = pgTable("user_song_votes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  songId: integer("song_id").notNull().references(() => userSongs.id, { onDelete: "cascade" }),
  votedAt: timestamp("voted_at").defaultNow().notNull(),
}, (table) => ({
  // Prevent duplicate votes: user can only vote once per song
  uniqueUserSong: unique().on(table.userId, table.songId),
  // Performance index for counting votes per song
  songIdx: index("user_song_votes_song_idx").on(table.songId),
}));

// Community Messages table - for global community chat in /zajednica
export const communityMessages = pgTable("community_messages", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  message: text("message").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  // Index for fetching recent messages efficiently
  createdAtIdx: index("community_messages_created_at_idx").on(table.createdAt),
  // Index for rate limiting checks (user's last message)
  userCreatedIdx: index("community_messages_user_created_idx").on(table.userId, table.createdAt),
}));

// Newsletter Subscribers table - for email subscriptions
export const newsletterSubscribers = pgTable("newsletter_subscribers", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  status: text("status").notNull().default("pending"), // "pending", "confirmed", "unsubscribed"
  confirmationToken: text("confirmation_token"),
  confirmedAt: timestamp("confirmed_at"),
  subscribedAt: timestamp("subscribed_at").defaultNow().notNull(),
  unsubscribedAt: timestamp("unsubscribed_at"),
});

// Conversations table - tracks message threads between users
// Database-level canonical ordering enforcement:
// - PostgreSQL TRIGGER automatically swaps user1_id/user2_id so user1_id < user2_id (BEFORE INSERT/UPDATE)
// - This guarantees unique constraint (user1_id, user2_id) prevents duplicates (A,B) and (B,A)
// - Application can optionally use normalizeConversationUsers() helper for consistency
export const conversations = pgTable("conversations", {
  id: serial("id").primaryKey(),
  user1Id: integer("user1_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  user2Id: integer("user2_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  lastMessageAt: timestamp("last_message_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  // Ensure unique conversation between two users (works ONLY if application normalizes IDs)
  uniqueUsers: unique().on(table.user1Id, table.user2Id),
  // Performance index for sorting conversations by last message
  lastMessageIdx: index("conversations_last_message_idx").on(table.lastMessageAt),
}));

// Messages table - individual messages in conversations
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  conversationId: integer("conversation_id").notNull().references(() => conversations.id, { onDelete: "cascade" }),
  senderId: integer("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  receiverId: integer("receiver_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  imageUrl: text("image_url"),
  // Audio attachment (demo, mix...) - content is then the "🎵" placeholder, like "📎" for images
  audioUrl: text("audio_url"),
  audioName: text("audio_name"),
  audioDuration: integer("audio_duration"), // seconds
  replyToId: integer("reply_to_id").references((): AnyPgColumn => messages.id, { onDelete: "set null" }),
  deleted: boolean("deleted").notNull().default(false),
  editedAt: timestamp("edited_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  // Performance indexes for fetching messages
  conversationIdx: index("messages_conversation_idx").on(table.conversationId),
  createdAtIdx: index("messages_created_at_idx").on(table.createdAt),
  // Composite index for conversation + timestamp (most common query)
  conversationCreatedIdx: index("messages_conversation_created_idx").on(table.conversationId, table.createdAt),
}));

// One-time codes for WhatsApp account verification (server/phone-verify.ts)
export const phoneVerificationCodes = pgTable("phone_verification_codes", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  code: text("code").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Blocks: the blocker no longer receives messages from the blocked user (either
// direction is refused). Reports: staff review queue in admin → Poruke.
export const userBlocks = pgTable("user_blocks", {
  id: serial("id").primaryKey(),
  blockerId: integer("blocker_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  blockedId: integer("blocked_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  uniquePair: unique().on(table.blockerId, table.blockedId),
  blockedIdx: index("user_blocks_blocked_idx").on(table.blockedId),
}));

export const userReports = pgTable("user_reports", {
  id: serial("id").primaryKey(),
  reporterId: integer("reporter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reportedId: integer("reported_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),       // harassment | spam | inappropriate | scam | other
  note: text("note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
}, (table) => ({
  openIdx: index("user_reports_open_idx").on(table.resolvedAt, table.createdAt),
}));

// Message Reactions table - emoji reactions on messages
export const messageReactions = pgTable("message_reactions", {
  id: serial("id").primaryKey(),
  messageId: integer("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  emoji: text("emoji").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  uniqueUserMessageEmoji: unique().on(table.messageId, table.userId, table.emoji),
  messageIdx: index("message_reactions_message_idx").on(table.messageId),
}));

// Message Reads table - tracks when messages are read (for seen checkmarks)
export const messageReads = pgTable("message_reads", {
  id: serial("id").primaryKey(),
  messageId: integer("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  readAt: timestamp("read_at").defaultNow().notNull(),
}, (table) => ({
  // One read record per user per message
  uniqueUserMessage: unique().on(table.userId, table.messageId),
  // Performance index for checking read status
  messageIdx: index("message_reads_message_idx").on(table.messageId),
}));

// Admin Message Audit table - logs when admins view conversations
export const adminMessageAudit = pgTable("admin_message_audit", {
  id: serial("id").primaryKey(),
  adminId: integer("admin_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  viewedUser1Id: integer("viewed_user1_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  viewedUser2Id: integer("viewed_user2_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  viewedAt: timestamp("viewed_at").defaultNow().notNull(),
});

// ─── Daily Game tables ───────────────────────────────────────────────────────

export const dailyChallenges = pgTable("daily_challenges", {
  id: serial("id").primaryKey(),
  challengeDate: text("challenge_date").notNull().unique(),
  clipUrl: text("clip_url"),
  correctAnswers: text("correct_answers").notNull(),
  clipStartSeconds: integer("clip_start_seconds").notNull().default(30),
  openHour: integer("open_hour").notNull().default(17),
  openMinute: integer("open_minute").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const dailyGuesses = pgTable("daily_guesses", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  challengeDate: text("challenge_date").notNull(),
  answer: text("answer").notNull(),
  correct: boolean("correct").notNull(),
  ipAddress: text("ip_address"), // one answer per IP per day (server/client-ip.ts)
  guessedAt: timestamp("guessed_at").defaultNow().notNull(),
}, (table) => ({
  uniqueUserDate: unique().on(table.userId, table.challengeDate),
  ipDateUnique: uniqueIndex("daily_guesses_ip_date_unique").on(table.ipAddress, table.challengeDate).where(sql`ip_address IS NOT NULL`),
}));

// Server-side listen counter for "Pogodi Pesmu" (the client used to count in
// localStorage, which anyone could reset). Max = rank perk + Ploča dana bonus.
export const gameListens = pgTable("game_listens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  challengeDate: text("challenge_date").notNull(),
  count: integer("count").notNull().default(0),
}, (table) => ({
  userDateUnique: unique("game_listens_user_date_unique").on(table.userId, table.challengeDate),
}));

export const weeklyPrizes = pgTable("weekly_prizes", {
  id: serial("id").primaryKey(),
  weekStart: text("week_start").notNull().unique(), // ISO Monday date "2024-01-15"
  discountPct: integer("discount_pct").notNull().default(20),
  prizeDescription: text("prize_description").notNull(),
  promoCode: text("promo_code"),
  winnerUserId: integer("winner_user_id").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type DailyChallenge = typeof dailyChallenges.$inferSelect;
export type DailyGuess = typeof dailyGuesses.$inferSelect;
export type WeeklyPrize = typeof weeklyPrizes.$inferSelect;

// Relations
export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects),
  votes: many(votes),
  comments: many(comments),
  sentMessages: many(messages, { relationName: "sentMessages" }),
  receivedMessages: many(messages, { relationName: "receivedMessages" }),
  messageReads: many(messageReads),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  user: one(users, {
    fields: [projects.userId],
    references: [users.id],
  }),
  votes: many(votes),
  comments: many(comments),
}));

export const votesRelations = relations(votes, ({ one }) => ({
  user: one(users, {
    fields: [votes.userId],
    references: [users.id],
  }),
  project: one(projects, {
    fields: [votes.projectId],
    references: [projects.id],
  }),
}));

export const commentsRelations = relations(comments, ({ one }) => ({
  project: one(projects, {
    fields: [comments.projectId],
    references: [projects.id],
  }),
  user: one(users, {
    fields: [comments.userId],
    references: [users.id],
  }),
}));

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  user1: one(users, {
    fields: [conversations.user1Id],
    references: [users.id],
  }),
  user2: one(users, {
    fields: [conversations.user2Id],
    references: [users.id],
  }),
  messages: many(messages),
}));

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  sender: one(users, {
    fields: [messages.senderId],
    references: [users.id],
    relationName: "sentMessages",
  }),
  receiver: one(users, {
    fields: [messages.receiverId],
    references: [users.id],
    relationName: "receivedMessages",
  }),
  reads: many(messageReads),
}));

export const messageReadsRelations = relations(messageReads, ({ one }) => ({
  message: one(messages, {
    fields: [messageReads.messageId],
    references: [messages.id],
  }),
  user: one(users, {
    fields: [messageReads.userId],
    references: [users.id],
  }),
}));

// Insert schemas
export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  role: true,
  banned: true,
}).extend({
  email: z.string().email("Unesite validnu email adresu"),
  password: z.string().min(8, "Lozinka mora imati najmanje 8 karaktera"),
  username: z.string().min(3, "Korisničko ime mora imati najmanje 3 karaktera"),
  termsAccepted: z.boolean({
    required_error: "Morate prihvatiti uslove korišćenja",
  }).refine((val) => val === true, {
    message: "Morate prihvatiti uslove korišćenja",
  }),
});

export const insertPendingUserSchema = createInsertSchema(pendingUsers).omit({
  id: true,
  createdAt: true,
  expiresAt: true,
  verificationCode: true,
}).extend({
  email: z.string().email("Unesite validnu email adresu"),
  password: z.string().min(8, "Lozinka mora imati najmanje 8 karaktera"),
  username: z.string().min(3, "Korisničko ime mora imati najmanje 3 karaktera"),
  termsAccepted: z.boolean({
    required_error: "Morate prihvatiti uslove korišćenja",
  }).refine((val) => val === true, {
    message: "Morate prihvatiti uslove korišćenja",
  }),
  ipAddress: z.string().min(1, "IP adresa je obavezna"),
  userAgent: z.string().optional(),
});

export const insertRegistrationAttemptSchema = createInsertSchema(registrationAttempts).omit({
  id: true,
  attemptedAt: true,
}).extend({
  ipAddress: z.string().min(1, "IP adresa je obavezna"),
  email: z.string().email("Unesite validnu email adresu").optional(),
  userAgent: z.string().optional(),
});

export const insertProjectSchema = createInsertSchema(projects).omit({
  id: true,
  uploadDate: true,
  votesCount: true,
  userId: true,
  currentMonth: true,
}).extend({
  title: z.string().min(3, "Naslov mora imati najmanje 3 karaktera"),
  description: z.string(),
  genre: z.string().min(1, "Izaberite žanr"),
  mp3Url: z.string().url("Nevažeći URL"),
});

export const insertCommentSchema = createInsertSchema(comments).omit({
  id: true,
  createdAt: true,
  userId: true,
}).extend({
  text: z.string().min(1, "Komentar ne može biti prazan"),
});

// Types
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

export type InsertPendingUser = z.infer<typeof insertPendingUserSchema>;
export type PendingUser = typeof pendingUsers.$inferSelect;

export type InsertRegistrationAttempt = z.infer<typeof insertRegistrationAttemptSchema>;
export type RegistrationAttempt = typeof registrationAttempts.$inferSelect;

export type InsertProject = z.infer<typeof insertProjectSchema>;
export type Project = typeof projects.$inferSelect;

export type InsertComment = z.infer<typeof insertCommentSchema>;
export type Comment = typeof comments.$inferSelect;

export type Vote = typeof votes.$inferSelect;
export type Setting = typeof settings.$inferSelect;
export type CmsContent = typeof cmsContent.$inferSelect;
export type CmsMedia = typeof cmsMedia.$inferSelect;

// CMS Insert schemas
export const insertCmsContentSchema = createInsertSchema(cmsContent).omit({
  id: true,
  updatedAt: true,
}).extend({
  page: z.enum(cmsPages),
  section: z.enum(cmsSections),
  contentKey: z.string().min(1, "Content key ne može biti prazan"),
  contentValue: z.string(),
});

export const insertCmsMediaSchema = createInsertSchema(cmsMedia).omit({
  id: true,
  updatedAt: true,
}).extend({
  page: z.enum(cmsPages),
  section: z.enum(cmsSections),
  assetKey: z.string().min(1, "Asset key ne može biti prazan"),
  filePath: z.string().min(1, "File path ne može biti prazan"),
});

export type InsertCmsContent = z.infer<typeof insertCmsContentSchema>;
export type InsertCmsMedia = z.infer<typeof insertCmsMediaSchema>;

// Video Spots schemas
export const insertVideoSpotSchema = createInsertSchema(videoSpots).omit({
  id: true,
  createdAt: true,
  order: true,
}).extend({
  title: z.string().min(1, "Naslov je obavezan"),
  description: z.string().min(1, "Opis je obavezan"),
  artist: z.string().min(1, "Ime izvođača je obavezno"),
  youtubeUrl: z.string().url("Unesite validan URL").regex(
    /^https?:\/\/(www\.)?(youtube\.com\/watch\?.*v=[a-zA-Z0-9_-]{11}|youtu\.be\/[a-zA-Z0-9_-]{11}|youtube\.com\/shorts\/[a-zA-Z0-9_-]{11})/,
    "URL mora biti validan YouTube link"
  ),
});

export type InsertVideoSpot = z.infer<typeof insertVideoSpotSchema>;
export type VideoSpot = typeof videoSpots.$inferSelect;

export const insertUserSongSchema = createInsertSchema(userSongs).omit({
  id: true,
  userId: true,
  submittedAt: true,
  approved: true,
  votesCount: true,
}).extend({
  songTitle: z.string().min(3, "Naslov pesme mora imati najmanje 3 karaktera").max(100, "Naslov pesme može imati najviše 100 karaktera"),
  artistName: z.string().min(2, "Ime izvođača mora imati najmanje 2 karaktera").max(100, "Ime izvođača može imati najviše 100 karaktera"),
  youtubeUrl: z.string().url("Unesite validan YouTube URL").regex(/^https?:\/\/(www\.)?youtube\.com\/watch\?v=[a-zA-Z0-9_-]{11}|^https?:\/\/youtu\.be\/[a-zA-Z0-9_-]{11}/, "URL mora biti validan YouTube link sa video ID-jem"),
});

export type InsertUserSong = z.infer<typeof insertUserSongSchema>;
export type UserSong = typeof userSongs.$inferSelect;

// Newsletter Subscribers schemas
export const insertNewsletterSubscriberSchema = createInsertSchema(newsletterSubscribers).omit({
  id: true,
  status: true,
  confirmationToken: true,
  confirmedAt: true,
  subscribedAt: true,
  unsubscribedAt: true,
}).extend({
  email: z.string().email("Unesite validnu email adresu"),
});

export type InsertNewsletterSubscriber = z.infer<typeof insertNewsletterSubscriberSchema>;
export type NewsletterSubscriber = typeof newsletterSubscribers.$inferSelect;

// Messaging types
export type Conversation = typeof conversations.$inferSelect;
export type Message = typeof messages.$inferSelect;
export type MessageRead = typeof messageReads.$inferSelect;
export type AdminMessageAudit = typeof adminMessageAudit.$inferSelect;
export type MessageReaction = typeof messageReactions.$inferSelect;

// Messaging insert schemas
export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  createdAt: true,
  deleted: true,
}).extend({
  content: z.string().min(1, "Poruka ne može biti prazna").max(5000, "Poruka može imati najviše 5000 karaktera"),
  imageUrl: z.string().url("Nevažeći URL").optional().or(z.literal("")),
});

export type InsertMessage = z.infer<typeof insertMessageSchema>;

// Helper function to normalize conversation user IDs (canonical ordering)
// MUST be used before INSERT/SELECT to prevent duplicate conversations
export function normalizeConversationUsers(userId1: number, userId2: number): [number, number] {
  return userId1 < userId2 ? [userId1, userId2] : [userId2, userId1];
}

// Contracts table - for legal contract generation and management
export const contracts = pgTable("contracts", {
  id: serial("id").primaryKey(),
  contractNumber: varchar("contract_number", { length: 25 }).notNull().unique(),
  contractType: varchar("contract_type", { length: 50 }).notNull(), // "mix_master" | "copyright_transfer" | "instrumental_sale"
  contractData: json("contract_data").notNull(), // All contract-specific fields stored as JSON
  pdfPath: text("pdf_path"), // Path to generated PDF file
  clientEmail: text("client_email"), // Client's email for sending contract
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }), // Optional: Direct link to user account
  verificationHash: varchar("verification_hash", { length: 64 }).unique(), // HMAC-SHA256 for anti-falsification
  createdAt: timestamp("created_at").defaultNow().notNull(),
  createdBy: integer("created_by").notNull().references(() => users.id), // Admin who created the contract
});

export const insertContractSchema = createInsertSchema(contracts).omit({
  id: true,
  createdAt: true,
}).extend({
  contractNumber: z.string().min(1, "Broj licence je obavezan"),
  contractType: z.enum(["mix_master", "copyright_transfer", "instrumental_sale"]),
  contractData: z.object({}).passthrough(), // Accept any valid JSON object
  clientEmail: z.string().email("Nevažeća email adresa").optional().or(z.literal("")),
  userId: z.number().int().positive().optional().nullable(),
});

export type InsertContract = z.infer<typeof insertContractSchema>;
export type Contract = typeof contracts.$inferSelect;

// Contract Data Validation Schemas
export const mixMasterContractDataSchema = z.object({
  contractDate: z.string().min(1, "Datum licence je obavezan"),
  contractPlace: z.string().min(1, "Mesto je obavezno"),
  studioName: z.string().min(1, "Naziv studija je obavezan"),
  studioAddress: z.string().min(1, "Adresa studija je obavezna"),
  studioMaticniBroj: z.string().optional(),
  clientName: z.string().min(1, "Ime klijenta je obavezno"),
  clientAddress: z.string().min(1, "Adresa klijenta je obavezna"),
  clientMaticniBroj: z.string().optional(),
  projectName: z.string().min(1, "Naziv projekta je obavezan"),
  channelCount: z.string().min(1, "Broj kanala je obavezan"),
  deliveryFormat: z.string().min(1, "Format isporuke je obavezan"),
  deliveryDate: z.string().min(1, "Rok isporuke je obavezan"),
  vocalRecording: z.enum(["yes", "no"]),
  vocalRights: z.enum(["client", "studio", "other"]).optional(),
  vocalRightsOther: z.string().optional(),
  jurisdiction: z.string().min(1, "Nadležni sud je obavezan"),
  copies: z.string().min(1, "Broj primeraka je obavezan"),
  finalDate: z.string().min(1, "Završni datum je obavezan"),
});

export const copyrightTransferContractDataSchema = z.object({
  contractDate: z.string().min(1, "Datum licence je obavezan"),
  contractPlace: z.string().min(1, "Mesto je obavezno"),
  authorName: z.string().min(1, "Ime autora je obavezno"),
  authorAddress: z.string().min(1, "Adresa autora je obavezna"),
  authorMaticniBroj: z.string().optional(),
  buyerName: z.string().min(1, "Ime kupca je obavezno"),
  buyerAddress: z.string().min(1, "Adresa kupca je obavezna"),
  buyerMaticniBroj: z.string().optional(),
  songTitle: z.string().min(1, "Naziv pesme je obavezan"),
  components: z.object({
    text: z.boolean(),
    music: z.boolean(),
    vocals: z.boolean(),
    mixMaster: z.boolean(),
    other: z.boolean(),
    otherText: z.string().optional(),
  }),
  rightsType: z.enum(["exclusive", "nonexclusive"]),
  rightsScope: z.object({
    reproduction: z.boolean(),
    distribution: z.boolean(),
    performance: z.boolean(),
    adaptation: z.boolean(),
    other: z.boolean(),
    otherText: z.string().optional(),
  }),
  territory: z.string().min(1, "Teritorija je obavezna"),
  duration: z.string().min(1, "Trajanje je obavezno"),
  authorPercentage: z.string().optional(),
  buyerPercentage: z.string().optional(),
  jurisdiction: z.string().min(1, "Nadležni sud je obavezan"),
  copies: z.string().min(1, "Broj primeraka je obavezan"),
  finalDate: z.string().min(1, "Završni datum je obavezan"),
});

export const instrumentalSaleContractDataSchema = z.object({
  contractDate: z.string().min(1, "Datum licence je obavezan"),
  contractPlace: z.string().min(1, "Mesto je obavezno"),
  authorName: z.string().min(1, "Ime autora je obavezno"),
  authorAddress: z.string().min(1, "Adresa autora je obavezna"),
  authorMaticniBroj: z.string().optional(),
  buyerName: z.string().min(1, "Ime kupca je obavezno"),
  buyerAddress: z.string().min(1, "Adresa kupca je obavezna"),
  buyerMaticniBroj: z.string().optional(),
  instrumentalName: z.string().min(1, "Naziv instrumentala je obavezan"),
  duration: z.string().optional(),
  rightsType: z.enum(["exclusive", "nonexclusive"]),
  rightsScope: z.object({
    reproduction: z.boolean(),
    distribution: z.boolean(),
    performance: z.boolean(),
    adaptation: z.boolean(),
    other: z.boolean(),
    otherText: z.string().optional(),
  }),
  territory: z.string().min(1, "Teritorija je obavezna"),
  durationPeriod: z.string().min(1, "Trajanje je obavezno"),
  authorPercentage: z.string().optional(),
  buyerPercentage: z.string().optional(),
  jurisdiction: z.string().min(1, "Nadležni sud je obavezan"),
  copies: z.string().min(1, "Broj primeraka je obavezan"),
  finalDate: z.string().min(1, "Završni datum je obavezan"),
});

// Invoices table - for managing client invoices and payments
export const invoices = pgTable("invoices", {
  id: serial("id").primaryKey(),
  invoiceNumber: varchar("invoice_number", { length: 20 }).notNull().unique(),
  contractId: integer("contract_id").references(() => contracts.id), // Optional: link to contract
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), // Client who receives the invoice
  amount: numeric("amount", { precision: 12, scale: 2 }).notNull(), // Numeric for aggregations
  currency: varchar("currency", { length: 3 }).notNull().default("RSD"), // ISO currency code (RSD, EUR)
  status: invoiceStatusEnum("status").notNull().default("pending"),
  description: text("description").notNull(), // What the invoice is for
  notes: text("notes"), // Optional additional notes
  issuedDate: timestamp("issued_date").defaultNow().notNull(),
  dueDate: timestamp("due_date").notNull(), // Payment deadline
  paidDate: timestamp("paid_date"), // When payment was received
  createdBy: integer("created_by").notNull().references(() => users.id), // Admin who created the invoice
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  // Index for finding invoices by user
  userIdx: index("invoices_user_idx").on(table.userId),
  // Index for finding invoices by status
  statusIdx: index("invoices_status_idx").on(table.status),
  // Index for finding overdue invoices
  dueDateIdx: index("invoices_due_date_idx").on(table.dueDate),
}));

export const insertInvoiceSchema = createInsertSchema(invoices).omit({
  id: true,
  createdAt: true,
  issuedDate: true,
}).extend({
  invoiceNumber: z.string().min(1, "Broj fakture je obavezan"),
  amount: z.coerce.number().nonnegative("Iznos mora biti pozitivan broj"),
  currency: z.enum(["RSD", "EUR"]).default("RSD"),
  status: z.enum(["pending", "paid", "overdue", "cancelled"]).default("pending"),
  description: z.string().min(1, "Opis je obavezan"),
  notes: z.string().optional().nullable(),
  dueDate: z.date().or(z.string()),
  paidDate: z.date().or(z.string()).optional().nullable(),
});

export type InsertInvoice = z.infer<typeof insertInvoiceSchema>;
export type Invoice = typeof invoices.$inferSelect;

// Studio Jobs - producer-facing pipeline tracker for a client's work (novi upit -> snimanje -> mix -> mastering -> revizija -> isporuceno)
export const studioJobs = pgTable("studio_jobs", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }), // Client
  stage: text("stage").notNull().default("novi_upit"),
  contractId: integer("contract_id").references(() => contracts.id, { onDelete: "set null" }),
  invoiceId: integer("invoice_id").references(() => invoices.id, { onDelete: "set null" }),
  portalId: integer("portal_id").references(() => clientPortals.id, { onDelete: "set null" }),
  notes: text("notes"),
  deliveryDate: timestamp("delivery_date"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdBy: integer("created_by").notNull().references(() => users.id), // Admin who created the job
  // Set once, the first time a job's stage becomes "isporuceno" - guards the
  // auto review-request email/notification against firing again if a
  // producer moves the job back out of "isporuceno" and delivers it again.
  reviewRequestedAt: timestamp("review_requested_at"),
}, (table) => ({
  userIdx: index("studio_jobs_user_idx").on(table.userId),
  stageIdx: index("studio_jobs_stage_idx").on(table.stage),
}));

export const insertStudioJobSchema = createInsertSchema(studioJobs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  title: z.string().min(1, "Naziv posla je obavezan"),
  userId: z.number().int().positive("Klijent je obavezan"),
  stage: z.enum(JOB_STAGES).default("novi_upit"),
  contractId: z.number().int().positive().optional().nullable(),
  invoiceId: z.number().int().positive().optional().nullable(),
  portalId: z.number().int().positive().optional().nullable(),
  notes: z.string().optional().nullable(),
  deliveryDate: z.date().or(z.string()).optional().nullable(),
});

export type InsertStudioJob = z.infer<typeof insertStudioJobSchema>;
export type StudioJob = typeof studioJobs.$inferSelect;

// One row per stage a job has ever entered (including its initial stage at
// creation) - lets us compute how long jobs actually spend in each stage
// (Radna tabla bottleneck analytics), which a single `stage` column on
// studio_jobs can't answer since it's overwritten on every transition.
export const jobStageHistory = pgTable("job_stage_history", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id").notNull().references(() => studioJobs.id, { onDelete: "cascade" }),
  stage: text("stage").notNull(),
  enteredAt: timestamp("entered_at").defaultNow().notNull(),
}, (table) => ({
  jobIdx: index("job_stage_history_job_idx").on(table.jobId),
}));

export type JobStageHistory = typeof jobStageHistory.$inferSelect;

// Client-submitted "brief" for a job - reference tracks/mood description sent
// before the session, so the producer has context walking in instead of
// spending studio time on "what sound are you going for". One per job
// (upserted - the client can revise it up until the producer starts using
// it). referenceLinks is a JSON string[] (YouTube/Spotify/SoundCloud URLs
// etc, no validation on the domain - just free-form reference links).
export const jobBriefs = pgTable("job_briefs", {
  id: serial("id").primaryKey(),
  jobId: integer("job_id").notNull().unique().references(() => studioJobs.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  description: text("description").notNull(),
  referenceLinks: text("reference_links"), // JSON string[]
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const upsertJobBriefSchema = z.object({
  description: z.string().trim().min(10, "Opiši malo detaljnije šta imaš na umu").max(2000, "Opis je predugačak"),
  referenceLinks: z.array(z.string().trim().url("Neispravan link")).max(10, "Najviše 10 referenci").optional().default([]),
});

export type InsertJobBrief = z.infer<typeof upsertJobBriefSchema>;
export type JobBrief = typeof jobBriefs.$inferSelect;

// Client-submitted testimonials, prompted automatically when their job hits
// "isporuceno" (see the review-request email/notification in routes.ts).
// status starts "pending" - an admin must approve before it's usable as a
// real public quote (CLAUDE.md forbids fake hardcoded testimonials; this is
// the real, sourced replacement for that).
export const testimonials = pgTable("testimonials", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  jobId: integer("job_id").notNull().references(() => studioJobs.id, { onDelete: "cascade" }),
  text: text("text").notNull(),
  status: text("status").notNull().default("pending"), // pending | approved | rejected
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  jobIdx: index("testimonials_job_idx").on(table.jobId),
  userIdx: index("testimonials_user_idx").on(table.userId),
}));

export const insertTestimonialSchema = createInsertSchema(testimonials).omit({
  id: true,
  status: true,
  createdAt: true,
}).extend({
  text: z.string().trim().min(10, "Utisak mora imati bar 10 karaktera").max(1000, "Utisak je predugačak"),
  jobId: z.number().int().positive(),
});

export type InsertTestimonial = z.infer<typeof insertTestimonialSchema>;
export type Testimonial = typeof testimonials.$inferSelect;

// News articles - /news portal (music news, releases, artist coverage), editable by
// "editor"/"marketing" admin roles. SEO fields are stored per-article so each post can rank
// on its own for an artist name search, not just the site's homepage keywords.
export const newsArticles = pgTable("news_articles", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  slug: varchar("slug", { length: 200 }).notNull().unique(),
  excerpt: text("excerpt").notNull(),
  content: text("content").notNull(), // rich HTML from the TipTap editor
  coverImage: text("cover_image"),
  tags: text("tags"), // comma-separated, shown on the article and folded into keywords if seoKeywords is empty
  seoTitle: text("seo_title"),
  seoDescription: text("seo_description"),
  seoKeywords: text("seo_keywords"), // comma-separated meta keywords / artist names
  category: text("category"), // rubrika, see shared/news.ts NEWS_CATEGORIES
  smartLinkSlug: text("smart_link_slug"), // optional release shown as a "Poslušaj" card
  status: text("status").notNull().default("draft"), // "draft" | "published"
  publishedAt: timestamp("published_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdBy: integer("created_by").notNull().references(() => users.id),
}, (table) => ({
  slugIdx: index("news_articles_slug_idx").on(table.slug),
  statusIdx: index("news_articles_status_idx").on(table.status),
  publishedAtIdx: index("news_articles_published_at_idx").on(table.publishedAt),
}));

export const insertNewsArticleSchema = createInsertSchema(newsArticles).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  createdBy: true,
}).extend({
  title: z.string().min(1, "Naslov je obavezan"),
  slug: z.string().min(1, "Slug je obavezan").regex(/^[a-z0-9-]+$/, "Slug sme sadržati samo mala slova, brojeve i crtice"),
  excerpt: z.string().min(1, "Kratak opis je obavezan"),
  content: z.string().min(1, "Sadržaj je obavezan"),
  coverImage: z.string().optional().nullable(),
  tags: z.string().optional().nullable(),
  seoTitle: z.string().optional().nullable(),
  seoDescription: z.string().optional().nullable(),
  seoKeywords: z.string().optional().nullable(),
  status: z.enum(["draft", "published"]).default("draft"),
  publishedAt: z.date().or(z.string()).optional().nullable(),
});

export type InsertNewsArticle = z.infer<typeof insertNewsArticleSchema>;
export type NewsArticle = typeof newsArticles.$inferSelect;

// Rights Protection ("Zaštita prava") - internal evidence tool (producer/admin only),
// independent from the contracts/licenses system. Records a SHA-256 hash + upload timestamp
// of a file (song audio or brand asset like a logo) as internal proof-of-existence. For audio,
// a heuristic spectral fingerprint is also computed so a suspect recording found later (different
// bitrate/trim) can be compared against the archive. This is NOT an official copyright
// registration (SOKOJ) - just internal, timestamped evidence. `claimedCreationDate` is a
// user-asserted date (e.g. "logo posted to Facebook in 2020") - it is NOT proven by the hash,
// which only proves the file existed at upload time; corroborating evidence (a link, a screenshot
// reference) belongs in `notes`.
export const rightsProtections = pgTable("rights_protections", {
  id: serial("id").primaryKey(),
  certificateNumber: varchar("certificate_number", { length: 30 }).notNull().unique(),
  assetType: text("asset_type").notNull(), // "audio" | "image" - controls fingerprinting and certificate wording
  title: text("title").notNull(),
  creatorName: text("creator_name").notNull(), // artist/author for a song, or the owning brand/person for a logo
  clientName: text("client_name"), // informational only, not an FK - the party the evidence may be used against
  notes: text("notes"),
  claimedCreationDate: text("claimed_creation_date"), // user-asserted "YYYY-MM-DD", unverified by the hash itself
  fileUrl: text("file_url").notNull(), // Cloudinary secure_url
  originalFilename: text("original_filename").notNull(),
  fileSizeBytes: integer("file_size_bytes").notNull(),
  mimeType: text("mime_type").notNull(),
  fileHash: varchar("file_hash", { length: 64 }).notNull(), // SHA-256 hex of the exact bytes received, computed before the Cloudinary upload
  fingerprint: text("fingerprint"), // JSON-stringified number[] (heuristic spectral fingerprint, audio only), null if not applicable/failed
  verificationHash: varchar("verification_hash", { length: 64 }).notNull(),
  uploadedBy: integer("uploaded_by").notNull().references(() => users.id),
  // the client account that sees this certificate on their Dashboard (assigned in admin, optional)
  ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertRightsProtectionSchema = createInsertSchema(rightsProtections).omit({
  id: true,
  createdAt: true,
  certificateNumber: true,
  verificationHash: true,
  uploadedBy: true,
  ownerId: true,
  fingerprint: true,
}).extend({
  assetType: z.enum(["audio", "image"]),
  title: z.string().min(1, "Naslov je obavezan"),
  creatorName: z.string().min(1, "Ime autora/vlasnika je obavezno"),
  clientName: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  claimedCreationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Format datuma mora biti GGGG-MM-DD").optional().nullable(),
  fileUrl: z.string().min(1, "Fajl je obavezan"),
  originalFilename: z.string().min(1),
  fileSizeBytes: z.number().int().positive(),
  mimeType: z.string().min(1),
  fileHash: z.string().length(64, "Neispravan hash fajla"),
});

export type InsertRightsProtection = z.infer<typeof insertRightsProtectionSchema>;
export type RightsProtection = typeof rightsProtections.$inferSelect;

// Community Messages - insert schema and types
export const insertCommunityMessageSchema = createInsertSchema(communityMessages).omit({
  id: true,
  createdAt: true,
  userId: true,
}).extend({
  message: z.string().min(1, "Poruka ne može biti prazna").max(85, "Poruka može imati maksimalno 85 karaktera"),
});

export type InsertCommunityMessage = z.infer<typeof insertCommunityMessageSchema>;

// Admin Calendar - day status tracking
export const calendarDays = pgTable("calendar_days", {
  date: text("date").primaryKey(), // "YYYY-MM-DD"
  status: text("status"), // "green" | "red" | "yellow" | "blue" | null
  note: text("note"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  updatedById: integer("updated_by_id").references(() => users.id),
});

export type CalendarDay = typeof calendarDays.$inferSelect;
export type CommunityMessage = typeof communityMessages.$inferSelect;

// ─── Client Portal tables ─────────────────────────────────────────────────────

export const clientPortals = pgTable("client_portals", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  clientName: text("client_name").notNull(),
  shareToken: text("share_token").notNull().unique(),
  createdBy: integer("created_by").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const portalVersions = pgTable("portal_versions", {
  id: serial("id").primaryKey(),
  portalId: integer("portal_id").notNull().references(() => clientPortals.id, { onDelete: "cascade" }),
  versionName: text("version_name").notNull(),
  audioUrl: text("audio_url").notNull(),
  approved: boolean("approved").notNull().default(false),
  approvedAt: timestamp("approved_at"),
  approvedByName: text("approved_by_name"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const portalComments = pgTable("portal_comments", {
  id: serial("id").primaryKey(),
  versionId: integer("version_id").notNull().references(() => portalVersions.id, { onDelete: "cascade" }),
  authorName: text("author_name").notNull(),
  authorType: text("author_type").notNull().default("client"),
  timestampSeconds: integer("timestamp_seconds").notNull(),
  text: text("text").notNull(),
  resolved: boolean("resolved").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ClientPortal = typeof clientPortals.$inferSelect;
export type PortalVersion = typeof portalVersions.$inferSelect;
export type PortalComment = typeof portalComments.$inferSelect;

// ─── Smart Links ──────────────────────────────────────────────────────────────

export const smartLinks = pgTable("smart_links", {
  id: serial("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  artist: text("artist").notNull(),
  coverUrl: text("cover_url"),
  spotifyUrl: text("spotify_url"),
  youtubeUrl: text("youtube_url"),
  appleMusicUrl: text("apple_music_url"),
  soundcloudUrl: text("soundcloud_url"),
  tidalUrl: text("tidal_url"),
  deezerUrl: text("deezer_url"),
  userId: integer("user_id").references(() => users.id, { onDelete: "set null" }), // "Owner" - assigned user who may edit cover/platform URLs from their dashboard
  // Staff pick for the main site (header "Najnovije izdanje" card). The music.studioleflow.com list shows every link.
  featured: boolean("featured").notNull().default(false),
  // "Odabrani radovi" carousel on the homepage (owner, 2026-12-06): position
  // in the carousel (null = not shown) and the studio's credit on the song.
  showcaseOrder: integer("showcase_order"),
  showcaseCredit: text("showcase_credit"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const smartLinkClicks = pgTable("smart_link_clicks", {
  id: serial("id").primaryKey(),
  smartLinkId: integer("smart_link_id").notNull().references(() => smartLinks.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(),
  ipAddress: text("ip_address"), // nullable - only present for clicks recorded after this field was added
  clickedAt: timestamp("clicked_at").defaultNow().notNull(),
});

export const insertSmartLinkSchema = createInsertSchema(smartLinks).omit({ id: true, createdAt: true }).extend({
  slug: z.string().min(1, "Slug je obavezan").regex(/^[a-z0-9-]+$/, "Slug može sadržati samo mala slova, brojeve i crtice"),
  title: z.string().min(1, "Naslov je obavezan"),
  artist: z.string().min(1, "Ime izvođača je obavezno"),
  spotifyUrl: z.string().url("Nevažeći URL").optional().nullable().or(z.literal("")),
  youtubeUrl: z.string().url("Nevažeći URL").optional().nullable().or(z.literal("")),
  appleMusicUrl: z.string().url("Nevažeći URL").optional().nullable().or(z.literal("")),
  soundcloudUrl: z.string().url("Nevažeći URL").optional().nullable().or(z.literal("")),
  tidalUrl: z.string().url("Nevažeći URL").optional().nullable().or(z.literal("")),
  deezerUrl: z.string().url("Nevažeći URL").optional().nullable().or(z.literal("")),
});

export type InsertSmartLink = z.infer<typeof insertSmartLinkSchema>;
export type SmartLink = typeof smartLinks.$inferSelect;
export type SmartLinkClick = typeof smartLinkClicks.$inferSelect;

// ─── Community Feed ───────────────────────────────────────────────────────────

export const posts = pgTable("posts", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull().default("status"), // status | demo | moment | collab
  content: text("content"),
  audioUrl: text("audio_url"),
  imageUrl: text("image_url"),
  collabTag: text("collab_tag"), // beatmaker | vokal | tekstar | producent
  featuredUntil: timestamp("featured_until"), // "Ploča dana" reward - sorts first in the feed until this time
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const postLikes = pgTable("post_likes", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  uniq: unique().on(t.postId, t.userId),
}));

export const postComments = pgTable("post_comments", {
  id: serial("id").primaryKey(),
  postId: integer("post_id").notNull().references(() => posts.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type Post = typeof posts.$inferSelect;
export type PostLike = typeof postLikes.$inferSelect;
export type PostComment = typeof postComments.$inferSelect;

// ─── Notifications ────────────────────────────────────────────────────────────

export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  fromUserId: integer("from_user_id").references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // "like" | "comment" | "mention"
  postId: integer("post_id").references(() => posts.id, { onDelete: "cascade" }),
  link: text("link"), // where a click goes; null = /zajednica (feed notifications)
  message: text("message").notNull(),
  read: boolean("read").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type Notification = typeof notifications.$inferSelect;

// ─── Web Push subscriptions ───────────────────────────────────────────────────
// One row per browser/device a user enabled notifications on. Rows are removed
// when the push service reports the subscription gone (404/410).

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  endpoint: text("endpoint").notNull().unique(),
  p256dh: text("p256dh").notNull(),
  auth: text("auth").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  userIdx: index("push_subscriptions_user_idx").on(t.userId),
}));

export type PushSubscriptionRow = typeof pushSubscriptions.$inferSelect;

// ─── Ploča dana (daily spin) ────────────────────────────────────────────────
// One spin per user per Belgrade day; the reward is decided server-side.
// Reward keys: see SPIN_REWARDS in server/spin.ts.
export const dailySpins = pgTable("daily_spins", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  spinDate: text("spin_date").notNull(), // YYYY-MM-DD, Europe/Belgrade
  reward: text("reward").notNull(),
  ipAddress: text("ip_address"), // one spin per IP per day (see getSpinIp in server/spin.ts)
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  userDateUnique: unique("daily_spins_user_date_unique").on(table.userId, table.spinDate),
  dateIdx: index("daily_spins_date_idx").on(table.spinDate),
  ipDateUnique: uniqueIndex("daily_spins_ip_date_unique").on(table.ipAddress, table.spinDate).where(sql`ip_address IS NOT NULL`),
}));

export type DailySpin = typeof dailySpins.$inferSelect;

// Studio vouchers won on the Ploča dana (e.g. 50% off recording + mix/master).
// Non-transferable, tied to the account; staff marks them redeemed in the admin "Vaučeri" tab.
export const vouchers = pgTable("vouchers", {
  id: serial("id").primaryKey(),
  code: text("code").notNull().unique(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // studio_50 (old Ploča prize) | shop (bought with Studio Coins)
  title: text("title"), // e.g. "20% popusta na snimanje + mix/master" (shop vouchers)
  percentOff: integer("percent_off"),
  spinId: integer("spin_id").references(() => dailySpins.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at").notNull(),
  redeemedAt: timestamp("redeemed_at"),
  redeemedBy: integer("redeemed_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  userIdx: index("vouchers_user_idx").on(table.userId),
}));

export type Voucher = typeof vouchers.$inferSelect;

// ─── Studio Coins (SC) ──────────────────────────────────────────────────────
// Earned only (Ploča dana + correct Pogodi Pesmu answers), never sold for
// money. Balance = SUM(amount). One ledger row per earning event, enforced by
// a partial unique index on (reason, ref_id) for "spin"/"game".
export const coinLedger = pgTable("coin_ledger", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(), // + earned, - spent
  reason: text("reason").notNull(),    // spin | game | purchase | admin
  refId: integer("ref_id"),            // daily_spins.id / daily_guesses.id / shop_purchases.id
  note: text("note"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  userIdx: index("coin_ledger_user_idx").on(table.userId),
  // one payout per (reason, event): spin id, guess id, testimonial id, referral id, leaderboard week+place...
  refUnique: uniqueIndex("coin_ledger_ref_unique").on(table.reason, table.refId).where(sql`ref_id IS NOT NULL`),
}));

export type CoinLedgerEntry = typeof coinLedger.$inferSelect;

// Shop items, managed by staff in the admin "Prodavnica" tab.
export const shopItems = pgTable("shop_items", {
  id: serial("id").primaryKey(),
  kind: text("kind").notNull(), // studio_voucher | avatar_frame
  title: text("title").notNull(),
  description: text("description"),
  priceSc: integer("price_sc").notNull(),
  percentOff: integer("percent_off"),     // studio_voucher
  durationDays: integer("duration_days"), // avatar_frame
  monthlyStock: integer("monthly_stock"), // null = unlimited; site-wide per Belgrade month
  active: boolean("active").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type ShopItem = typeof shopItems.$inferSelect;

export const shopPurchases = pgTable("shop_purchases", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  itemId: integer("item_id").references(() => shopItems.id, { onDelete: "set null" }),
  itemTitle: text("item_title").notNull(),
  priceSc: integer("price_sc").notNull(),
  voucherId: integer("voucher_id").references(() => vouchers.id, { onDelete: "set null" }),
  month: text("month").notNull(), // YYYY-MM (Belgrade) - for monthly stock
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  itemMonthIdx: index("shop_purchases_item_month_idx").on(table.itemId, table.month),
}));

export type ShopPurchase = typeof shopPurchases.$inferSelect;

// "Pozovi prijatelja": invitee claims the inviter's code right after signing up;
// both get coins once the invitee has been active on 3 different days
// (server/engagement-jobs.ts). Same-network pairs are blocked, not paid.
export const referrals = pgTable("referrals", {
  id: serial("id").primaryKey(),
  inviterId: integer("inviter_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  inviteeId: integer("invitee_id").notNull().unique().references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"), // pending | rewarded | blocked | capped
  claimIp: text("claim_ip"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  rewardedAt: timestamp("rewarded_at"),
}, (table) => ({
  inviterIdx: index("referrals_inviter_idx").on(table.inviterId),
}));

export type Referral = typeof referrals.$inferSelect;

// Notification categories a user can switch off in Podešavanja (push + the
// weekly email). Keep labels user-facing Serbian.
export const NOTIFICATION_CATEGORIES = [
  { key: "messages", label: "Poruke", desc: "Kad ti neko pošalje poruku." },
  { key: "community", label: "Zajednica", desc: "Lajkovi, komentari i pominjanja na tvojim objavama." },
  { key: "jobs", label: "Moja pesma", desc: "Kad tvoja pesma pređe u sledeću fazu u studiju." },
  { key: "game", label: "Pogodi Pesmu", desc: "Podsetnik pred početak dnevne igre." },
  { key: "spin", label: "Ploča dana", desc: "Uveče, ako imaš niz i još nisi zavrteo ploču." },
  { key: "challenge", label: "Izazov meseca", desc: "Nova tema i podsetnik dan pre roka." },
  { key: "rewards", label: "Nagrade i coini", desc: "Kad dobiješ coine, nov rang ili nagradu sa tabele." },
  { key: "live", label: "Slušanje uživo", desc: "Kad te studio pozove da slušaš miks uživo." },
  { key: "weekly_report", label: "Nedeljni izveštaj", desc: "Ponedeljkom: koliko je ljudi otvorilo tvoje smart linkove (email i obaveštenje)." },
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number]["key"];

// ─── Error log (admin "Greške") ──────────────────────────────────────────────
// Grouped by fingerprint: the same error bumps `count`/`lastSeen` instead of
// adding rows. Fed by server/error-log.ts (5xx responses, console.error with an
// Error, uncaught errors) and POST /api/client-errors (browser errors).
export const errorLogs = pgTable("error_logs", {
  id: serial("id").primaryKey(),
  fingerprint: text("fingerprint").notNull().unique(),
  source: text("source").notNull(), // server | client
  message: text("message").notNull(),
  stack: text("stack"),
  route: text("route"),
  status: integer("status"),
  count: integer("count").notNull().default(1),
  lastUserId: integer("last_user_id"),
  firstSeen: timestamp("first_seen").defaultNow().notNull(),
  lastSeen: timestamp("last_seen").defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at"),
});

export type ErrorLog = typeof errorLogs.$inferSelect;
