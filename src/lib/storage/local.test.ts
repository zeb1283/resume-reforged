import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseSourceMaterial } from "@/lib/schema/source";
import { LocalStorage } from "./local";
import { configPath, dbPath, sourcePath } from "./paths";
import { STARTER_SOURCE_YAML } from "./starter";

let dir: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-reforged-test-"));
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("LocalStorage.open", () => {
  it("bootstraps the data dir: config.json (0600), index.db, groups/", async () => {
    await LocalStorage.open(dir);

    const configStat = await fs.stat(configPath(dir));
    expect(configStat.mode & 0o777).toBe(0o600);
    await expect(fs.stat(dbPath(dir))).resolves.toBeDefined();
    const groupsStat = await fs.stat(path.join(dir, "groups"));
    expect(groupsStat.isDirectory()).toBe(true);
  });

  it("applies the initial migration", async () => {
    const storage = await LocalStorage.open(dir);
    const tables = storage.db.all<{ name: string }>(
      `select name from sqlite_master where type = 'table' order by name`,
    );
    const names = tables.map((t) => t.name);
    expect(names).toContain("groups");
    expect(names).toContain("applications");
    expect(names).toContain("revisions");
  });

  it("is idempotent across reopens", async () => {
    await LocalStorage.open(dir);
    const storage = await LocalStorage.open(dir);
    await expect(storage.getSettings()).resolves.toEqual({ apiKeys: {} });
  });
});

describe("settings round-trip", () => {
  it("saves and reads back an API key", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({ apiKeys: { anthropic: "sk-ant-test-123" } });

    const reread = await LocalStorage.open(dir);
    const settings = await reread.getSettings();
    expect(settings.apiKeys.anthropic).toBe("sk-ant-test-123");
  });

  it("removes a key when set to null", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({ apiKeys: { anthropic: "sk-ant-test-123" } });
    await storage.updateSettings({ apiKeys: { anthropic: null } });

    const settings = await storage.getSettings();
    expect(settings.apiKeys.anthropic).toBeUndefined();
  });

  it("keeps 0600 permissions after updates", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({ apiKeys: { anthropic: "sk-ant-test-123" } });

    const stat = await fs.stat(configPath(dir));
    expect(stat.mode & 0o777).toBe(0o600);
  });
});

const VALID_V1 = "basics:\n  name: Jane Doe\n";
const VALID_V2 = "basics:\n  name: Jane Doe\n  label: Platform Engineer\n";

// createdAt has millisecond precision; keep saves in distinct milliseconds so
// newest-first ordering is deterministic.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("saveSourceYaml + revisions", () => {
  it("writes source.yaml and records a revision row", async () => {
    const storage = await LocalStorage.open(dir);
    const result = await storage.saveSourceYaml(VALID_V1);

    expect(result.ok).toBe(true);
    await expect(fs.readFile(sourcePath(dir), "utf8")).resolves.toBe(VALID_V1);
    const list = await storage.listRevisions("source", "source");
    expect(list).toHaveLength(1);
    expect(list[0].message).toBeNull();
  });

  it("rejects YAML syntax errors without writing anything", async () => {
    const storage = await LocalStorage.open(dir);
    const result = await storage.saveSourceYaml("basics: {name: [");

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.length).toBeGreaterThan(0);
    await expect(fs.access(sourcePath(dir))).rejects.toThrow();
    await expect(storage.listRevisions("source", "source")).resolves.toEqual(
      [],
    );
  });

  it("rejects schema violations without writing anything", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.saveSourceYaml(VALID_V1);
    const result = await storage.saveSourceYaml(
      "basics:\n  name: Jane Doe\n  emial: typo@example.com\n",
    );

    expect(result.ok).toBe(false);
    // The previous good save is untouched.
    await expect(storage.getSourceYaml()).resolves.toBe(VALID_V1);
    await expect(storage.listRevisions("source", "source")).resolves.toHaveLength(1);
  });

  it("lists revisions newest first", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.saveSourceYaml(VALID_V1);
    await tick();
    await storage.saveSourceYaml(VALID_V2, "second");

    const list = await storage.listRevisions("source", "source");
    expect(list.map((revision) => revision.message)).toEqual(["second", null]);
  });

  it("getRevision returns the snapshot; unknown id returns null", async () => {
    const storage = await LocalStorage.open(dir);
    const saved = await storage.saveSourceYaml(VALID_V1);
    if (!saved.ok) throw new Error("save failed");

    const revision = await storage.getRevision(saved.revision.id);
    expect(revision?.yamlSnapshot).toBe(VALID_V1);
    await expect(storage.getRevision("nope")).resolves.toBeNull();
  });

  it("restore round-trips an old revision as a new revision", async () => {
    const storage = await LocalStorage.open(dir);
    const first = await storage.saveSourceYaml(VALID_V1);
    if (!first.ok) throw new Error("save failed");
    await tick();
    await storage.saveSourceYaml(VALID_V2);
    await tick();

    // Restore = save the old snapshot again with a message (as the action does).
    const snapshot = await storage.getRevision(first.revision.id);
    const restored = await storage.saveSourceYaml(
      snapshot!.yamlSnapshot,
      "Restored revision",
    );

    expect(restored.ok).toBe(true);
    await expect(storage.getSourceYaml()).resolves.toBe(VALID_V1);
    const list = await storage.listRevisions("source", "source");
    expect(list).toHaveLength(3);
    expect(list[0].message).toBe("Restored revision");
  });
});

