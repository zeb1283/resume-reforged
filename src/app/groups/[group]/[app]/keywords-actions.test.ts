import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashText } from "@/lib/schema/keywords";

// Wire-test the extraction action against mocked storage, registry, and the
// LLM extractor: validate the model, read job.md, extract, and persist
// keywords.json stamped with the *current* job hash.
const {
  getJobDescription,
  getSettings,
  saveJobKeywords,
  getLanguageModel,
  extractJobKeywords,
  revalidatePath,
} = vi.hoisted(() => ({
  getJobDescription: vi.fn(),
  getSettings: vi.fn(),
  saveJobKeywords: vi.fn(),
  getLanguageModel: vi.fn(),
  extractJobKeywords: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({
    getJobDescription,
    getSettings,
    saveJobKeywords,
  })),
}));
vi.mock("@/lib/llm/registry", () => ({ getLanguageModel }));
vi.mock("@/lib/llm/keywords", () => ({ extractJobKeywords }));

const { extractJobKeywordsAction } = await import("./keywords-actions");

beforeEach(() => {
  getJobDescription.mockReset().mockResolvedValue("We need a platform engineer.");
  getSettings.mockReset().mockResolvedValue({ apiKeys: { anthropic: "sk-ant-1" } });
  saveJobKeywords.mockReset().mockResolvedValue(undefined);
  getLanguageModel.mockReset().mockReturnValue({});
  extractJobKeywords
    .mockReset()
    .mockResolvedValue({ hard: ["Kubernetes"], soft: ["Collaboration"] });
  revalidatePath.mockReset();
});

describe("extractJobKeywordsAction", () => {
  it("saves keywords stamped with the current job hash and revalidates", async () => {
    const result = await extractJobKeywordsAction(
      "platform-engineer",
      "acme-sre",
      "anthropic",
      "claude-opus-4-8",
    );
    expect(result).toEqual({ ok: true });
    expect(saveJobKeywords).toHaveBeenCalledWith(
      "platform-engineer",
      "acme-sre",
      expect.objectContaining({
        jobHash: hashText("We need a platform engineer."),
        provider: "anthropic",
        model: "claude-opus-4-8",
        hard: ["Kubernetes"],
        soft: ["Collaboration"],
      }),
    );
    expect(revalidatePath).toHaveBeenCalledWith(
      "/groups/platform-engineer/acme-sre",
    );
  });

  it("rejects an empty job description before calling the model", async () => {
    getJobDescription.mockResolvedValue("   ");
    const result = await extractJobKeywordsAction(
      "platform-engineer",
      "acme-sre",
      "anthropic",
      "claude-opus-4-8",
    );
    expect(result).toEqual({
      ok: false,
      error: "This application has no job description — add one first.",
    });
    expect(extractJobKeywords).not.toHaveBeenCalled();
    expect(saveJobKeywords).not.toHaveBeenCalled();
  });

  it("rejects an unknown model without touching storage", async () => {
    const result = await extractJobKeywordsAction(
      "platform-engineer",
      "acme-sre",
      "anthropic",
      "not-a-real-model",
    );
    expect(result).toEqual({ ok: false, error: "Unknown model." });
    expect(getJobDescription).not.toHaveBeenCalled();
    expect(saveJobKeywords).not.toHaveBeenCalled();
  });
});
