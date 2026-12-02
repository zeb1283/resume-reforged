import type { ApplicationStatus } from "@/lib/schema/application";
import type { JobKeywords } from "@/lib/schema/keywords";
import type {
  DefaultModel,
  ProviderId,
  Settings,
} from "@/lib/schema/settings";
import type { YamlIssue } from "@/lib/schema/yaml";

export interface SettingsUpdate {
  /** Set a provider key to a string to store it, or null to remove it. */
  apiKeys?: Partial<Record<ProviderId, string | null>>;
  /** Set the remembered default provider/model, or null to clear it. */
  defaultModel?: DefaultModel | null;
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

export interface FinalPdfMeta {
  /** Plain file name within the application's final/ dir, e.g. "ab12cd34-2026-06-11.pdf". */
  fileName: string;
  createdAt: Date;
  size: number;
}

export interface CreateApplicationInput {
  groupSlug: string;
  company: string;
  title: string;
  /**
   * The pasted job description, stored verbatim as job.md. May be empty —
   * added later on the application page (M18 manual path).
   */
  jobDescription: string;
  /**
   * Default true: when the group has a base.yaml, branch it as the starting
   * resume.yaml (initial revision). False (AI creation mode, M25) skips the copy
   * so the tailor panel offers "Generate resume"; the base still feeds /api/tailor.
   */
  seedFromBase?: boolean;
}

export interface ApplicationDetailsUpdate {
  company: string;
  title: string;
}

/**
 * All reads/writes of YAML documents, groups, revisions, and settings go
 * through this interface. UI and API code must never touch fs or drizzle
 * directly. Methods are added milestone by milestone; M0 only needs settings.
 */
export interface Storage {
  /**
   * config.json, or the defaults when it doesn't exist. Throws when the file
   * exists but is unreadable JSON or fails the schema — never falls back to
   * defaults, so updateSettings() can't overwrite stored API keys.
   */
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
   * Rename a group's display name. Slugs are immutable — they are directory
   * names and revision documentRefs — so only the name changes. Throws if the
   * group doesn't exist or the name is empty.
   */
  renameGroup(slug: string, name: string): Promise<GroupMeta>;
  /**
   * Delete a group and everything under it: all its applications, the base
   * resume, every base/resume revision, and the on-disk group directory.
   * Throws if the group doesn't exist.
   */
  deleteGroup(slug: string): Promise<void>;

  /**
   * Create an application under a group: writes job.md, and — when the group
   * already has a base.yaml and `seedFromBase` isn't false — branches it as the
   * application's starting resume.yaml (recording an initial resume revision).
   * Throws if the group doesn't exist.
   */
  createApplication(input: CreateApplicationInput): Promise<ApplicationMeta>;
  /** A group's applications, newest first. Throws if the group doesn't exist. */
  listApplications(groupSlug: string): Promise<ApplicationMeta[]>;
  getApplication(
    groupSlug: string,
    appSlug: string,
  ): Promise<ApplicationMeta | null>;
  /**
   * Delete a single application: its resume revisions and the on-disk
   * application directory (resume.yaml, job.md, finalized PDFs). The group and
   * its base resume are untouched. Throws if the application doesn't exist.
   */
  deleteApplication(groupSlug: string, appSlug: string): Promise<void>;
  /**
   * The job description pasted at application creation (job.md), or `""`
   * when job.md is missing.
   */
  getJobDescription(groupSlug: string, appSlug: string): Promise<string>;
  /**
   * Rewrite job.md with an updated job description (stored verbatim). No
   * revision snapshot — job.md is not a YAML document. Throws if the
   * application doesn't exist.
   */
  saveJobDescription(
    groupSlug: string,
    appSlug: string,
    text: string,
  ): Promise<void>;
  /**
   * The extracted JD keywords for an application (keywords.json), or null when
   * none have been extracted yet **and** when the file is present but
   * unparseable (a hand-mangled file must not break the page — "extract again").
   */
  getJobKeywords(
    groupSlug: string,
    appSlug: string,
  ): Promise<JobKeywords | null>;
  /**
   * Write keywords.json (pretty JSON) and bump the application's updatedAt.
   * Derived data, not a YAML document — no revision snapshot. Throws if the
   * application doesn't exist.
   */
  saveJobKeywords(
    groupSlug: string,
    appSlug: string,
    keywords: JobKeywords,
  ): Promise<void>;
  /**
   * Update an application's display company/title. The slug is immutable —
   * it's a directory name and part of revision documentRefs. Throws if the
   * application doesn't exist or either field is empty.
   */
  updateApplicationDetails(
    groupSlug: string,
    appSlug: string,
    details: ApplicationDetailsUpdate,
  ): Promise<ApplicationMeta>;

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

  /**
   * Write a finalized PDF into the application's final/ dir. fileName must be
   * a plain "*.pdf" name (no path separators). Throws on unknown application.
   */
  saveFinalPdf(
    groupSlug: string,
    appSlug: string,
    fileName: string,
    pdf: Uint8Array,
  ): Promise<FinalPdfMeta>;
  /** Finalized PDFs for an application, newest first. */
  listFinalPdfs(groupSlug: string, appSlug: string): Promise<FinalPdfMeta[]>;
  /** Bytes of one finalized PDF, or null if it doesn't exist. */
  getFinalPdf(
    groupSlug: string,
    appSlug: string,
    fileName: string,
  ): Promise<Uint8Array | null>;
  /** Update an application's status (e.g. "finalized"). Throws if not found. */
  setApplicationStatus(
    groupSlug: string,
    appSlug: string,
    status: ApplicationStatus,
  ): Promise<ApplicationMeta>;
}
