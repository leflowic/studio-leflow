// MixPrep tables, created on every server start (idempotent). Owned by the MixPrep developer.
// Only CREATE TABLE IF NOT EXISTS / ALTER TABLE ... ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS
// on tables whose name starts with mixprep_. Keep it in sync with shared/mixprep/schema.ts.
export const MIXPREP_SQL: string[] = [
  `CREATE TABLE IF NOT EXISTS mixprep_usage (
    user_id integer PRIMARY KEY,
    version text NOT NULL,
    last_seen_at timestamptz NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS mixprep_devices (
    user_id integer PRIMARY KEY,
    device_id text NOT NULL,
    moved_at timestamptz
  )`,
];
