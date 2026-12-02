import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { hashText, type JobKeywords } from "@/lib/schema/keywords";
import { LocalStorage } from "@/lib/storage/local";

// Real storage (temp data dir) and real rendering; only the LLM call is a spy.
const { trimResumeToFit, getStorage } = vi.hoisted(() => ({
  trimResumeToFit: vi.fn(),
  getStorage: vi.fn(),
}));
vi.mock("@/lib/llm/pipeline", () => ({ trimResumeToFit }));
vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  getStorage,
}));

import { trimResumeWithAi } from "./editor-actions";

const fixture = (name: string) =>
  readFileSync(
    new URL(`../../../lib/schema/fixtures/${name}`, import.meta.url),
    "utf8",
  );
const OVERSIZED = fixture("resume.oversized.yaml");
const JOB = "Platform engineer role. Kubernetes.";
const MODEL = "claude-opus-5-5";

function keywords(jobHash: string): JobKeywords {
  return {
    jobHash,
    extractedAt: "2026-07-06T00:00:00.000Z",
    provider: "anthropic",
    model: MODEL,
    hard: [{ keyword: "Kubernetes", variants: ["k8s"] }],
    soft: [],
  };
}

let dir: string;
let storage: LocalStorage;
let group: string;
let app: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-reforged-test-"));
  storage = await LocalStorage.open(dir);
  getStorage.mockResolvedValue(storage);
  await storage.updateSettings({ apiKeys: { anthropic: "key" } });
  await storage.saveSourceYaml(fixture("source.sample.yaml"));
  group = (await storage.createGroup("Platform Engineer")).slug;
  app = (
    await storage.createApplication({
      groupSlug: group,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: JOB,
    })
  ).slug;
  await storage.saveResumeYaml(group, app, OVERSIZED);
  trimResumeToFit.mockReset();
  trimResumeToFit.mockResolvedValue({
    yaml: OVERSIZED,
    provenance: [],
    skillFlags: [],
  });
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("trimResumeWithAi keyword pass-through", () => {
  it("passes keywords extracted from the current job description", async () => {
    await storage.saveJobKeywords(group, app, keywords(hashText(JOB)));
    const result = await trimResumeWithAi(
      { kind: "resume", group, app },
      "anthropic",
      MODEL,
    );
    expect(result.ok).toBe(true);
    expect(trimResumeToFit.mock.calls[0][0].keywords).toEqual(
      keywords(hashText(JOB)),
    );
  });

  it("drops stale keywords", async () => {
    await storage.saveJobKeywords(group, app, keywords("deadbeef"));
    await trimResumeWithAi({ kind: "resume", group, app }, "anthropic", MODEL);
    expect(trimResumeToFit).toHaveBeenCalledTimes(1);
    expect(trimResumeToFit.mock.calls[0][0].keywords).toBeUndefined();
  });

  it("passes none for a base resume", async () => {
    await storage.saveBaseYaml(group, OVERSIZED);
    await trimResumeWithAi({ kind: "base", group }, "anthropic", MODEL);
    expect(trimResumeToFit).toHaveBeenCalledTimes(1);
    expect(trimResumeToFit.mock.calls[0][0].keywords).toBeUndefined();
  });
});
