import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { dataDir } from "./paths";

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
