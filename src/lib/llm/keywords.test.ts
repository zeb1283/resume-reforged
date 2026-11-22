import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import {
  buildKeywordPrompt,
  extractJobKeywords,
  KEYWORD_SYSTEM_PROMPT,
  keywordWireSchema,
} from "./keywords";

function mockModel(object: unknown) {
  return new MockLanguageModelV3({
    doGenerate: {
      content: [{ type: "text" as const, text: JSON.stringify(object) }],
      finishReason: { unified: "stop" as const, raw: "stop" },
      usage: {
        inputTokens: {
          total: 100,
          noCache: 100,
          cacheRead: undefined,
          cacheWrite: undefined,
        },
        outputTokens: { total: 50, text: 50, reasoning: undefined },
      },
      warnings: [],
    },
  });
}

describe("extractJobKeywords", () => {
  it("tidies entries: trims, drops empty keywords/variants, dedupes", async () => {
    const result = await extractJobKeywords({
      model: mockModel({
        hard: [
          { keyword: "  Kubernetes  ", variants: [] },
          { keyword: "kubernetes", variants: ["k8s"] }, // dup keyword → dropped
          { keyword: "", variants: ["x"] }, // empty keyword → dropped
          {
            keyword: "GCP",
            // blank variant dropped; dup of keyword folded; dup variant folded
            variants: [" ", "gcp", "Google Cloud", "google cloud"],
          },
        ],
        soft: [{ keyword: "Collaboration", variants: [] }],
      }),
      jobDescription: "We need a platform engineer.",
    });
    expect(result.hard).toEqual([
      { keyword: "Kubernetes", variants: [] },
      { keyword: "GCP", variants: ["Google Cloud"] },
    ]);
    expect(result.soft).toEqual([{ keyword: "Collaboration", variants: [] }]);
  });

  it("rejects an empty job description before calling the model", async () => {
    const model = mockModel({ hard: [{ keyword: "x", variants: [] }], soft: [] });
    await expect(
      extractJobKeywords({ model, jobDescription: "   " }),
    ).rejects.toThrow(/empty/i);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("rejects when both lists come back empty", async () => {
    await expect(
      extractJobKeywords({
        model: mockModel({ hard: [{ keyword: "  ", variants: [] }], soft: [] }),
        jobDescription: "jd",
      }),
    ).rejects.toThrow(/no keywords/i);
  });

  it("sends the JD marker and system prompt", async () => {
    const model = mockModel({ hard: [{ keyword: "x", variants: [] }], soft: [] });
    await extractJobKeywords({
      model,
      jobDescription: "UNIQUE-JD-MARKER",
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(sent).toContain("UNIQUE-JD-MARKER");
  });
});

describe("buildKeywordPrompt", () => {
  it("wraps the job description under a heading", () => {
    expect(buildKeywordPrompt("  do things  ")).toContain(
      "## Job description",
    );
    expect(buildKeywordPrompt("  do things  ")).toContain("do things");
  });
});

describe("keyword prompt and wire schema", () => {
  it("system prompt pins the extractor / anti-invention rules", () => {
    expect(KEYWORD_SYSTEM_PROMPT).toContain("extractor, not an author");
    expect(KEYWORD_SYSTEM_PROMPT).toContain("verbatim");
    expect(KEYWORD_SYSTEM_PROMPT).toContain("hard:");
    expect(KEYWORD_SYSTEM_PROMPT).toContain("soft:");
    expect(KEYWORD_SYSTEM_PROMPT).toContain("Never invent");
    // M26: degree/credential short forms as variants.
    expect(KEYWORD_SYSTEM_PROMPT).toContain("Bachelor of Science");
  });

  it("system prompt pins the variant rules (same thing; never infer)", () => {
    expect(KEYWORD_SYSTEM_PROMPT).toContain("SAME thing");
    // The never-infer examples the matcher must not make.
    expect(KEYWORD_SYSTEM_PROMPT).toContain("Java ↛ JVM");
    expect(KEYWORD_SYSTEM_PROMPT).toContain("Kubernetes ↛ EKS");
    // Punctuation-only variants are unnecessary (fallback already merges them).
    expect(KEYWORD_SYSTEM_PROMPT).toContain("Node.js / NodeJS");
  });

  it("keeps grammar-hostile constraint keywords out of the wire schema", () => {
    const banned = [
      "minLength",
      "maxLength",
      "pattern",
      "format",
      "minItems",
      "maxItems",
      "minimum",
      "maximum",
    ];
    const serialized = JSON.stringify(keywordWireSchema);
    for (const keyword of banned) {
      expect(serialized).not.toContain(`"${keyword}"`);
    }
    expect(serialized).toContain('"properties"');
    expect(serialized).toContain('"required"');
  });
});
