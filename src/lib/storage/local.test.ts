import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseSourceMaterial } from "@/lib/schema/source";
import { LocalStorage } from "./local";
import {
  configPath,
  dbPath,
  finalDir,
  jobPath,
  keywordsPath,
  sourcePath,
} from "./paths";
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

  it("stores keys for all three providers independently", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({ apiKeys: { anthropic: "sk-ant-1" } });
    await storage.updateSettings({ apiKeys: { openai: "sk-oai-2" } });
    await storage.updateSettings({ apiKeys: { google: "AIza-3" } });
    await storage.updateSettings({ apiKeys: { openai: null } });

    const settings = await storage.getSettings();
    expect(settings.apiKeys).toEqual({
      anthropic: "sk-ant-1",
      google: "AIza-3",
    });
  });

  it("remembers and clears the default model", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({
      defaultModel: { provider: "anthropic", model: "claude-opus-4-8" },
    });

    const reread = await LocalStorage.open(dir);
    expect((await reread.getSettings()).defaultModel).toEqual({
      provider: "anthropic",
      model: "claude-opus-4-8",
    });

    await reread.updateSettings({ defaultModel: null });
    expect((await reread.getSettings()).defaultModel).toBeUndefined();
  });

  it("updating keys leaves the default model untouched", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({
      defaultModel: { provider: "google", model: "gemini-3.5-flash" },
    });
    await storage.updateSettings({ apiKeys: { anthropic: "sk-ant-1" } });

    const settings = await storage.getSettings();
    expect(settings.defaultModel).toEqual({
      provider: "google",
      model: "gemini-3.5-flash",
    });
  });
});

describe("corrupt config.json (M30 B2)", () => {
  it("returns defaults when config.json is missing", async () => {
    const storage = await LocalStorage.open(dir);
    await fs.rm(configPath(dir));
    await expect(storage.getSettings()).resolves.toEqual({ apiKeys: {} });
  });

  it.each([
    ["invalid JSON", "{ not json"],
    ["a schema violation", JSON.stringify({ apiKeys: "nope" })],
  ])("rejects %s and never overwrites the file", async (_label, garbage) => {
    const storage = await LocalStorage.open(dir);
    await fs.writeFile(configPath(dir), garbage);

    await expect(storage.getSettings()).rejects.toThrow(
      /config\.json is invalid .*your API keys are in that file/,
    );
    await expect(
      storage.updateSettings({ apiKeys: { anthropic: "sk-ant-new" } }),
    ).rejects.toThrow(/config\.json is invalid/);
    await expect(fs.readFile(configPath(dir), "utf8")).resolves.toBe(garbage);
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

describe("renameGroup", () => {
  it("updates the display name and updatedAt; the slug and dir are immutable", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await tick();

    const renamed = await storage.renameGroup(group.slug, "  Infra Engineer  ");

    expect(renamed.name).toBe("Infra Engineer");
    expect(renamed.slug).toBe("platform-engineer");
    expect(renamed.updatedAt.getTime()).toBeGreaterThan(
      group.updatedAt.getTime(),
    );
    await expect(storage.getGroup("platform-engineer")).resolves.toMatchObject({
      name: "Infra Engineer",
    });
    const stat = await fs.stat(path.join(dir, "groups", "platform-engineer"));
    expect(stat.isDirectory()).toBe(true);
  });

  it("rejects an empty name without changing anything", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");

    await expect(storage.renameGroup(group.slug, "   ")).rejects.toThrow(
      /must not be empty/,
    );
    await expect(storage.getGroup(group.slug)).resolves.toMatchObject({
      name: "Platform Engineer",
    });
  });

  it("throws on an unknown group", async () => {
    const storage = await LocalStorage.open(dir);
    await expect(storage.renameGroup("nope", "New Name")).rejects.toThrow(
      /Group not found/,
    );
  });
});

describe("updateApplicationDetails", () => {
  it("updates company/title and updatedAt; the slug is immutable", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await tick();

    const updated = await storage.updateApplicationDetails(
      group.slug,
      app.slug,
      { company: "  Acme Inc  ", title: "  Senior SRE  " },
    );

    expect(updated.company).toBe("Acme Inc");
    expect(updated.title).toBe("Senior SRE");
    expect(updated.slug).toBe(app.slug);
    expect(updated.updatedAt.getTime()).toBeGreaterThan(
      app.updatedAt.getTime(),
    );
    await expect(
      storage.getApplication(group.slug, app.slug),
    ).resolves.toMatchObject({ company: "Acme Inc", title: "Senior SRE" });
  });

  it("rejects an empty company or title without changing anything", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });

    await expect(
      storage.updateApplicationDetails(group.slug, app.slug, {
        company: "  ",
        title: "Senior SRE",
      }),
    ).rejects.toThrow(/must not be empty/);
    await expect(
      storage.updateApplicationDetails(group.slug, app.slug, {
        company: "Acme Inc",
        title: "",
      }),
    ).rejects.toThrow(/must not be empty/);
    await expect(
      storage.getApplication(group.slug, app.slug),
    ).resolves.toMatchObject({ company: "Acme Corp", title: "SRE" });
  });

  it("throws on an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.updateApplicationDetails(group.slug, "nope", {
        company: "Acme",
        title: "SRE",
      }),
    ).rejects.toThrow(/Application not found/);
  });
});

