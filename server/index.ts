import express, { type Request, Response, NextFunction } from "express";
import { MIXPREP_SQL } from "./mixprep/migrations";
import { getTrustedClientIp } from "./client-ip";
import compression from "compression";
import path from "path";
import { registerRoutes } from "./routes";
import { setupVite, serveStatic, log } from "./vite";
import { registerHtmlMetaRoutes } from "./seo-meta";
import { seedCmsContent } from "./seed";
import { WebSocketServer, WebSocket } from "ws";
import { createLiveStreamServer } from "./live-stream";
import { storage } from "./storage";
import { setBroadcastFunction, setNotificationFunction, setOnlineUsersAccessor } from "./websocket-helpers";
import { pool } from "./db";
import { initPush } from "./push";
import { startEngagementJobs } from "./engagement-jobs";
import { installErrorLogging, errorResponseLogger, recordError } from "./error-log";

installErrorLogging();

async function runMigrations() {
  const client = await pool.connect();
  try {
    // Add verification_hash column if it doesn't exist (license system)
    await client.query(`
      ALTER TABLE contracts
        ADD COLUMN IF NOT EXISTS verification_hash VARCHAR(64) UNIQUE;
    `);
    // Widen contract_number column if it's still VARCHAR(20)
    await client.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_name = 'contracts'
            AND column_name = 'contract_number'
            AND character_maximum_length < 25
        ) THEN
          ALTER TABLE contracts ALTER COLUMN contract_number TYPE VARCHAR(25);
        END IF;
      END$$;
    `);
    // Create calendar_days table if it doesn't exist
    await client.query(`
      CREATE TABLE IF NOT EXISTS calendar_days (
        date TEXT PRIMARY KEY,
        status TEXT,
        note TEXT,
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_by_id INTEGER REFERENCES users(id)
      );
    `);
    // Create daily_challenges table
    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_challenges (
        id SERIAL PRIMARY KEY,
        challenge_date TEXT NOT NULL UNIQUE,
        youtube_url TEXT NOT NULL,
        correct_answers TEXT NOT NULL,
        clip_start_seconds INTEGER NOT NULL DEFAULT 30,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    // Create daily_guesses table
    await client.query(`
      CREATE TABLE IF NOT EXISTS daily_guesses (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        challenge_date TEXT NOT NULL,
        answer TEXT NOT NULL,
        correct BOOLEAN NOT NULL,
        guessed_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE(user_id, challenge_date)
      );
    `);
    // Create weekly_prizes table
    await client.query(`
      CREATE TABLE IF NOT EXISTS weekly_prizes (
        id SERIAL PRIMARY KEY,
        week_start TEXT NOT NULL UNIQUE,
        discount_pct INTEGER NOT NULL DEFAULT 20,
        prize_description TEXT NOT NULL,
        promo_code TEXT,
        winner_user_id INTEGER REFERENCES users(id),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    // Add game open time control columns
    await client.query(`
      ALTER TABLE daily_challenges
        ADD COLUMN IF NOT EXISTS open_hour INTEGER NOT NULL DEFAULT 17,
        ADD COLUMN IF NOT EXISTS open_minute INTEGER NOT NULL DEFAULT 0;
    `);
    // Web push subscriptions + public artist profile fields
    await client.query(`
      CREATE TABLE IF NOT EXISTS push_subscriptions (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        endpoint TEXT NOT NULL UNIQUE,
        p256dh TEXT NOT NULL,
        auth TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS push_subscriptions_user_idx ON push_subscriptions(user_id);
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS public_profile BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS bio TEXT,
        ADD COLUMN IF NOT EXISTS rank_locked BOOLEAN NOT NULL DEFAULT FALSE;
    `);
    // Contact form: optional link to a demo recording
    await client.query(`
      ALTER TABLE contact_submissions
        ADD COLUMN IF NOT EXISTS demo_url TEXT;
    `);
    // Add audio clip URL column
    await client.query(`
      ALTER TABLE daily_challenges
        ADD COLUMN IF NOT EXISTS clip_url TEXT;
    `);
    // Drop legacy youtube_url column (removed from schema - was NOT NULL, causes insert failures)
    await client.query(`
      ALTER TABLE daily_challenges
        DROP COLUMN IF EXISTS youtube_url;
    `);
    // Add reply-to column on messages
    await client.query(`
      ALTER TABLE messages
        ADD COLUMN IF NOT EXISTS reply_to_id INTEGER REFERENCES messages(id) ON DELETE SET NULL;
    `);
    log('[Migrations] Core schema migrations applied successfully', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on core migrations: ${err.message}`, 'express');
  }

  // Client Portal tables - separate try so they always run even if earlier migrations fail
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS client_portals (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        client_name TEXT NOT NULL,
        share_token TEXT NOT NULL UNIQUE,
        created_by INTEGER NOT NULL REFERENCES users(id),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS portal_versions (
        id SERIAL PRIMARY KEY,
        portal_id INTEGER NOT NULL REFERENCES client_portals(id) ON DELETE CASCADE,
        version_name TEXT NOT NULL,
        audio_url TEXT NOT NULL,
        approved BOOLEAN NOT NULL DEFAULT FALSE,
        approved_at TIMESTAMP,
        approved_by_name TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS portal_comments (
        id SERIAL PRIMARY KEY,
        version_id INTEGER NOT NULL REFERENCES portal_versions(id) ON DELETE CASCADE,
        author_name TEXT NOT NULL,
        author_type TEXT NOT NULL DEFAULT 'client',
        timestamp_seconds INTEGER NOT NULL,
        text TEXT NOT NULL,
        resolved BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    log('[Migrations] Client Portal tables ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on portal tables: ${err.message}`, 'express');
  }

  // Messaging feature extensions - separate try so they always run
  try {
    await client.query(`
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS edited_at TIMESTAMP;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS audio_url TEXT;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS audio_name TEXT;
      ALTER TABLE messages ADD COLUMN IF NOT EXISTS audio_duration INTEGER;
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS message_reactions (
        id SERIAL PRIMARY KEY,
        message_id INTEGER NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        emoji TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE(message_id, user_id, emoji)
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS user_blocks (
        id SERIAL PRIMARY KEY,
        blocker_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        blocked_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE(blocker_id, blocked_id)
      );
      CREATE INDEX IF NOT EXISTS user_blocks_blocked_idx ON user_blocks(blocked_id);
      CREATE TABLE IF NOT EXISTS user_reports (
        id SERIAL PRIMARY KEY,
        reporter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reported_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        reason TEXT NOT NULL,
        note TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS user_reports_open_idx ON user_reports(resolved_at, created_at);
    `);
    log('[Migrations] Messaging extensions (edited_at, reactions, blocks, reports) ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on messaging extensions: ${err.message}`, 'express');
  }

  // Smart Links tables
  try {
    await client.query(`
      CREATE TABLE IF NOT EXISTS smart_links (
        id SERIAL PRIMARY KEY,
        slug TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        artist TEXT NOT NULL,
        cover_url TEXT,
        spotify_url TEXT,
        youtube_url TEXT,
        apple_music_url TEXT,
        soundcloud_url TEXT,
        tidal_url TEXT,
        deezer_url TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      CREATE TABLE IF NOT EXISTS smart_link_clicks (
        id SERIAL PRIMARY KEY,
        smart_link_id INTEGER NOT NULL REFERENCES smart_links(id) ON DELETE CASCADE,
        platform TEXT NOT NULL,
        clicked_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client.query(`
      ALTER TABLE smart_links ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    `);
    await client.query(`
      ALTER TABLE smart_links ADD COLUMN IF NOT EXISTS featured BOOLEAN NOT NULL DEFAULT false;
    `);
    await client.query(`
      ALTER TABLE smart_links ADD COLUMN IF NOT EXISTS showcase_order INTEGER;
      ALTER TABLE smart_links ADD COLUMN IF NOT EXISTS showcase_credit TEXT;
    `);
    await client.query(`
      ALTER TABLE smart_link_clicks ADD COLUMN IF NOT EXISTS ip_address TEXT;
    `);
    log('[Migrations] Smart Links tables ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on smart links tables: ${err.message}`, 'express');
  } finally {
    client.release();
  }

  // Community Feed tables
  const client4 = await pool.connect();
  try {
    await client4.query(`
      CREATE TABLE IF NOT EXISTS posts (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL DEFAULT 'status',
        content TEXT,
        audio_url TEXT,
        image_url TEXT,
        collab_tag TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client4.query(`
      CREATE TABLE IF NOT EXISTS post_likes (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        UNIQUE(post_id, user_id)
      );
    `);
    await client4.query(`
      CREATE TABLE IF NOT EXISTS post_comments (
        id SERIAL PRIMARY KEY,
        post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        content TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    log('[Migrations] Community Feed tables ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on community feed tables: ${err.message}`, 'express');
  } finally {
    client4.release();
  }

  // ─── Notifications + user flags ──────────────────────────────────────────
  const client5 = await pool.connect();
  try {
    await client5.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS is_verified_artist BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS available_for_collab BOOLEAN NOT NULL DEFAULT FALSE;
    `);
    await client5.query(`
      CREATE TABLE IF NOT EXISTS notifications (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        from_user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
        message TEXT NOT NULL,
        read BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    log('[Migrations] Notifications + user flags ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on notifications: ${err.message}`, 'express');
  } finally {
    client5.release();
  }

  // ─── Google OAuth account linking ────────────────────────────────────────
  const client6 = await pool.connect();
  try {
    await client6.query(`
      ALTER TABLE users
        ADD COLUMN IF NOT EXISTS google_id TEXT UNIQUE;
    `);
    log('[Migrations] Google OAuth column ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on google_id column: ${err.message}`, 'express');
  } finally {
    client6.release();
  }

  // ─── Studio Jobs (producer pipeline board) ───────────────────────────────
  const client7 = await pool.connect();
  try {
    await client7.query(`
      CREATE TABLE IF NOT EXISTS studio_jobs (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        stage TEXT NOT NULL DEFAULT 'novi_upit',
        contract_id INTEGER REFERENCES contracts(id) ON DELETE SET NULL,
        invoice_id INTEGER REFERENCES invoices(id) ON DELETE SET NULL,
        portal_id INTEGER REFERENCES client_portals(id) ON DELETE SET NULL,
        notes TEXT,
        delivery_date TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        created_by INTEGER NOT NULL REFERENCES users(id)
      );
    `);
    await client7.query(`
      CREATE INDEX IF NOT EXISTS studio_jobs_user_idx ON studio_jobs(user_id);
    `);
    await client7.query(`
      CREATE INDEX IF NOT EXISTS studio_jobs_stage_idx ON studio_jobs(stage);
    `);
    await client7.query(`
      ALTER TABLE studio_jobs ADD COLUMN IF NOT EXISTS review_requested_at TIMESTAMP;
    `);
    log('[Migrations] Studio Jobs table ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on studio_jobs table: ${err.message}`, 'express');
  } finally {
    client7.release();
  }

  // ─── News Articles (/news portal) ────────────────────────────────────────
  const client8 = await pool.connect();
  try {
    await client8.query(`
      CREATE TABLE IF NOT EXISTS news_articles (
        id SERIAL PRIMARY KEY,
        title TEXT NOT NULL,
        slug VARCHAR(200) NOT NULL UNIQUE,
        excerpt TEXT NOT NULL,
        content TEXT NOT NULL,
        cover_image TEXT,
        tags TEXT,
        seo_title TEXT,
        seo_description TEXT,
        seo_keywords TEXT,
        status TEXT NOT NULL DEFAULT 'draft',
        published_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW(),
        created_by INTEGER NOT NULL REFERENCES users(id)
      );
    `);
    await client8.query(`
      CREATE INDEX IF NOT EXISTS news_articles_slug_idx ON news_articles(slug);
    `);
    await client8.query(`
      CREATE INDEX IF NOT EXISTS news_articles_status_idx ON news_articles(status);
    `);
    await client8.query(`
      CREATE INDEX IF NOT EXISTS news_articles_published_at_idx ON news_articles(published_at);
    `);
    await client8.query(`ALTER TABLE news_articles ADD COLUMN IF NOT EXISTS category TEXT;`);
    await client8.query(`ALTER TABLE news_articles ADD COLUMN IF NOT EXISTS smart_link_slug TEXT;`);
    log('[Migrations] News Articles table ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on news_articles table: ${err.message}`, 'express');
  } finally {
    client8.release();
  }

  // ─── Rights Protection (Zaštita prava evidence tool) ─────────────────────
  const client9 = await pool.connect();
  try {
    await client9.query(`
      CREATE TABLE IF NOT EXISTS rights_protections (
        id SERIAL PRIMARY KEY,
        certificate_number VARCHAR(30) NOT NULL UNIQUE,
        asset_type TEXT NOT NULL,
        title TEXT NOT NULL,
        creator_name TEXT NOT NULL,
        client_name TEXT,
        notes TEXT,
        claimed_creation_date TEXT,
        file_url TEXT NOT NULL,
        original_filename TEXT NOT NULL,
        file_size_bytes INTEGER NOT NULL,
        mime_type TEXT NOT NULL,
        file_hash VARCHAR(64) NOT NULL,
        fingerprint TEXT,
        verification_hash VARCHAR(64) NOT NULL,
        uploaded_by INTEGER NOT NULL REFERENCES users(id),
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client9.query(`
      CREATE INDEX IF NOT EXISTS rights_protections_asset_type_idx ON rights_protections(asset_type);
    `);
    await client9.query(`
      CREATE INDEX IF NOT EXISTS rights_protections_file_hash_idx ON rights_protections(file_hash);
    `);
    // 2026-12-07: a certificate can be assigned to a client account (shown on their Dashboard)
    await client9.query(`
      ALTER TABLE rights_protections ADD COLUMN IF NOT EXISTS owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
    `);
    await client9.query(`
      CREATE INDEX IF NOT EXISTS rights_protections_owner_idx ON rights_protections(owner_id);
    `);
    log('[Migrations] Rights Protection table ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on rights_protections table: ${err.message}`, 'express');
  } finally {
    client9.release();
  }

  // ─── Ploča dana (daily spin) + vouchers + featured posts ────────────────
  const clientSpin = await pool.connect();
  try {
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS daily_spins (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        spin_date TEXT NOT NULL,
        reward TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        CONSTRAINT daily_spins_user_date_unique UNIQUE (user_id, spin_date)
      );
    `);
    await clientSpin.query(`CREATE INDEX IF NOT EXISTS daily_spins_date_idx ON daily_spins(spin_date);`);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS vouchers (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        type TEXT NOT NULL,
        spin_id INTEGER REFERENCES daily_spins(id) ON DELETE SET NULL,
        expires_at TIMESTAMP NOT NULL,
        redeemed_at TIMESTAMP,
        redeemed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await clientSpin.query(`CREATE INDEX IF NOT EXISTS vouchers_user_idx ON vouchers(user_id);`);
    await clientSpin.query(`ALTER TABLE posts ADD COLUMN IF NOT EXISTS featured_until TIMESTAMP;`);
    await clientSpin.query(`ALTER TABLE daily_spins ADD COLUMN IF NOT EXISTS ip_address TEXT;`);
    // Pogodi Pesmu anti-cheat: one answer per IP per day + server-side listen counter
    await clientSpin.query(`ALTER TABLE daily_guesses ADD COLUMN IF NOT EXISTS ip_address TEXT;`);
    await clientSpin.query(`CREATE UNIQUE INDEX IF NOT EXISTS daily_guesses_ip_date_unique ON daily_guesses(ip_address, challenge_date) WHERE ip_address IS NOT NULL;`);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS game_listens (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        challenge_date TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        CONSTRAINT game_listens_user_date_unique UNIQUE (user_id, challenge_date)
      );
    `);
    await clientSpin.query(`CREATE UNIQUE INDEX IF NOT EXISTS daily_spins_ip_date_unique ON daily_spins(ip_address, spin_date) WHERE ip_address IS NOT NULL;`);
    // Studio Coins + shop
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS avatar_frame_until TIMESTAMP;`);
    // WhatsApp account verification
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMP;`);
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_hash TEXT;`);
    await clientSpin.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_phone_hash_unique ON users(phone_hash) WHERE phone_hash IS NOT NULL;`);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS phone_verification_codes (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        code TEXT NOT NULL UNIQUE,
        expires_at TIMESTAMP NOT NULL,
        used_at TIMESTAMP,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await clientSpin.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS title TEXT;`);
    await clientSpin.query(`ALTER TABLE vouchers ADD COLUMN IF NOT EXISTS percent_off INTEGER;`);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS coin_ledger (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL,
        ref_id INTEGER,
        note TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await clientSpin.query(`CREATE INDEX IF NOT EXISTS coin_ledger_user_idx ON coin_ledger(user_id);`);
    // one payout per (reason, event) for every reason that carries a ref_id (replaces the spin/game-only index)
    await clientSpin.query(`DROP INDEX IF EXISTS coin_ledger_earn_unique;`);
    await clientSpin.query(`CREATE UNIQUE INDEX IF NOT EXISTS coin_ledger_ref_unique ON coin_ledger(reason, ref_id) WHERE ref_id IS NOT NULL;`);
    // notification preferences + referrals
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS notification_prefs JSON;`);
    // Flowline: plugin licence per account + notifications that link somewhere other than the feed
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS live_license_until TIMESTAMP;`);
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS live_trial_started_at TIMESTAMP;`);
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS live_device_hash TEXT;`);
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS live_device_bound_at TIMESTAMP;`);
    // MixPrep sandbox: licence column (site-owned) + the MixPrep developer's own mixprep_* tables
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS mixprep_license_until TIMESTAMP;`);
    for (const sql of MIXPREP_SQL) await clientSpin.query(sql);
    await clientSpin.query(`CREATE TABLE IF NOT EXISTS live_trial_devices (device_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT NOW());`);
    await clientSpin.query(`ALTER TABLE live_trial_devices ADD COLUMN IF NOT EXISTS ip_address TEXT;`);
    await clientSpin.query(`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS link TEXT;`);
    await clientSpin.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT;`);
    await clientSpin.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_unique ON users(referral_code) WHERE referral_code IS NOT NULL;`);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS referrals (
        id SERIAL PRIMARY KEY,
        inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        invitee_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'pending',
        claim_ip TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        rewarded_at TIMESTAMP
      );
    `);
    await clientSpin.query(`CREATE INDEX IF NOT EXISTS referrals_inviter_idx ON referrals(inviter_id);`);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS shop_items (
        id SERIAL PRIMARY KEY,
        kind TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT,
        price_sc INTEGER NOT NULL,
        percent_off INTEGER,
        duration_days INTEGER,
        monthly_stock INTEGER,
        active BOOLEAN NOT NULL DEFAULT TRUE,
        sort_order INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS shop_purchases (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        item_id INTEGER REFERENCES shop_items(id) ON DELETE SET NULL,
        item_title TEXT NOT NULL,
        price_sc INTEGER NOT NULL,
        voucher_id INTEGER REFERENCES vouchers(id) ON DELETE SET NULL,
        month TEXT NOT NULL,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await clientSpin.query(`CREATE INDEX IF NOT EXISTS shop_purchases_item_month_idx ON shop_purchases(item_id, month);`);
    // Starter catalogue (owner tunes prices/stock in admin "Prodavnica"); only seeded into an empty table.
    await clientSpin.query(`
      INSERT INTO shop_items (kind, title, description, price_sc, percent_off, duration_days, monthly_stock, sort_order)
      SELECT * FROM (VALUES
        ('studio_voucher', '10% popusta na snimanje + mix/master', 'Vaučer za jedan projekat, važi 60 dana.', 400, 10, NULL::int, 10, 1),
        ('studio_voucher', '20% popusta na snimanje + mix/master', 'Vaučer za jedan projekat, važi 60 dana.', 900, 20, NULL::int, 5, 2),
        ('studio_voucher', '50% popusta na snimanje + mix/master', 'Vaučer za jedan projekat, važi 60 dana.', 2500, 50, NULL::int, 2, 3),
        ('avatar_frame', 'Zlatni okvir za avatar', 'Okvir oko profilne slike na 30 dana - vidi se u zajednici i na profilu.', 250, NULL::int, 30, NULL::int, 4)
      ) AS v(kind, title, description, price_sc, percent_off, duration_days, monthly_stock, sort_order)
      WHERE NOT EXISTS (SELECT 1 FROM shop_items);
    `);
    await clientSpin.query(`
      CREATE TABLE IF NOT EXISTS error_logs (
        id SERIAL PRIMARY KEY,
        fingerprint TEXT NOT NULL UNIQUE,
        source TEXT NOT NULL,
        message TEXT NOT NULL,
        stack TEXT,
        route TEXT,
        status INTEGER,
        count INTEGER NOT NULL DEFAULT 1,
        last_user_id INTEGER,
        first_seen TIMESTAMP NOT NULL DEFAULT NOW(),
        last_seen TIMESTAMP NOT NULL DEFAULT NOW(),
        resolved_at TIMESTAMP
      );
    `);
    log('[Migrations] Daily spin / vouchers ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on daily spin tables: ${err.message}`, 'express');
  } finally {
    clientSpin.release();
  }

  // ─── Testimonials (client-submitted, prompted after job delivery) ────────
  const client10 = await pool.connect();
  try {
    await client10.query(`
      CREATE TABLE IF NOT EXISTS testimonials (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        job_id INTEGER NOT NULL REFERENCES studio_jobs(id) ON DELETE CASCADE,
        text TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client10.query(`
      CREATE INDEX IF NOT EXISTS testimonials_job_idx ON testimonials(job_id);
    `);
    await client10.query(`
      CREATE INDEX IF NOT EXISTS testimonials_user_idx ON testimonials(user_id);
    `);
    log('[Migrations] Testimonials table ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on testimonials table: ${err.message}`, 'express');
  } finally {
    client10.release();
  }

  // ─── Job Stage History (Radna tabla bottleneck analytics) ────────────────
  const client11 = await pool.connect();
  try {
    await client11.query(`
      CREATE TABLE IF NOT EXISTS job_stage_history (
        id SERIAL PRIMARY KEY,
        job_id INTEGER NOT NULL REFERENCES studio_jobs(id) ON DELETE CASCADE,
        stage TEXT NOT NULL,
        entered_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    await client11.query(`
      CREATE INDEX IF NOT EXISTS job_stage_history_job_idx ON job_stage_history(job_id);
    `);
    // Backfill: every existing job that has no history row yet gets one
    // synthesized from its current stage/createdAt, so analytics has a
    // starting point instead of an empty table after this deploy.
    await client11.query(`
      INSERT INTO job_stage_history (job_id, stage, entered_at)
      SELECT id, stage, created_at FROM studio_jobs
      WHERE id NOT IN (SELECT DISTINCT job_id FROM job_stage_history);
    `);
    log('[Migrations] Job Stage History table ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on job_stage_history table: ${err.message}`, 'express');
  } finally {
    client11.release();
  }

  // ─── Job Briefs (client reference/mood board before a session) ───────────
  const client12 = await pool.connect();
  try {
    await client12.query(`
      CREATE TABLE IF NOT EXISTS job_briefs (
        id SERIAL PRIMARY KEY,
        job_id INTEGER NOT NULL UNIQUE REFERENCES studio_jobs(id) ON DELETE CASCADE,
        user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        description TEXT NOT NULL,
        reference_links TEXT,
        created_at TIMESTAMP NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);
    log('[Migrations] Job Briefs table ready', 'express');
  } catch (err: any) {
    log(`[Migrations] Warning on job_briefs table: ${err.message}`, 'express');
  } finally {
    client12.release();
  }
}

const app = express();

// Enable gzip/brotli compression for all responses (LCP optimization)
app.use(compression({
  level: 9, // Maximum compression for production
  threshold: 512, // Compress responses larger than 512 bytes
  filter: (req: Request, res: Response) => {
    if (req.headers['x-no-compression']) {
      return false;
    }
    return compression.filter(req, res);
  }
}));

// Serve static files from attached_assets directory with aggressive cache headers (LCP optimization)
app.use('/attached_assets', express.static(path.join(process.cwd(), 'attached_assets'), {
  maxAge: '1y',
  immutable: true,
  setHeaders: (res, filePath) => {
    // Add Cache-Control headers for optimal caching
    if (filePath.endsWith('.webp') || filePath.endsWith('.jpg') || filePath.endsWith('.png')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
    if (filePath.endsWith('.js') || filePath.endsWith('.css')) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
}));

// Serve static files from public directory (Open Graph images, etc.) with optimized caching
app.use('/public', express.static(path.join(process.cwd(), 'public'), {
  maxAge: '7d',
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.jpg') || filePath.endsWith('.png') || filePath.endsWith('.webp')) {
      res.setHeader('Cache-Control', 'public, max-age=604800'); // 7 days
    }
  }
}));

app.set('trust proxy', 1);
// Express's own req.ip would be Railway's edge (it appends itself as the last
// X-Forwarded-For hop), so every visitor would share a handful of addresses.
// Replace it with the real visitor (handles Cloudflare too) before any route
// or rate limiter reads it.
app.use((req, _res, next) => {
  const ip = getTrustedClientIp(req) ?? String(req.socket?.remoteAddress ?? "unknown");
  Object.defineProperty(req, "ip", { value: ip, configurable: true, enumerable: true });
  next();
});

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
// Meta's WhatsApp webhook can batch several messages - give it more room than
// the site-wide 10kb (body-parser skips the second parser once a body is read).
app.use('/api/whatsapp/webhook', express.json({
  limit: '512kb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.json({
  limit: '10kb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ limit: '10kb', extended: false }));
// Admin "Greške": every 5xx response is recorded with its route (server/error-log.ts)
app.use(errorResponseLogger);

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-XSS-Protection', '1; mode=block');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  // microphone=(self): Flowline talkback (hold to talk on /flowline/:id). Site-wide on purpose -
  // listeners often reach that page by in-app navigation, and the policy belongs to the document.
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; " +
    "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://accounts.google.com https://www.googletagmanager.com; " +
    "style-src 'self' 'unsafe-inline'; " +
    "font-src 'self'; " +
    "img-src 'self' data: https:; " +
    "media-src 'self' https://res.cloudinary.com; " +
    "connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com https://accounts.google.com https://www.googletagmanager.com https://*.google-analytics.com; " +
    "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://accounts.google.com; " +
    "frame-ancestors 'none';"
  );
  next();
});

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  try {
    // Log environment info
    const env = app.get("env");
    log(`Starting server in ${env} mode`);
    log(`PORT: ${process.env.PORT || '5000'}`);
    
    // Check critical environment variables - FAIL FAST if missing
    const missingEnvVars: string[] = [];
    
    // Critical environment variables required for the app to function
    if (!process.env.DATABASE_URL) {
      missingEnvVars.push('DATABASE_URL');
    }
    if (!process.env.SESSION_SECRET) {
      missingEnvVars.push('SESSION_SECRET');
    }
    
    if (missingEnvVars.length > 0) {
      const errorMsg = `FATAL: Missing required environment variables: ${missingEnvVars.join(', ')}`;
      log(errorMsg, 'express');
      console.error('\n' + '='.repeat(80));
      console.error('DEPLOYMENT CONFIGURATION ERROR');
      console.error('='.repeat(80));
      console.error('\nThe following environment variables are required but not set:');
      missingEnvVars.forEach(v => console.error(`  - ${v}`));
      console.error('\nRequired for all environments:');
      console.error('  - DATABASE_URL: PostgreSQL connection string');
      console.error('  - SESSION_SECRET: Secret key for session encryption');
      console.error('\nOptional (for specific features):');
      console.error('  - UPLOADTHING_TOKEN: For file uploads (avatars, MP3 files)');
      console.error('  - RESEND_API_KEY: For email functionality');
      console.error('  - RESEND_FROM_EMAIL: Sender email address');
      console.error('\nPlease add these in Replit Deployment → Secrets');
      console.error('='.repeat(80) + '\n');
      process.exit(1);
    }
    
    log('All required environment variables present', 'express');
    
    // Warn about optional environment variables in production
    const optionalWarnings: string[] = [];
    
    // Cloudinary: Check for required vars for file uploads
    if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
      optionalWarnings.push('CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET not set - file upload features (avatars, MP3 files) will be disabled');
    }
    
    // Resend: Check API key and from email separately
    if (!process.env.RESEND_API_KEY) {
      optionalWarnings.push('RESEND_API_KEY not set - email features (verification, password reset, contact form) will be disabled');
    }
    if (!process.env.RESEND_FROM_EMAIL) {
      optionalWarnings.push('RESEND_FROM_EMAIL not set - emails cannot be sent even if RESEND_API_KEY is configured');
    }
    
    if (optionalWarnings.length > 0 && env === 'production') {
      console.warn('\n' + '-'.repeat(80));
      console.warn('WARNING: Optional environment variables not configured:');
      console.warn('-'.repeat(80));
      optionalWarnings.forEach(warning => console.warn('  - ' + warning));
      console.warn('\nThe application will start, but some features will be unavailable.');
      console.warn('Add these secrets in Replit Deployment → Secrets to enable all features.');
      console.warn('-'.repeat(80) + '\n');
    }
    
    // Run safe schema migrations (idempotent - safe to run on every startup)
    await runMigrations();

    // Web Push needs the settings table (VAPID keys live there)
    await initPush();
    // Game/challenge reminders + earned-rank upgrades (1-minute in-process tick)
    startEngagementJobs();

    // Seed CMS content if needed
    await seedCmsContent();
    
    const server = await registerRoutes(app);
    
    // ===== WEBSOCKET SETUP (before routes need it) =====
    // Track online users: Map<userId, Set<WebSocket>>
    const onlineUsers = new Map<number, Set<WebSocket>>();
    
    // Track typing status: Map<conversationKey, Set<userId>>
    const typingUsers = new Map<string, Set<number>>();
    
    // Helper function to broadcast message to specific user (all their active connections)
    function broadcastToUser(userId: number, message: any) {
      const userSockets = onlineUsers.get(userId);
      if (userSockets) {
        const messageStr = JSON.stringify(message);
        userSockets.forEach(socket => {
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(messageStr);
          }
        });
      }
    }
    
    // Helper function to send notification to a specific user
    function sendNotification(userId: number, title: string, description?: string, variant: 'default' | 'destructive' = 'default') {
      broadcastToUser(userId, {
        type: 'notification',
        title,
        description,
        variant,
      });
    }
    
    // Helper function to get conversation key (canonical ordering)
    function getConversationKey(user1Id: number, user2Id: number): string {
      const [id1, id2] = user1Id < user2Id ? [user1Id, user2Id] : [user2Id, user1Id];
      return `${id1}-${id2}`;
    }
    
    // Make broadcastToUser, sendNotification, and onlineUsers available to routes IMMEDIATELY
    setBroadcastFunction(broadcastToUser);
    setNotificationFunction(sendNotification);
    setOnlineUsersAccessor(() => Array.from(onlineUsers.keys()));

    app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
      const status = err.status || err.statusCode || 500;
      log(`Error: ${err.message}`, 'express');
      console.error('Unhandled route error:', err);

      // Never send raw error text to the client (English, and it leaks internals).
      const friendly =
        status === 413 ? "Poslati podaci su preveliki." :
        status === 400 ? "Neispravan zahtev." :
        status < 500 ? "Zahtev nije mogao da se obradi." :
        "Greška na serveru. Pokušajte ponovo.";
      if (!res.headersSent) {
        res.status(status).json({ error: friendly });
      }
    });

    // importantly only setup vite in development and after
    // setting up all the other routes so the catch-all route
    // doesn't interfere with the other routes
    if (env === "development") {
      log('Setting up Vite dev server', 'express');
      await setupVite(app, server);
    } else {
      log('Setting up production static file serving', 'express');
      // Per-route og/twitter meta for social crawlers - must be registered before
      // the SPA catch-all in serveStatic.
      registerHtmlMetaRoutes(app);
      serveStatic(app);
    }

    // ALWAYS serve the app on the port specified in the environment variable PORT
    // Other ports are firewalled. Default to 5000 if not specified.
    // this serves both the API and the client.
    // It is the only port that is not firewalled.
    const port = parseInt(process.env.PORT || '5000', 10);
    server.listen({
      port,
      host: "0.0.0.0",
      reusePort: true,
    }, () => {
      log(`Server successfully started on port ${port}`);
      log(`Environment: ${env}`);
    });

    // Handle server errors
    server.on('error', (error: any) => {
      log(`Server error: ${error.message}`, 'express');
      console.error('Full error:', error);
      process.exit(1);
    });

    // ===== CLEANUP JOBS FOR REGISTRATION ABUSE PROTECTION =====
    // Run cleanup every hour to remove expired pending users and old registration attempts
    const CLEANUP_INTERVAL = 60 * 60 * 1000; // 1 hour in milliseconds
    
    const runCleanup = async () => {
      try {
        // Cleanup expired pending users (older than 24 hours)
        const expiredPending = await storage.cleanupExpiredPendingUsers();
        if (expiredPending > 0) {
          log(`[CLEANUP] Deleted ${expiredPending} expired pending users`);
        }

        // Cleanup old registration attempts (older than 1 hour)
        const oldAttempts = await storage.cleanupOldRegistrationAttempts(1);
        if (oldAttempts > 0) {
          log(`[CLEANUP] Deleted ${oldAttempts} old registration attempts`);
        }
      } catch (error) {
        console.error('[CLEANUP] Error during cleanup job:', error);
      }
    };

    // Run cleanup immediately on startup
    runCleanup();

    // Schedule cleanup to run every hour
    setInterval(runCleanup, CLEANUP_INTERVAL);
    log(`[CLEANUP] Scheduled cleanup job to run every ${CLEANUP_INTERVAL / 1000 / 60} minutes`);

    // ===== WEBSOCKET SERVER FOR REAL-TIME MESSAGING =====
    // One upgrade dispatcher for every WebSocket endpoint: two servers attached
    // with `{ server, path }` would each reject the other's path with a 400.
    // Unknown paths are left alone (Vite's HMR socket in dev).
    const wss = new WebSocketServer({ noServer: true });
    const liveWss = createLiveStreamServer();
    server.on('upgrade', (req, socket, head) => {
      const pathname = (req.url || '').split('?')[0];
      if (pathname === '/api/ws') {
        wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req));
      } else if (pathname === '/api/live') {
        liveWss.handleUpgrade(req, socket, head, ws => liveWss.emit('connection', ws, req));
      }
    });

    wss.on('connection', async (ws: WebSocket, _req) => {
      try {
        // Auth happens via JWT in the initial 'auth' message - no cookie required
        let userId: number | null = null;

        ws.on('message', async (data) => {
          try {
            const message = JSON.parse(data.toString());

            // Authentication handshake - validate JWT token
            if (message.type === 'auth' && !userId) {
              const { verifyToken } = await import('./jwt-auth');
              const token = message.token;
              if (!token) { ws.close(1008, 'Authentication failed'); return; }
              const payload = verifyToken(token);
              if (!payload) { ws.close(1008, 'Invalid token'); return; }
              const user = await storage.getUser(payload.userId);
              if (!user || user.banned) { ws.close(1008, 'Authentication failed'); return; }
              userId = user.id;

              if (!userId) {
                ws.close(1008, 'Authentication failed');
                return;
              }

              // Add user to online users
              if (!onlineUsers.has(userId)) {
                onlineUsers.set(userId, new Set());
              }
              onlineUsers.get(userId)!.add(ws);

              // Update last seen timestamp
              await storage.updateUserLastSeen(userId);

              // Notify user is online
              broadcastToUser(userId, {
                type: 'online_status',
                userId,
                online: true,
              });

              log(`[WebSocket] User ${userId} connected`);
              return;
            }

            if (!userId) {
              ws.close(1008, 'Not authenticated');
              return;
            }

            // Handle typing indicators
            if (message.type === 'typing_start') {
              const { receiverId } = message;
              const conversationKey = getConversationKey(userId, receiverId);
              const currentUserId = userId; // Capture for closure
              
              if (!typingUsers.has(conversationKey)) {
                typingUsers.set(conversationKey, new Set());
              }
              typingUsers.get(conversationKey)!.add(userId);

              // Notify receiver
              broadcastToUser(receiverId, {
                type: 'typing_start',
                userId,
              });

              // Auto-clear typing after 5 seconds
              setTimeout(() => {
                typingUsers.get(conversationKey)?.delete(currentUserId);
                broadcastToUser(receiverId, {
                  type: 'typing_stop',
                  userId: currentUserId,
                });
              }, 5000);
            }

            if (message.type === 'typing_stop') {
              const { receiverId } = message;
              const conversationKey = getConversationKey(userId, receiverId);
              typingUsers.get(conversationKey)?.delete(userId);

              broadcastToUser(receiverId, {
                type: 'typing_stop',
                userId,
              });
            }

          } catch (error: any) {
            log(`[WebSocket] Message parse error: ${error.message}`);
          }
        });

        ws.on('close', async () => {
          if (userId) {
            const userSockets = onlineUsers.get(userId);
            if (userSockets) {
              userSockets.delete(ws);
              if (userSockets.size === 0) {
                onlineUsers.delete(userId);
                
                // Update last seen timestamp when user goes offline
                await storage.updateUserLastSeen(userId);
                
                // Broadcast offline status
                broadcastToUser(userId, {
                  type: 'online_status',
                  userId,
                  online: false,
                });
              }
            }
            log(`[WebSocket] User ${userId} disconnected`);
          }
        });

        ws.on('error', (error) => {
          log(`[WebSocket] Socket error: ${error.message}`);
        });

      } catch (error: any) {
        log(`[WebSocket] Connection error: ${error.message}`);
        ws.close(1011, 'Internal server error');
      }
    });

    log('[WebSocket] WebSocket server initialized on /api/ws');

  } catch (error: any) {
    log(`Failed to start server: ${error.message}`, 'express');
    console.error('Full error:', error);
    process.exit(1);
  }
})();
