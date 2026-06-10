import type { ProviderId, Settings } from "@/lib/schema/settings";

export interface SettingsUpdate {
  /** Set a provider key to a string to store it, or null to remove it. */
  apiKeys?: Partial<Record<ProviderId, string | null>>;
}

/**
 * All reads/writes of YAML documents, groups, revisions, and settings go
 * through this interface. UI and API code must never touch fs or drizzle
 * directly. Methods are added milestone by milestone; M0 only needs settings.
 */
export interface Storage {
  getSettings(): Promise<Settings>;
  updateSettings(update: SettingsUpdate): Promise<Settings>;
}
