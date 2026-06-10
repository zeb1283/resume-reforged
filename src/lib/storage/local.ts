import fs from "node:fs/promises";
import { openDb, type Db } from "@/lib/db/client";
import {
  DEFAULT_SETTINGS,
  settingsSchema,
  type Settings,
} from "@/lib/schema/settings";
import { configPath, dbPath, groupsDir } from "./paths";
import type { Storage, SettingsUpdate } from "./types";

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

  private async writeConfig(settings: Settings): Promise<void> {
    const file = configPath(this.dir);
    await fs.writeFile(file, JSON.stringify(settings, null, 2) + "\n", {
      mode: CONFIG_MODE,
    });
    // mode in writeFile only applies on creation; enforce on every write.
    await fs.chmod(file, CONFIG_MODE);
  }
}
