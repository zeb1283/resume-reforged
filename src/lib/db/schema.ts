import {
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

// Schema discipline: keep every column type portable to Postgres
// (text / integer / epoch-ms timestamps only — no SQLite-specific types).

const timestamps = {
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
};

export const groups = sqliteTable("groups", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  ...timestamps,
});

export const applications = sqliteTable(
  "applications",
  {
    id: text("id").primaryKey(),
    groupId: text("group_id")
      .notNull()
      .references(() => groups.id),
    slug: text("slug").notNull(),
    company: text("company").notNull(),
    title: text("title").notNull(),
    status: text("status").notNull().default("draft"),
    ...timestamps,
  },
  (table) => [uniqueIndex("applications_group_slug_idx").on(table.groupId, table.slug)],
);

export const revisions = sqliteTable("revisions", {
  id: text("id").primaryKey(),
  documentKind: text("document_kind", {
    enum: ["source", "base", "resume"],
  }).notNull(),
  documentRef: text("document_ref").notNull(),
  yamlSnapshot: text("yaml_snapshot").notNull(),
  message: text("message"),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
});

export type Group = typeof groups.$inferSelect;
export type Application = typeof applications.$inferSelect;
export type Revision = typeof revisions.$inferSelect;
