import type { ProviderId, Settings } from "@/lib/schema/settings";
import type { YamlIssue } from "@/lib/schema/yaml";

export interface SettingsUpdate {
  /** Set a provider key to a string to store it, or null to remove it. */
  apiKeys?: Partial<Record<ProviderId, string | null>>;
}

export type DocumentKind = "source" | "base" | "resume";

/** documentRef for the single source-material document. */
export const SOURCE_DOCUMENT_REF = "source";

/** documentRef for a group's base resume. */
export function baseDocumentRef(groupSlug: string): string {
  return groupSlug;
}

/** documentRef for an application's tailored resume. */
export function resumeDocumentRef(groupSlug: string, appSlug: string): string {
  return `${groupSlug}/${appSlug}`;
}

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

export type SaveYamlResult =
  | { ok: true; revision: RevisionMeta }
  | { ok: false; issues: YamlIssue[] };

export interface GroupMeta {
  id: string;
  slug: string;
  name: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface ApplicationMeta {
  id: string;
  groupId: string;
  groupSlug: string;
  slug: string;
  company: string;
  title: string;
  status: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CreateApplicationInput {
  groupSlug: string;
  company: string;
  title: string;
  /** The pasted job description, stored verbatim as job.md. */
  jobDescription: string;
}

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
  saveSourceYaml(text: string, message?: string | null): Promise<SaveYamlResult>;
  /** Revision metadata (no snapshots), newest first. */
  listRevisions(kind: DocumentKind, ref: string): Promise<RevisionMeta[]>;
  getRevision(id: string): Promise<RevisionWithSnapshot | null>;

  /** Create a group (slug generated from the name, deduped) and its data dir. */
  createGroup(name: string): Promise<GroupMeta>;
  /** All groups, sorted by name. */
  listGroups(): Promise<GroupMeta[]>;
  getGroup(slug: string): Promise<GroupMeta | null>;

  /**
   * Create an application under a group: writes job.md, and — when the group
   * already has a base.yaml — branches it as the application's starting
   * resume.yaml (recording an initial resume revision). Throws if the group
   * doesn't exist.
   */
  createApplication(input: CreateApplicationInput): Promise<ApplicationMeta>;
  /** A group's applications, newest first. Throws if the group doesn't exist. */
  listApplications(groupSlug: string): Promise<ApplicationMeta[]>;
  getApplication(
    groupSlug: string,
    appSlug: string,
  ): Promise<ApplicationMeta | null>;
  /** The job description pasted at application creation (job.md). */
  getJobDescription(groupSlug: string, appSlug: string): Promise<string>;

  /** Raw text of a group's base.yaml, or null while the group has no base yet. */
  getBaseYaml(groupSlug: string): Promise<string | null>;
  /** Validate against the resume schema, write base.yaml, record a revision. */
  saveBaseYaml(
    groupSlug: string,
    text: string,
    message?: string | null,
  ): Promise<SaveYamlResult>;
  /** Raw text of an application's resume.yaml, or null if not yet generated. */
  getResumeYaml(groupSlug: string, appSlug: string): Promise<string | null>;
  /** Validate against the resume schema, write resume.yaml, record a revision. */
  saveResumeYaml(
    groupSlug: string,
    appSlug: string,
    text: string,
    message?: string | null,
  ): Promise<SaveYamlResult>;
}
