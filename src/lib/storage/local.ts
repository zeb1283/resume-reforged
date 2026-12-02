import crypto from "node:crypto";
import fs from "node:fs/promises";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { openDb, type Db } from "@/lib/db/client";
import { applications, groups, revisions } from "@/lib/db/schema";
import type { ApplicationStatus } from "@/lib/schema/application";
import { jobKeywordsSchema, type JobKeywords } from "@/lib/schema/keywords";
import { parseResume } from "@/lib/schema/resume";
import {
  DEFAULT_SETTINGS,
  settingsSchema,
  type Settings,
} from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import {
  applicationDir,
  baseYamlPath,
  configPath,
  dbPath,
  finalDir,
  finalPdfPath,
  groupDir,
  groupsDir,
  jobPath,
  keywordsPath,
  resumeYamlPath,
  sourcePath,
} from "./paths";
import { slugify, uniqueSlug } from "./slug";
import { STARTER_SOURCE_YAML } from "./starter";
import {
  baseDocumentRef,
  resumeDocumentRef,
  SOURCE_DOCUMENT_REF,
  type ApplicationDetailsUpdate,
  type ApplicationMeta,
  type CreateApplicationInput,
  type DocumentKind,
  type FinalPdfMeta,
  type GroupMeta,
  type RevisionMeta,
  type RevisionWithSnapshot,
  type SaveYamlResult,
  type SettingsUpdate,
  type Storage,
} from "./types";

const CONFIG_MODE = 0o600;

// Final PDF names are stored and served by name — keep them path-safe.
const FINAL_PDF_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/;

