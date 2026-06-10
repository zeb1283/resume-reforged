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