describe("saveJobDescription", () => {
  it("rewrites job.md verbatim without recording a revision", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME);
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "original jd",
    });
    const revisionsBefore = await storage.listRevisions(
      "resume",
      `${group.slug}/${app.slug}`,
    );

    await storage.saveJobDescription(group.slug, app.slug, "updated jd\n");

    await expect(
      storage.getJobDescription(group.slug, app.slug),
    ).resolves.toBe("updated jd\n");
    await expect(
      storage.listRevisions("resume", `${group.slug}/${app.slug}`),
    ).resolves.toHaveLength(revisionsBefore.length);
  });

  it("throws on an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.saveJobDescription(group.slug, "nope", "jd"),
    ).rejects.toThrow(/Application not found/);
  });

  it("rejects a path-traversal slug before touching the filesystem", async () => {
    const storage = await LocalStorage.open(dir);
    await expect(storage.getJobDescription("..", "x")).rejects.toThrow(
      /Invalid slug/,
    );
  });
});

describe("deleteGroup", () => {
  it("removes the group, its applications, base+resume revisions, and the dir", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME, "base v1");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await storage.saveResumeYaml(group.slug, app.slug, VALID_RESUME_V2, "tweak");

    await storage.deleteGroup(group.slug);

    await expect(storage.getGroup(group.slug)).resolves.toBeNull();
    await expect(storage.getApplication(group.slug, app.slug)).resolves.toBeNull();
    await expect(
      storage.listRevisions("base", group.slug),
    ).resolves.toEqual([]);
    await expect(
      storage.listRevisions("resume", `${group.slug}/${app.slug}`),
    ).resolves.toEqual([]);
    await expect(
      fs.access(path.join(dir, "groups", group.slug)),
    ).rejects.toThrow();
  });

  it("leaves other groups and their revisions untouched", async () => {
    const storage = await LocalStorage.open(dir);
    const keep = await storage.createGroup("Backend Engineer");
    await storage.saveBaseYaml(keep.slug, VALID_RESUME, "keep base");
    const drop = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(drop.slug, VALID_RESUME);
    await storage.saveSourceYaml(VALID_V1);

    await storage.deleteGroup(drop.slug);

    await expect(storage.getGroup(keep.slug)).resolves.toMatchObject({
      name: "Backend Engineer",
    });
    await expect(storage.getBaseYaml(keep.slug)).resolves.toBe(VALID_RESUME);
    await expect(
      storage.listRevisions("base", keep.slug),
    ).resolves.toHaveLength(1);
    await expect(
      storage.listRevisions("source", "source"),
    ).resolves.toHaveLength(1);
  });

  it("throws on an unknown group", async () => {
    const storage = await LocalStorage.open(dir);
    await expect(storage.deleteGroup("nope")).rejects.toThrow(/Group not found/);
  });
});

