import type { ProviderId, Settings } from "@/lib/schema/settings";
import type { YamlIssue } from "@/lib/schema/yaml";

export interface SettingsUpdate {
  /** Set a provider key to a string to store it, or null to remove it. */
  apiKeys?: Partial<Record<ProviderId, string | null>>;
}

export type DocumentKind = "source" | "base" | "resume";

/** documentRef for the single source-material document. */
export const SOURCE_DOCUMENT_REF = "source";

export interface RevisionMeta {
  id: string;
  documentKind: DocumentKind;
  documentRef: string;
  message: string | null;
  createdAt: Date;
}

export interface RevisionWithSnapshot extends RevisionMeta {
  yamlSnapshot: string;
}

export type SaveSourceResult =
  | { ok: true; revision: RevisionMeta }
  | { ok: false; issues: YamlIssue[] };

/**
 * All reads/writes of YAML documents, groups, revisions, and settings go
 * through this interface. UI and API code must never touch fs or drizzle
 * directly. Methods are added milestone by milestone; M0 only needs settings.
 */
export interface Storage {
  getSettings(): Promise<Settings>;
  updateSettings(update: SettingsUpdate): Promise<Settings>;
  /**
   * Raw text of source.yaml. Returns a commented starter template when the
   * file doesn't exist yet (first run); the first save creates the file.
   */
  getSourceYaml(): Promise<string>;
  /**
   * Validate, write source.yaml, and record a revision snapshot. Invalid
   * documents are rejected with issues — nothing is written.
   */
  saveSourceYaml(
    text: string,
    message?: string | null,
  ): Promise<SaveSourceResult>;
  /** Revision metadata (no snapshots), newest first. */
  listRevisions(kind: DocumentKind, ref: string): Promise<RevisionMeta[]>;
  getRevision(id: string): Promise<RevisionWithSnapshot | null>;
}