const VALID_RESUME = "basics:\n  name: Jane Doe\n";
const VALID_RESUME_V2 =
  "meta:\n  role: Platform Engineer\nbasics:\n  name: Jane Doe\n";

describe("groups", () => {
  it("creates a group with a generated slug and its directory", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");

    expect(group.slug).toBe("platform-engineer");
    expect(group.name).toBe("Platform Engineer");
    const stat = await fs.stat(path.join(dir, "groups", "platform-engineer"));
    expect(stat.isDirectory()).toBe(true);
  });

  it("dedupes slugs across groups", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.createGroup("Platform Engineer");
    const second = await storage.createGroup("Platform engineer!");
    expect(second.slug).toBe("platform-engineer-2");
  });

  it("rejects names without letters or numbers", async () => {
    const storage = await LocalStorage.open(dir);
    await expect(storage.createGroup("  ???  ")).rejects.toThrow(
      /letters or numbers/,
    );
  });

  it("lists groups by name and looks up by slug", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.createGroup("Platform Engineer");
    await storage.createGroup("Backend Engineer");

    const list = await storage.listGroups();
    expect(list.map((g) => g.slug)).toEqual([
      "backend-engineer",
      "platform-engineer",
    ]);
    await expect(storage.getGroup("backend-engineer")).resolves.toMatchObject({
      name: "Backend Engineer",
    });
    await expect(storage.getGroup("nope")).resolves.toBeNull();
  });
});

describe("applications", () => {
  it("creates the documented dir layout: groups/<group>/<app>/job.md", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "# SRE at Acme\n\nDo reliability things.\n",
    });

    expect(app.slug).toBe("acme-corp-sre");
    expect(app.groupSlug).toBe("platform-engineer");
    expect(app.status).toBe("draft");

    // Exact tree: the group dir contains only the app dir (no base yet),
    // and the app dir contains only job.md (no base => no branched resume).
    const groupEntries = await fs.readdir(
      path.join(dir, "groups", "platform-engineer"),
    );
    expect(groupEntries.sort()).toEqual(["acme-corp-sre"]);
    const appEntries = await fs.readdir(
      path.join(dir, "groups", "platform-engineer", "acme-corp-sre"),
    );
    expect(appEntries.sort()).toEqual(["job.md"]);
    await expect(
      storage.getJobDescription(group.slug, app.slug),
    ).resolves.toBe("# SRE at Acme\n\nDo reliability things.\n");
  });

  it("dedupes application slugs within a group", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const input = {
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    };
    await storage.createApplication(input);
    const second = await storage.createApplication(input);
    expect(second.slug).toBe("acme-corp-sre-2");
  });

  it("throws on an unknown group", async () => {
    const storage = await LocalStorage.open(dir);
    await expect(
      storage.createApplication({
        groupSlug: "nope",
        company: "Acme",
        title: "SRE",
        jobDescription: "jd",
      }),
    ).rejects.toThrow(/Group not found/);
    await expect(storage.listApplications("nope")).rejects.toThrow(
      /Group not found/,
    );
  });

  it("lists a group's applications newest first and looks up by slug", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme",
      title: "SRE",
      jobDescription: "jd",
    });
    await tick();
    await storage.createApplication({
      groupSlug: group.slug,
      company: "Globex",
      title: "Platform Engineer",
      jobDescription: "jd",
    });

    const list = await storage.listApplications(group.slug);
    expect(list.map((a) => a.slug)).toEqual([
      "globex-platform-engineer",
      "acme-sre",
    ]);
    await expect(
      storage.getApplication(group.slug, "acme-sre"),
    ).resolves.toMatchObject({ company: "Acme" });
    await expect(
      storage.getApplication(group.slug, "nope"),
    ).resolves.toBeNull();
  });
});

