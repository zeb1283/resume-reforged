import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applicationDir, assertSlug, dataDir, groupDir } from "./paths";

const ENV = "RESUME_REFORGED_DATA";
const original = process.env[ENV];

afterEach(() => {
  if (original === undefined) {
    delete process.env[ENV];
  } else {
    process.env[ENV] = original;
  }
});

describe("dataDir", () => {
  it("defaults to ~/.resume-reforged", () => {
    delete process.env[ENV];
    expect(dataDir()).toBe(path.join(os.homedir(), ".resume-reforged"));
  });

  it("honors the RESUME_REFORGED_DATA override", () => {
    process.env[ENV] = "/tmp/custom-data";
    expect(dataDir()).toBe("/tmp/custom-data");
  });
});

describe("assertSlug", () => {
  it.each(["acme-platform-engineer", "base-2", "a"])("accepts %s", (slug) => {
    expect(assertSlug(slug)).toBe(slug);
  });

  it.each(["..", "a/b", "A", "-x", "x-", "a--b", "", "%2e%2e"])(
    "rejects %j",
    (slug) => {
      expect(() => assertSlug(slug)).toThrow(/Invalid slug/);
    },
  );

  it("guards groupDir and applicationDir", () => {
    expect(() => groupDir("/data", "..")).toThrow(/Invalid slug/);
    expect(() => applicationDir("/data", "group", "../x")).toThrow(/Invalid slug/);
    expect(applicationDir("/data", "group", "app-2")).toBe(
      path.join("/data", "groups", "group", "app-2"),
    );
  });
});
