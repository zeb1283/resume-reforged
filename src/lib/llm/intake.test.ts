import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import {
  buildIntakePrompt,
  draftSourceBullets,
  INTAKE_SYSTEM_PROMPT,
  intakeWireSchema,
} from "./intake";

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

const container = {
  section: "work" as const,
  label: "Northwind Cloud — Senior Platform Engineer",
  current: true,
};

describe("draftSourceBullets", () => {
  it("returns tidied drafts from the model output", async () => {
    const result = await draftSourceBullets({
      model: mockModel({
        bullets: [
          { text: "  Migrated CI to spot instances  ", skills: [" AWS ", ""] },
          { text: "   ", skills: [] }, // whitespace-only draft is dropped
        ],
      }),
      description: "moved our CI runners onto AWS spot instances",
      container,
    });
    expect(result).toEqual([
      { text: "Migrated CI to spot instances", skills: ["AWS"] },
    ]);
  });

  it("sends the rephraser system prompt and the description + container", async () => {
    const model = mockModel({ bullets: [{ text: "x", skills: [] }] });
    await draftSourceBullets({
      model,
      description: "UNIQUE-DESCRIPTION-MARKER",
      container,
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(sent).toContain("Use only facts present in the description");
    expect(sent).toContain("UNIQUE-DESCRIPTION-MARKER");
    expect(sent).toContain("Northwind Cloud — Senior Platform Engineer");
  });

  it("rejects an empty description before calling the model", async () => {
    const model = mockModel({ bullets: [{ text: "x", skills: [] }] });
    await expect(
      draftSourceBullets({ model, description: "  ", container }),
    ).rejects.toThrow(/empty/i);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("rejects when the model output does not match the schema", async () => {
    await expect(
      draftSourceBullets({
        model: mockModel({ bullets: "not-an-array" }),
        description: "d",
        container,
      }),
    ).rejects.toThrow();
  });

  it("rejects when every draft is unusable", async () => {
    await expect(
      draftSourceBullets({
        model: mockModel({ bullets: [{ text: "   ", skills: [] }] }),
        description: "d",
        container,
      }),
    ).rejects.toThrow(/no usable bullets/i);
  });
});

describe("buildIntakePrompt", () => {
  it("states the container kind and tense", () => {
    expect(buildIntakePrompt({ description: "d", container })).toContain(
      "current work position",
    );
    expect(buildIntakePrompt({ description: "d", container })).toContain(
      "present-tense",
    );
    const past = buildIntakePrompt({
      description: "d",
      container: { ...container, current: false },
    });
    expect(past).toContain("past work position");
    expect(past).toContain("past-tense");
    expect(
      buildIntakePrompt({
        description: "d",
        container: { section: "projects", label: "kubelint", current: false },
      }),
    ).toContain("project: kubelint");
  });
});

describe("intake prompt and wire schema", () => {
  it("system prompt spells out the anti-embellishment rules", () => {
    // Pins the load-bearing phrases so a rewrite can't silently drop them.
    expect(INTAKE_SYSTEM_PROMPT).toContain("rephraser, not a writer");
    expect(INTAKE_SYSTEM_PROMPT).toContain("Never invent or embellish");
    expect(INTAKE_SYSTEM_PROMPT).toContain(
      "Never add, change, or round a number",
    );
    expect(INTAKE_SYSTEM_PROMPT).toContain("action verb");
  });

  it("keeps grammar-hostile constraint keywords out of the wire schema", () => {
    // Same provider gotcha as the tailoring pipeline: constraint keywords are
    // grammar-compiled and can blow the size cap. The strip must apply here too.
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
    const serialized = JSON.stringify(intakeWireSchema);
    for (const keyword of banned) {
      expect(serialized).not.toContain(`"${keyword}"`);
    }
    expect(serialized).toContain('"properties"');
    expect(serialized).toContain('"required"');
  });
});
