import crypto from "node:crypto";
import fs from "node:fs/promises";
import { and, desc, eq } from "drizzle-orm";
import { openDb, type Db } from "@/lib/db/client";
import { revisions } from "@/lib/db/schema";
import {
  DEFAULT_SETTINGS,
  settingsSchema,
  type Settings,
} from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { configPath, dbPath, groupsDir, sourcePath } from "./paths";
import { STARTER_SOURCE_YAML } from "./starter";
import {
  SOURCE_DOCUMENT_REF,
  type DocumentKind,
  type RevisionMeta,
  type RevisionWithSnapshot,
  type SaveSourceResult,
  type SettingsUpdate,
  type Storage,
} from "./types";

const CONFIG_MODE = 0o600;

/**
 * v1 implementation: YAML files + SQLite index in a local data dir.
 * Construct via LocalStorage.open(), which bootstraps the dir on first run.
 */
export class LocalStorage implements Storage {
  private constructor(
    private readonly dir: string,
    readonly db: Db,
  ) {}

  static async open(dir: string): Promise<LocalStorage> {
    await fs.mkdir(groupsDir(dir), { recursive: true });
    const db = openDb(dbPath(dir));
    const storage = new LocalStorage(dir, db);
    try {
      await fs.access(configPath(dir));
    } catch {
      await storage.writeConfig(DEFAULT_SETTINGS);
    }
    return storage;
  }

  async getSettings(): Promise<Settings> {
    try {
      const raw = await fs.readFile(configPath(this.dir), "utf8");
      return settingsSchema.parse(JSON.parse(raw));
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  async updateSettings(update: SettingsUpdate): Promise<Settings> {
    const current = await this.getSettings();
    const apiKeys = { ...current.apiKeys };
    for (const [provider, value] of Object.entries(update.apiKeys ?? {})) {
      if (value === null || value === "") {
        delete apiKeys[provider as keyof typeof apiKeys];
      } else if (value !== undefined) {
        apiKeys[provider as keyof typeof apiKeys] = value;
      }
    }
    const next = settingsSchema.parse({ ...current, apiKeys });
    await this.writeConfig(next);
    return next;
  }

  async getSourceYaml(): Promise<string> {
    try {
      return await fs.readFile(sourcePath(this.dir), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return STARTER_SOURCE_YAML;
    }
  }

  async saveSourceYaml(
    text: string,
    message: string | null = null,
  ): Promise<SaveSourceResult> {
    const parsed = parseSourceMaterial(text);
    if (!parsed.ok) {
      return { ok: false, issues: parsed.issues };
    }
    await fs.writeFile(sourcePath(this.dir), text);
    const revision = await this.recordRevision(
      "source",
      SOURCE_DOCUMENT_REF,
      text,
      message,
    );
    return { ok: true, revision };
  }

  async listRevisions(
    kind: DocumentKind,
    ref: string,
  ): Promise<RevisionMeta[]> {
    return this.db
      .select({
        id: revisions.id,
        documentKind: revisions.documentKind,
        documentRef: revisions.documentRef,
        message: revisions.message,
        createdAt: revisions.createdAt,
      })
      .from(revisions)
      .where(
        and(eq(revisions.documentKind, kind), eq(revisions.documentRef, ref)),
      )
      .orderBy(desc(revisions.createdAt))
      .all();
  }

  async getRevision(id: string): Promise<RevisionWithSnapshot | null> {
    const row = this.db
      .select()
      .from(revisions)
      .where(eq(revisions.id, id))
      .get();
    return row ?? null;
  }

  /** Insert a full-snapshot revision row; called on every successful save. */
  private async recordRevision(
    kind: DocumentKind,
    ref: string,
    yamlSnapshot: string,
    message: string | null,
  ): Promise<RevisionMeta> {
    const row = {
      id: crypto.randomUUID(),
      documentKind: kind,
      documentRef: ref,
      yamlSnapshot,
      message,
      createdAt: new Date(),
    };
    this.db.insert(revisions).values(row).run();
    return {
      id: row.id,
      documentKind: row.documentKind,
      documentRef: row.documentRef,
      message: row.message,
      createdAt: row.createdAt,
    };
  }

  private async writeConfig(settings: Settings): Promise<void> {
    const file = configPath(this.dir);
    await fs.writeFile(file, JSON.stringify(settings, null, 2) + "\n", {
      mode: CONFIG_MODE,
    });
    // mode in writeFile only applies on creation; enforce on every write.
    await fs.chmod(file, CONFIG_MODE);
  }
}
