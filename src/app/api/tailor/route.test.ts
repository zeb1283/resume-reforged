import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { JobKeywords } from "@/lib/schema/keywords";
import { hashText } from "@/lib/schema/keywords";

// Spy on the pipeline so we can assert what keywords (if any) reach tailoring
// without running a real model. streamTailoredResume returns a handle whose
// partials are an empty async iterable and whose result resolves immediately.
const streamTailoredResume = vi.hoisted(() => vi.fn());
vi.mock("@/lib/llm/pipeline", () => ({ streamTailoredResume }));

// Deterministic storage stub — mutated per test to vary keywords.json.
const storage = vi.hoisted(() => ({
  getGroup: vi.fn(),
  getApplication: vi.fn(),
  getSettings: vi.fn(),
  getJobDescription: vi.fn(),
  getSourceYaml: vi.fn(),
  getBaseYaml: vi.fn(),
  getJobKeywords: vi.fn(),
  saveResumeYaml: vi.fn(),
}));
vi.mock("@/lib/storage", () => ({ getStorage: () => Promise.resolve(storage) }));

import { POST } from "./route";

const sourceYaml = readFileSync(
  new URL("../../../lib/schema/fixtures/source.sample.yaml", import.meta.url),
  "utf8",
);

const JOB = "Platform engineer role. Kubernetes, GCP, Java.";

function keywords(jobHash: string): JobKeywords {
  return {
    jobHash,
    extractedAt: "2026-07-06T00:00:00.000Z",
    provider: "anthropic",
    model: "claude-opus-5-5",
    hard: [{ keyword: "Kubernetes", variants: ["k8s"] }],
    soft: [{ keyword: "mentorship", variants: [] }],
  };
}

function request(): NextRequest {
  return new NextRequest("http://localhost/api/tailor", {
    method: "POST",
    body: JSON.stringify({
      group: "platform-engineer",
      app: "acme",
      provider: "anthropic",
      model: "claude-opus-5-5",
    }),
  });
}

async function drain(response: Response): Promise<void> {
  // The route returns a stream; consume it so the async start() runs to done.
  await response.text();
}

describe("POST /api/tailor keyword pass-through", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.getGroup.mockResolvedValue({
      slug: "platform-engineer",
      name: "Platform Engineer",
    });
    storage.getApplication.mockResolvedValue({ slug: "acme" });
    storage.getSettings.mockResolvedValue({ apiKeys: { anthropic: "key" } });
    storage.getJobDescription.mockResolvedValue(JOB);
    storage.getSourceYaml.mockResolvedValue(sourceYaml);
    storage.getBaseYaml.mockResolvedValue(null);
    storage.getJobKeywords.mockResolvedValue(null);
    storage.saveResumeYaml.mockResolvedValue({
      ok: true,
      revision: { id: "r1" },
    });
    streamTailoredResume.mockReturnValue({
      partials: (async function* () {})(),
      result: Promise.resolve({
        resume: {},
        yaml: "yaml",
        provenance: [],
        skillFlags: [],
      }),
    });
  });

  it("passes fresh keywords through to tailoring", async () => {
    storage.getJobKeywords.mockResolvedValue(keywords(hashText(JOB)));
    await drain(await POST(request()));
    expect(streamTailoredResume).toHaveBeenCalledTimes(1);
    expect(streamTailoredResume.mock.calls[0][0].keywords).toEqual(
      keywords(hashText(JOB)),
    );
  });

  it("drops stale (hash-mismatched) keywords", async () => {
    storage.getJobKeywords.mockResolvedValue(keywords("deadbeef"));
    await drain(await POST(request()));
    expect(streamTailoredResume.mock.calls[0][0].keywords).toBeUndefined();
  });

  it("passes no keywords when none are extracted", async () => {
    storage.getJobKeywords.mockResolvedValue(null);
    await drain(await POST(request()));
    expect(streamTailoredResume.mock.calls[0][0].keywords).toBeUndefined();
  });
});

describe("POST /api/tailor client disconnect", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storage.getGroup.mockResolvedValue({
      slug: "platform-engineer",
      name: "Platform Engineer",
    });
    storage.getApplication.mockResolvedValue({ slug: "acme" });
    storage.getSettings.mockResolvedValue({ apiKeys: { anthropic: "key" } });
    storage.getJobDescription.mockResolvedValue(JOB);
    storage.getSourceYaml.mockResolvedValue(sourceYaml);
    storage.getBaseYaml.mockResolvedValue(null);
    storage.getJobKeywords.mockResolvedValue(null);
  });

  it("still saves the resume when the client cancels mid-stream", async () => {
    let releaseRest!: () => void;
    const rest = new Promise<void>((resolve) => (releaseRest = resolve));
    let resolveSaved!: () => void;
    const saved = new Promise<void>((resolve) => (resolveSaved = resolve));
    storage.saveResumeYaml.mockImplementation(async () => {
      resolveSaved();
      return { ok: true, revision: { id: "r1" } };
    });
    streamTailoredResume.mockReturnValue({
      partials: (async function* () {
        yield { basics: { name: "A" } };
        await rest; // the client cancels while generation is still running
        yield { basics: { name: "AB" } };
        yield { basics: { name: "ABC" } };
      })(),
      result: Promise.resolve({
        resume: {},
        yaml: "yaml",
        provenance: [],
        skillFlags: [],
      }),
    });

    const response = await POST(request());
    const reader = response.body!.getReader();
    await reader.read(); // first partial arrives
    await reader.cancel();
    releaseRest();

    await saved;
    expect(storage.saveResumeYaml).toHaveBeenCalledWith(
      "platform-engineer",
      "acme",
      "yaml",
      "Tailored with anthropic/claude-opus-5-5",
    );
  });
});