describe("deleteApplication", () => {
  it("removes the app row, its resume revisions, and the app dir", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await storage.saveResumeYaml(group.slug, app.slug, VALID_RESUME_V2, "tweak");

    await storage.deleteApplication(group.slug, app.slug);

    await expect(
      storage.getApplication(group.slug, app.slug),
    ).resolves.toBeNull();
    await expect(
      storage.listRevisions("resume", `${group.slug}/${app.slug}`),
    ).resolves.toEqual([]);
    await expect(
      fs.access(path.join(dir, "groups", group.slug, app.slug)),
    ).rejects.toThrow();
    // The group itself survives.
    await expect(storage.getGroup(group.slug)).resolves.not.toBeNull();
  });

  it("leaves the group base and sibling applications untouched", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME, "base v1");
    const keep = await storage.createApplication({
      groupSlug: group.slug,
      company: "Globex",
      title: "Platform Engineer",
      jobDescription: "jd",
    });
    const drop = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });

    await storage.deleteApplication(group.slug, drop.slug);

    await expect(storage.getApplication(group.slug, keep.slug)).resolves.toMatchObject(
      { company: "Globex" },
    );
    await expect(storage.getBaseYaml(group.slug)).resolves.toBe(VALID_RESUME);
    await expect(
      storage.listRevisions("base", group.slug),
    ).resolves.toHaveLength(1);
    // The kept app keeps its branched-from-base revision.
    await expect(
      storage.listRevisions("resume", `${group.slug}/${keep.slug}`),
    ).resolves.toHaveLength(1);
  });

  it("throws on an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.deleteApplication(group.slug, "nope"),
    ).rejects.toThrow(/Application not found/);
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

  it("accepts an empty job description and still branches the base (M18)", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME);
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "",
    });

    await expect(
      storage.getJobDescription(group.slug, app.slug),
    ).resolves.toBe("");
    await expect(storage.getResumeYaml(group.slug, app.slug)).resolves.toBe(
      VALID_RESUME,
    );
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

  it("seedFromBase: false skips the base copy but still writes job.md (M25)", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME);
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
      seedFromBase: false,
    });

    await expect(
      storage.getResumeYaml(group.slug, app.slug),
    ).resolves.toBeNull();
    await expect(
      storage.listRevisions("resume", `${group.slug}/${app.slug}`),
    ).resolves.toEqual([]);
    await expect(
      storage.getJobDescription(group.slug, app.slug),
    ).resolves.toBe("jd");
    // The base itself is untouched — it still feeds /api/tailor.
    await expect(storage.getBaseYaml(group.slug)).resolves.toBe(VALID_RESUME);
  });

  it("seedFromBase: true branches the base like the default (M25)", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME);
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
      seedFromBase: true,
    });

    await expect(storage.getResumeYaml(group.slug, app.slug)).resolves.toBe(
      VALID_RESUME,
    );
  });

  it("seedFromBase: false with no base matches the no-base case (M25)", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
      seedFromBase: false,
    });

    await expect(
      storage.getResumeYaml(group.slug, app.slug),
    ).resolves.toBeNull();
    await expect(
      storage.listRevisions("resume", `${group.slug}/${app.slug}`),
    ).resolves.toEqual([]);
    await expect(
      storage.getJobDescription(group.slug, app.slug),
    ).resolves.toBe("jd");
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

describe("final PDFs", () => {
  const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]); // "%PDF"

  async function makeApp(storage: LocalStorage) {
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    return { group, app };
  }

  it("writes, lists (newest first), and reads back final PDFs", async () => {
    const storage = await LocalStorage.open(dir);
    const { group, app } = await makeApp(storage);

    await storage.saveFinalPdf(group.slug, app.slug, "aaa-2026-06-11.pdf", PDF);
    await tick();
    await storage.saveFinalPdf(group.slug, app.slug, "bbb-2026-06-11.pdf", PDF);

    const file = path.join(
      dir,
      "groups",
      group.slug,
      app.slug,
      "final",
      "aaa-2026-06-11.pdf",
    );
    await expect(fs.access(file)).resolves.toBeUndefined();

    const list = await storage.listFinalPdfs(group.slug, app.slug);
    expect(list.map((f) => f.fileName)).toEqual([
      "bbb-2026-06-11.pdf",
      "aaa-2026-06-11.pdf",
    ]);

    const bytes = await storage.getFinalPdf(
      group.slug,
      app.slug,
      "aaa-2026-06-11.pdf",
    );
    expect(Buffer.from(bytes!)).toEqual(Buffer.from(PDF));
  });

  it("returns an empty list / null before anything is finalized", async () => {
    const storage = await LocalStorage.open(dir);
    const { group, app } = await makeApp(storage);
    await expect(storage.listFinalPdfs(group.slug, app.slug)).resolves.toEqual(
      [],
    );
    await expect(
      storage.getFinalPdf(group.slug, app.slug, "nope.pdf"),
    ).resolves.toBeNull();
  });

  it("rejects path-unsafe file names", async () => {
    const storage = await LocalStorage.open(dir);
    const { group, app } = await makeApp(storage);
    for (const name of ["../escape.pdf", "a/b.pdf", "no-extension", ".pdf"]) {
      await expect(
        storage.saveFinalPdf(group.slug, app.slug, name, PDF),
      ).rejects.toThrow(/Invalid final PDF file name/);
      await expect(
        storage.getFinalPdf(group.slug, app.slug, name),
      ).rejects.toThrow(/Invalid final PDF file name/);
    }
  });

  it("throws on an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.saveFinalPdf(group.slug, "nope", "a.pdf", PDF),
    ).rejects.toThrow(/Application not found/);
    await expect(storage.listFinalPdfs(group.slug, "nope")).rejects.toThrow(
      /Application not found/,
    );
  });
});

describe("setApplicationStatus", () => {
  it("updates status and bumps updatedAt", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await tick();

    const updated = await storage.setApplicationStatus(
      group.slug,
      app.slug,
      "finalized",
    );
    expect(updated.status).toBe("finalized");
    expect(updated.updatedAt.getTime()).toBeGreaterThan(
      app.updatedAt.getTime(),
    );

    const reread = await storage.getApplication(group.slug, app.slug);
    expect(reread?.status).toBe("finalized");
  });

  it("throws on an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.setApplicationStatus(group.slug, "nope", "finalized"),
    ).rejects.toThrow(/Application not found/);
  });
});

