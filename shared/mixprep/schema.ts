// MixPrep Drizzle tables - owned by the MixPrep developer. Every table name starts with "mixprep_".
// Allowed imports: drizzle-orm, drizzle-zod, zod, files inside shared/mixprep. Users are referenced
// by plain integer user_id (no foreign key into the site's tables).
//
// Example:
// import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";
// export const mixprepSessions = pgTable("mixprep_sessions", {
//   id: serial("id").primaryKey(),
//   userId: integer("user_id").notNull(),
//   title: text("title").notNull(),
//   createdAt: timestamp("created_at").notNull().defaultNow(),
// });
export {};