describe("base resume + branching", () => {
  it("getBaseYaml is null until saved; save validates and records a revision", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(storage.getBaseYaml(group.slug)).resolves.toBeNull();

    const bad = await storage.saveBaseYaml(group.slug, "basics: {}\n");
    expect(bad.ok).toBe(false);
    await expect(storage.getBaseYaml(group.slug)).resolves.toBeNull();

    const good = await storage.saveBaseYaml(group.slug, VALID_RESUME, "base v1");
    expect(good.ok).toBe(true);
    await expect(storage.getBaseYaml(group.slug)).resolves.toBe(VALID_RESUME);
    const list = await storage.listRevisions("base", group.slug);
    expect(list).toHaveLength(1);
    expect(list[0].message).toBe("base v1");
  });

  it("branches the group base as the application's starting resume.yaml", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME);
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });

    await expect(storage.getResumeYaml(group.slug, app.slug)).resolves.toBe(
      VALID_RESUME,
    );
    const list = await storage.listRevisions(
      "resume",
      `${group.slug}/${app.slug}`,
    );
    expect(list).toHaveLength(1);
    expect(list[0].message).toBe("Branched from group base");
  });

  it("does not branch when the group has no base yet", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });

    await expect(
      storage.getResumeYaml(group.slug, app.slug),
    ).resolves.toBeNull();
    await expect(
      storage.listRevisions("resume", `${group.slug}/${app.slug}`),
    ).resolves.toEqual([]);
  });
});

describe("saveResumeYaml", () => {
  it("validates, writes, and records revisions per application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });

    const bad = await storage.saveResumeYaml(group.slug, app.slug, "nope: 1\n");
    expect(bad.ok).toBe(false);
    await expect(
      storage.getResumeYaml(group.slug, app.slug),
    ).resolves.toBeNull();

    const good = await storage.saveResumeYaml(
      group.slug,
      app.slug,
      VALID_RESUME_V2,
      "tailored",
    );
    expect(good.ok).toBe(true);
    await expect(storage.getResumeYaml(group.slug, app.slug)).resolves.toBe(
      VALID_RESUME_V2,
    );
    const list = await storage.listRevisions(
      "resume",
      `${group.slug}/${app.slug}`,
    );
    expect(list.map((r) => r.message)).toEqual(["tailored"]);
  });

  it("throws on an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.saveResumeYaml(group.slug, "nope", VALID_RESUME),
    ).rejects.toThrow(/Application not found/);
  });
});

describe("getSourceYaml", () => {
  it("returns the starter template when source.yaml doesn't exist", async () => {
    const storage = await LocalStorage.open(dir);
    await expect(storage.getSourceYaml()).resolves.toBe(STARTER_SOURCE_YAML);
    // The starter is a template, not a document — it must not be persisted.
    await expect(fs.access(sourcePath(dir))).rejects.toThrow();
  });

  it("returns file contents verbatim when source.yaml exists", async () => {
    const storage = await LocalStorage.open(dir);
    const text = "basics:\n  name: Jane Doe # hand-written\n";
    await fs.writeFile(sourcePath(dir), text);
    await expect(storage.getSourceYaml()).resolves.toBe(text);
  });

  it("ships a starter template that validates against the schema", () => {
    const result = parseSourceMaterial(STARTER_SOURCE_YAML);
    expect(result.ok).toBe(true);
  });
});