describe("job keywords", () => {
  const sampleKeywords = {
    jobHash: "abcd1234",
    extractedAt: "2026-07-06T00:00:00.000Z",
    provider: "anthropic",
    model: "claude-opus-4-8",
    hard: [
      { keyword: "Kubernetes", variants: ["k8s"] },
      { keyword: "Terraform", variants: [] },
    ],
    soft: [{ keyword: "Collaboration", variants: ["collaborate"] }],
  };

  it("saves and reads keywords back, next to job.md", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await tick();

    const before = await storage.getApplication(group.slug, app.slug);
    await storage.saveJobKeywords(group.slug, app.slug, sampleKeywords);

    expect(await storage.getJobKeywords(group.slug, app.slug)).toEqual(
      sampleKeywords,
    );
    // File lands next to job.md.
    const dirEntries = await fs.readdir(
      path.dirname(jobPath(dir, group.slug, app.slug)),
    );
    expect(dirEntries).toContain("keywords.json");
    // updatedAt is bumped.
    const after = await storage.getApplication(group.slug, app.slug);
    expect(after!.updatedAt.getTime()).toBeGreaterThan(
      before!.updatedAt.getTime(),
    );
  });

  it("returns null when no keywords have been extracted", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    expect(await storage.getJobKeywords(group.slug, app.slug)).toBeNull();
  });

  it("returns null on corrupt JSON rather than throwing", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await fs.writeFile(
      keywordsPath(dir, group.slug, app.slug),
      "{ not valid json",
    );
    expect(await storage.getJobKeywords(group.slug, app.slug)).toBeNull();
  });

  it("returns null for a legacy string-array keywords.json (no upgrade path)", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    // Pre-M22 shape: hard/soft were string arrays, not entry objects.
    await fs.writeFile(
      keywordsPath(dir, group.slug, app.slug),
      JSON.stringify({
        jobHash: "abcd1234",
        extractedAt: "2026-07-06T00:00:00.000Z",
        provider: "anthropic",
        model: "claude-opus-4-8",
        hard: ["Kubernetes", "Terraform"],
        soft: ["Collaboration"],
      }),
    );
    expect(await storage.getJobKeywords(group.slug, app.slug)).toBeNull();
  });

  it("is gone after the application is deleted", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await storage.saveJobKeywords(group.slug, app.slug, sampleKeywords);
    await storage.deleteApplication(group.slug, app.slug);
    await expect(
      fs.access(keywordsPath(dir, group.slug, app.slug)),
    ).rejects.toThrow();
  });

  it("throws when saving for an unknown application", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    await expect(
      storage.saveJobKeywords(group.slug, "nope", sampleKeywords),
    ).rejects.toThrow(/Application not found/);
  });
});

describe("atomic writes + missing job.md (M30 B3/B4)", () => {
  async function tmpFiles(root: string): Promise<string[]> {
    const entries = await fs.readdir(root, { recursive: true });
    return entries.filter((name) => name.endsWith(".tmp"));
  }

  it("leaves no *.tmp behind after every save kind; config stays 0600", async () => {
    const storage = await LocalStorage.open(dir);
    await storage.updateSettings({ apiKeys: { anthropic: "sk-ant-1" } });
    await storage.saveSourceYaml(STARTER_SOURCE_YAML);
    const group = await storage.createGroup("Platform Engineer");
    await storage.saveBaseYaml(group.slug, VALID_RESUME);
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await storage.saveResumeYaml(group.slug, app.slug, VALID_RESUME);
    await storage.saveJobDescription(group.slug, app.slug, "new jd");
    await storage.saveJobKeywords(group.slug, app.slug, {
      jobHash: "abc",
      extractedAt: "2026-11-22T00:00:00.000Z",
      provider: "anthropic",
      model: "claude-opus-5-5",
      hard: [],
      soft: [],
    });
    await storage.saveFinalPdf(
      group.slug,
      app.slug,
      "abcd1234-2026-11-22.pdf",
      new Uint8Array([37, 80, 68, 70]),
    );

    expect(await tmpFiles(dir)).toEqual([]);
    await expect(
      fs.readdir(finalDir(dir, group.slug, app.slug)),
    ).resolves.toEqual(["abcd1234-2026-11-22.pdf"]);
    const stat = await fs.stat(configPath(dir));
    expect(stat.mode & 0o777).toBe(0o600);
  });

  it("reads a missing job.md as an empty job description", async () => {
    const storage = await LocalStorage.open(dir);
    const group = await storage.createGroup("Platform Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    });
    await fs.rm(jobPath(dir, group.slug, app.slug));
    await expect(
      storage.getJobDescription(group.slug, app.slug),
    ).resolves.toBe("");
  });
});
