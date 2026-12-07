// MixPrep tables, created on every server start (idempotent). Owned by the MixPrep developer.
// Only CREATE TABLE IF NOT EXISTS / ALTER TABLE ... ADD COLUMN IF NOT EXISTS / CREATE INDEX IF NOT EXISTS
// on tables whose name starts with mixprep_. Keep it in sync with shared/mixprep/schema.ts.
export const MIXPREP_SQL: string[] = [];
