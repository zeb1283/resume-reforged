import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LocalStorage } from "./local";
import { configPath, dbPath } from "./paths";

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
