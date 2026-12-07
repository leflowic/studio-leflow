// MixPrep Drizzle tables - owned by the MixPrep developer. Every table name starts with "mixprep_".
// Allowed imports: drizzle-orm, drizzle-zod, zod, files inside shared/mixprep. Users are referenced
// by plain integer user_id (no foreign key into the site's tables).
import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** When each user last opened the program and which version. Nothing about songs or recordings. */
export const mixprepUsage = pgTable("mixprep_usage", {
  userId: integer("user_id").primaryKey(),
  version: text("version").notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

/** The one computer a licence is used on. device_id is a hash made by the program. */
export const mixprepDevices = pgTable("mixprep_devices", {
  userId: integer("user_id").primaryKey(),
  deviceId: text("device_id").notNull(),
  movedAt: timestamp("moved_at", { withTimezone: true }),
});