function assertFinalPdfName(fileName: string): void {
  if (!FINAL_PDF_NAME.test(fileName)) {
    throw new Error(`Invalid final PDF file name: ${fileName}`);
  }
}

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
    const raw = await this.readOptional(configPath(this.dir));
    if (raw === null) return DEFAULT_SETTINGS;
    // Anything but a missing file must fail loudly: falling back to defaults
    // here would let the next updateSettings() overwrite the stored API keys.
    let detail: string;
    try {
      const parsed = settingsSchema.safeParse(JSON.parse(raw));
      if (parsed.success) return parsed.data;
      detail = parsed.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ");
    } catch (error) {
      detail = error instanceof Error ? error.message : String(error);
    }
    throw new Error(
      `config.json is invalid (${detail}) — fix or delete it; your API keys are in that file.`,
    );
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
    const merged: Settings = { ...current, apiKeys };
    if (update.defaultModel === null) {
      delete merged.defaultModel;
    } else if (update.defaultModel !== undefined) {
      merged.defaultModel = update.defaultModel;
    }
    const next = settingsSchema.parse(merged);
    await this.writeConfig(next);
    return next;
  }

  async getSourceYaml(): Promise<string> {
    const text = await this.readOptional(sourcePath(this.dir));
    return text ?? STARTER_SOURCE_YAML;
  }

  async saveSourceYaml(
    text: string,
    message: string | null = null,
  ): Promise<SaveYamlResult> {
    const parsed = parseSourceMaterial(text);
    if (!parsed.ok) {
      return { ok: false, issues: parsed.issues };
    }
    await this.writeFileAtomic(sourcePath(this.dir), text);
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

  async createGroup(name: string): Promise<GroupMeta> {
    const trimmed = name.trim();
    const base = slugify(trimmed);
    if (base === "") {
      throw new Error("Group name must contain letters or numbers");
    }
    const taken = new Set(
      this.db
        .select({ slug: groups.slug })
        .from(groups)
        .all()
        .map((row) => row.slug),
    );
    const row = {
      id: crypto.randomUUID(),
      slug: uniqueSlug(base, taken),
      name: trimmed,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await fs.mkdir(groupDir(this.dir, row.slug), { recursive: true });
    this.db.insert(groups).values(row).run();
    return row;
  }

  async listGroups(): Promise<GroupMeta[]> {
    return this.db.select().from(groups).orderBy(asc(groups.name)).all();
  }

  async getGroup(slug: string): Promise<GroupMeta | null> {
    const row = this.db
      .select()
      .from(groups)
      .where(eq(groups.slug, slug))
      .get();
    return row ?? null;
  }

  async renameGroup(slug: string, name: string): Promise<GroupMeta> {
    const group = await this.requireGroup(slug);
    const trimmed = name.trim();
    if (trimmed === "") {
      throw new Error("Group name must not be empty");
    }
    const updatedAt = new Date();
    this.db
      .update(groups)
      .set({ name: trimmed, updatedAt })
      .where(eq(groups.id, group.id))
      .run();
    return { ...group, name: trimmed, updatedAt };
  }

  async deleteGroup(slug: string): Promise<void> {
    const group = await this.requireGroup(slug);
    const appSlugs = this.db
      .select({ slug: applications.slug })
      .from(applications)
      .where(eq(applications.groupId, group.id))
      .all()
      .map((row) => row.slug);
    const resumeRefs = appSlugs.map((appSlug) =>
      resumeDocumentRef(group.slug, appSlug),
    );

    // FK (foreign_keys = ON) forces applications to go before the group row.
    // Index deletions are one transaction; the dir removal follows.
    this.db.transaction((tx) => {
      if (resumeRefs.length > 0) {
        tx.delete(revisions)
          .where(
            and(
              eq(revisions.documentKind, "resume"),
              inArray(revisions.documentRef, resumeRefs),
            ),
          )
          .run();
      }
      tx.delete(revisions)
        .where(
          and(
            eq(revisions.documentKind, "base"),
            eq(revisions.documentRef, baseDocumentRef(group.slug)),
          ),
        )
        .run();
      tx.delete(applications).where(eq(applications.groupId, group.id)).run();
      tx.delete(groups).where(eq(groups.id, group.id)).run();
    });

    await fs.rm(groupDir(this.dir, group.slug), {
      recursive: true,
      force: true,
    });
  }

  async createApplication(
    input: CreateApplicationInput,
  ): Promise<ApplicationMeta> {
    const group = await this.requireGroup(input.groupSlug);
    const company = input.company.trim();
    const title = input.title.trim();
    const base = slugify(`${company} ${title}`);
    if (base === "") {
      throw new Error("Company and title must contain letters or numbers");
    }
    const taken = new Set(
      this.db
        .select({ slug: applications.slug })
        .from(applications)
        .where(eq(applications.groupId, group.id))
        .all()
        .map((row) => row.slug),
    );
    const row = {
      id: crypto.randomUUID(),
      groupId: group.id,
      slug: uniqueSlug(base, taken),
      company,
      title,
      status: "draft",
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    await fs.mkdir(applicationDir(this.dir, group.slug, row.slug), {
      recursive: true,
    });
    await this.writeFileAtomic(
      jobPath(this.dir, group.slug, row.slug),
      input.jobDescription,
    );
    this.db.insert(applications).values(row).run();

    // Branch: the group's base resume is the application's starting point —
    // unless AI creation mode (M25) asked to start empty.
    if (input.seedFromBase ?? true) {
      const baseYaml = await this.getBaseYaml(group.slug);
      if (baseYaml !== null) {
        await this.writeFileAtomic(
          resumeYamlPath(this.dir, group.slug, row.slug),
          baseYaml,
        );
        await this.recordRevision(
          "resume",
          resumeDocumentRef(group.slug, row.slug),
          baseYaml,
          "Branched from group base",
        );
      }
    }
    return { ...row, groupSlug: group.slug };
  }

  async listApplications(groupSlug: string): Promise<ApplicationMeta[]> {
    const group = await this.requireGroup(groupSlug);
    return this.db
      .select()
      .from(applications)
      .where(eq(applications.groupId, group.id))
      .orderBy(desc(applications.createdAt))
      .all()
      .map((row) => ({ ...row, groupSlug: group.slug }));
  }

  async getApplication(
    groupSlug: string,
    appSlug: string,
  ): Promise<ApplicationMeta | null> {
    const group = await this.getGroup(groupSlug);
    if (!group) return null;
    const row = this.db
      .select()
      .from(applications)
      .where(
        and(
          eq(applications.groupId, group.id),
          eq(applications.slug, appSlug),
        ),
      )
      .get();
    return row ? { ...row, groupSlug: group.slug } : null;
  }

  async deleteApplication(groupSlug: string, appSlug: string): Promise<void> {
    const application = await this.requireApplication(groupSlug, appSlug);
    this.db.transaction((tx) => {
      tx.delete(revisions)
        .where(
          and(
            eq(revisions.documentKind, "resume"),
            eq(
              revisions.documentRef,
              resumeDocumentRef(application.groupSlug, application.slug),
            ),
          ),
        )
        .run();
      tx.delete(applications).where(eq(applications.id, application.id)).run();
    });
    await fs.rm(applicationDir(this.dir, application.groupSlug, application.slug), {
      recursive: true,
      force: true,
    });
  }

  async getJobDescription(groupSlug: string, appSlug: string): Promise<string> {
    return (await this.readOptional(jobPath(this.dir, groupSlug, appSlug))) ?? "";
  }

  async saveJobDescription(
    groupSlug: string,
    appSlug: string,
    text: string,
  ): Promise<void> {
    const application = await this.requireApplication(groupSlug, appSlug);
    await this.writeFileAtomic(jobPath(this.dir, groupSlug, appSlug), text);
    this.db
      .update(applications)
      .set({ updatedAt: new Date() })
      .where(eq(applications.id, application.id))
      .run();
  }

  async getJobKeywords(
    groupSlug: string,
    appSlug: string,
  ): Promise<JobKeywords | null> {
    const raw = await this.readOptional(
      keywordsPath(this.dir, groupSlug, appSlug),
    );
    if (raw === null) return null;
    // A hand-mangled file must not break the page — treat it as "not extracted".
    const parsed = jobKeywordsSchema.safeParse(
      (() => {
        try {
          return JSON.parse(raw);
        } catch {
          return null;
        }
      })(),
    );
    return parsed.success ? parsed.data : null;
  }

  async saveJobKeywords(
    groupSlug: string,
    appSlug: string,
    keywords: JobKeywords,
  ): Promise<void> {
    const application = await this.requireApplication(groupSlug, appSlug);
    await this.writeFileAtomic(
      keywordsPath(this.dir, groupSlug, appSlug),
      JSON.stringify(keywords, null, 2) + "\n",
    );
    this.db
      .update(applications)
      .set({ updatedAt: new Date() })
      .where(eq(applications.id, application.id))
      .run();
  }

  async updateApplicationDetails(
    groupSlug: string,
    appSlug: string,
    details: ApplicationDetailsUpdate,
  ): Promise<ApplicationMeta> {
    const application = await this.requireApplication(groupSlug, appSlug);
    const company = details.company.trim();
    const title = details.title.trim();
    if (company === "" || title === "") {
      throw new Error("Company and title must not be empty");
    }
    const updatedAt = new Date();
    this.db
      .update(applications)
      .set({ company, title, updatedAt })
      .where(eq(applications.id, application.id))
      .run();
    return { ...application, company, title, updatedAt };
  }

  async getBaseYaml(groupSlug: string): Promise<string | null> {
    return this.readOptional(baseYamlPath(this.dir, groupSlug));
  }

  async saveBaseYaml(
    groupSlug: string,
    text: string,
    message: string | null = null,
  ): Promise<SaveYamlResult> {
    const group = await this.requireGroup(groupSlug);
    return this.saveResumeDocument(
      baseYamlPath(this.dir, group.slug),
      "base",
      baseDocumentRef(group.slug),
      text,
      message,
    );
  }

  async getResumeYaml(
    groupSlug: string,
    appSlug: string,
  ): Promise<string | null> {
    return this.readOptional(resumeYamlPath(this.dir, groupSlug, appSlug));
  }

  async saveResumeYaml(
    groupSlug: string,
    appSlug: string,
    text: string,
    message: string | null = null,
  ): Promise<SaveYamlResult> {
    await this.requireApplication(groupSlug, appSlug);
    return this.saveResumeDocument(
      resumeYamlPath(this.dir, groupSlug, appSlug),
      "resume",
      resumeDocumentRef(groupSlug, appSlug),
      text,
      message,
    );
  }

  async saveFinalPdf(
    groupSlug: string,
    appSlug: string,
    fileName: string,
    pdf: Uint8Array,
  ): Promise<FinalPdfMeta> {
    await this.requireApplication(groupSlug, appSlug);
    assertFinalPdfName(fileName);
    await fs.mkdir(finalDir(this.dir, groupSlug, appSlug), { recursive: true });
    const file = finalPdfPath(this.dir, groupSlug, appSlug, fileName);
    await this.writeFileAtomic(file, pdf);
    const stat = await fs.stat(file);
    return { fileName, createdAt: stat.mtime, size: stat.size };
  }

  async listFinalPdfs(
    groupSlug: string,
    appSlug: string,
  ): Promise<FinalPdfMeta[]> {
    await this.requireApplication(groupSlug, appSlug);
    let names: string[];
    try {
      names = await fs.readdir(finalDir(this.dir, groupSlug, appSlug));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return [];
    }
    const metas = await Promise.all(
      names
        .filter((name) => name.endsWith(".pdf"))
        .map(async (fileName) => {
          const stat = await fs.stat(
            finalPdfPath(this.dir, groupSlug, appSlug, fileName),
          );
          return { fileName, createdAt: stat.mtime, size: stat.size };
        }),
    );
    return metas.sort(
      (a, b) => b.createdAt.getTime() - a.createdAt.getTime(),
    );
  }

  async getFinalPdf(
    groupSlug: string,
    appSlug: string,
    fileName: string,
  ): Promise<Uint8Array | null> {
    assertFinalPdfName(fileName);
    try {
      return await fs.readFile(
        finalPdfPath(this.dir, groupSlug, appSlug, fileName),
      );
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return null;
    }
  }

  async setApplicationStatus(
    groupSlug: string,
    appSlug: string,
    status: ApplicationStatus,
  ): Promise<ApplicationMeta> {
    const application = await this.requireApplication(groupSlug, appSlug);
    const updatedAt = new Date();
    this.db
      .update(applications)
      .set({ status, updatedAt })
      .where(eq(applications.id, application.id))
      .run();
    return { ...application, status, updatedAt };
  }

  /** Shared save path for base.yaml and resume.yaml (both resume-schema docs). */
  private async saveResumeDocument(
    file: string,
    kind: DocumentKind,
    ref: string,
    text: string,
    message: string | null,
  ): Promise<SaveYamlResult> {
    const parsed = parseResume(text);
    if (!parsed.ok) {
      return { ok: false, issues: parsed.issues };
    }
    await this.writeFileAtomic(file, text);
    const revision = await this.recordRevision(kind, ref, text, message);
    return { ok: true, revision };
  }

  private async requireGroup(slug: string): Promise<GroupMeta> {
    const group = await this.getGroup(slug);
    if (!group) throw new Error(`Group not found: ${slug}`);
    return group;
  }

  private async requireApplication(
    groupSlug: string,
    appSlug: string,
  ): Promise<ApplicationMeta> {
    const application = await this.getApplication(groupSlug, appSlug);
    if (!application) {
      throw new Error(`Application not found: ${groupSlug}/${appSlug}`);
    }
    return application;
  }

  private async readOptional(file: string): Promise<string | null> {
    try {
      return await fs.readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      return null;
    }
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
    await this.writeFileAtomic(
      file,
      JSON.stringify(settings, null, 2) + "\n",
      CONFIG_MODE,
    );
  }

  // Write to a sibling temp file, then rename over the target: a crash leaves
  // either the old file or the new one, never a truncated one. Same dir ⇒ same
  // filesystem ⇒ rename is atomic. The temp name doesn't end in the target's
  // extension, so a leftover `x.pdf.<uuid>.tmp` never shows in listFinalPdfs.
  // Callers write the file before the revision row, so a crash between the two
  // loses at most one revision row, never file content.
  private async writeFileAtomic(
    file: string,
    data: string | Uint8Array,
    mode?: number,
  ): Promise<void> {
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;
    try {
      await fs.writeFile(tmp, data, mode === undefined ? undefined : { mode });
      // writeFile's mode is masked by umask; enforce it on the temp file so the
      // target is never briefly more readable than `mode`.
      if (mode !== undefined) await fs.chmod(tmp, mode);
      await fs.rename(tmp, file);
    } catch (error) {
      await fs.rm(tmp, { force: true }).catch(() => {});
      throw error;
    }
  }
}
