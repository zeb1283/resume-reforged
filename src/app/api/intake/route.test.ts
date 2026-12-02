import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { MockLanguageModelV3 } from "ai/test";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LocalStorage } from "@/lib/storage/local";

// Real storage (temp data dir) and real drafting; only the model is a mock.
const { getStorage, resolveLanguageModel } = vi.hoisted(() => ({
  getStorage: vi.fn(),
  resolveLanguageModel: vi.fn(),
}));
vi.mock("@/lib/storage", () => ({ getStorage }));
vi.mock("@/lib/llm/registry", () => ({ resolveLanguageModel }));

import { POST } from "./route";

const SOURCE = `basics:
  name: Avery Chen
projects:
  - name: Platform
    bullets:
      - id: k8s-lead
        text: Migrated 40 services to Kubernetes
        topic: k8s-migration
      - id: k8s-speed
        text: Cut deploy time from 45 to 6 minutes
        topic: k8s-migration
`;

let dir: string;
let storage: LocalStorage;
let model: MockLanguageModelV3;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-reforged-test-"));
  storage = await LocalStorage.open(dir);
  getStorage.mockResolvedValue(storage);
  const output = {
    bullets: [
      {
        text: "Moved services to Kubernetes",
        skills: [],
        priority: 1,
        topic: "k8s-migration",
      },
    ],
  };
  model = new MockLanguageModelV3({
    doGenerate: {
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: {
          total: 1,
          noCache: 1,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    },
  });
  resolveLanguageModel.mockResolvedValue({ ok: true, model });
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

/** POST a draft request; returns the drafted bullets and the prompt sent. */
async function draft() {
  const response = await POST(
    new NextRequest("http://localhost/api/intake", {
      method: "POST",
      body: JSON.stringify({
        provider: "anthropic",
        model: "m",
        description: "moved services to k8s",
        container: { section: "projects", label: "Platform", current: false },
      }),
    }),
  );
  expect(response.status).toBe(200);
  const { bullets } = await response.json();
  return { bullets, prompt: JSON.stringify(model.doGenerateCalls[0].prompt) };
}

describe("POST /api/intake topics", () => {
  it("offers the saved source's topics and returns the suggestions", async () => {
    await storage.saveSourceYaml(SOURCE);
    const { bullets, prompt } = await draft();
    expect(prompt).toContain("## Existing topics");
    expect(prompt).toContain("Migrated 40 services to Kubernetes");
    expect(prompt).not.toContain("Cut deploy time"); // first bullet only
    expect(bullets).toEqual([
      {
        text: "Moved services to Kubernetes",
        skills: [],
        priority: 1,
        topic: "k8s-migration",
      },
    ]);
    // Drafting never writes.
    await expect(storage.getSourceYaml()).resolves.toBe(SOURCE);
  });

  it.each([
    ["missing", null],
    ["invalid", "work: nope\n"],
  ])("still drafts, without topics, when the source is %s", async (_, text) => {
    if (text !== null) await fs.writeFile(path.join(dir, "source.yaml"), text);
    const { bullets, prompt } = await draft();
    expect(prompt).not.toContain("## Existing topics");
    expect(bullets).toEqual([
      { text: "Moved services to Kubernetes", skills: [], priority: 1 },
    ]);
  });
});
