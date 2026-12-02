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

/** One bullet as the model emits it: every field present, "" = no topic. */
function draft(text: string, fields: Record<string, unknown> = {}) {
  return { text, skills: [], priority: 2, topic: "", ...fields };
}

const topics = [
  { topic: "k8s-migration", example: "Migrated 40 services to Kubernetes" },
];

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
          draft("  Migrated CI to spot instances  ", { skills: [" AWS ", ""] }),
          draft("   "), // whitespace-only draft is dropped
        ],
      }),
      description: "moved our CI runners onto AWS spot instances",
      container,
      topics: [],
    });
    expect(result).toEqual([
      { text: "Migrated CI to spot instances", skills: ["AWS"], priority: 2 },
    ]);
  });

  it("keeps a valid priority and a listed topic", async () => {
    const [bullet] = await draftSourceBullets({
      model: mockModel({
        bullets: [draft("x", { priority: 1, topic: " k8s-migration " })],
      }),
      description: "d",
      container,
      topics,
    });
    expect(bullet).toMatchObject({ priority: 1, topic: "k8s-migration" });
  });

  it("drops an invalid priority and never lets the model coin a topic", async () => {
    const drafts = await draftSourceBullets({
      model: mockModel({
        bullets: [0, 4, 1.5].map((priority) =>
          draft("x", { priority, topic: "brand-new-topic" }),
        ),
      }),
      description: "d",
      container,
      topics,
    });
    expect(drafts).toHaveLength(3);
    for (const bullet of drafts) {
      expect(bullet.priority).toBeUndefined();
      expect(bullet.topic).toBeUndefined();
    }
  });

  it("sends the rephraser system prompt and the description + container", async () => {
    const model = mockModel({ bullets: [draft("x")] });
    await draftSourceBullets({
      model,
      description: "UNIQUE-DESCRIPTION-MARKER",
      container,
      topics: [],
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(sent).toContain("Use only facts present in the description");
    expect(sent).toContain("UNIQUE-DESCRIPTION-MARKER");
    expect(sent).toContain("Northwind Cloud — Senior Platform Engineer");
  });

  it("rejects an empty description before calling the model", async () => {
    const model = mockModel({ bullets: [draft("x")] });
    await expect(
      draftSourceBullets({ model, description: "  ", container, topics: [] }),
    ).rejects.toThrow(/empty/i);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("rejects when the model output does not match the schema", async () => {
    await expect(
      draftSourceBullets({
        model: mockModel({ bullets: "not-an-array" }),
        description: "d",
        container,
        topics: [],
      }),
    ).rejects.toThrow();
  });

  it("rejects when every draft is unusable", async () => {
    await expect(
      draftSourceBullets({
        model: mockModel({ bullets: [draft("   ")] }),
        description: "d",
        container,
        topics: [],
      }),
    ).rejects.toThrow(/no usable bullets/i);
  });
});

describe("buildIntakePrompt", () => {
  it("states the container kind and tense", () => {
    expect(buildIntakePrompt({ description: "d", container, topics: [] })).toContain(
      "current work position",
    );
    expect(buildIntakePrompt({ description: "d", container, topics: [] })).toContain(
      "present-tense",
    );
    const past = buildIntakePrompt({
      description: "d",
      container: { ...container, current: false },
      topics: [],
    });
    expect(past).toContain("past work position");
    expect(past).toContain("past-tense");
    expect(
      buildIntakePrompt({
        description: "d",
        container: { section: "projects", label: "kubelint", current: false },
        topics: [],
      }),
    ).toContain("project: kubelint");
  });
});

describe("buildIntakePrompt topics", () => {
  it("lists existing topics with their example, for matching only", () => {
    const prompt = buildIntakePrompt({ description: "d", container, topics });
    expect(prompt).toContain("## Existing topics");
    expect(prompt).toContain(
      '- k8s-migration — "Migrated 40 services to Kubernetes"',
    );
    expect(prompt).toContain("never copy facts from the examples");
  });

  it("omits the section when there are none", () => {
    expect(
      buildIntakePrompt({ description: "d", container, topics: [] }),
    ).not.toContain("## Existing topics");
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
    // M36: the priority rubric and the reuse-only topic rule.
    expect(INTAKE_SYSTEM_PROMPT).toContain(
      "1 only when the description states a concrete outcome or metric",
    );
    expect(INTAKE_SYSTEM_PROMPT).toContain("When unsure, choose 2");
    expect(INTAKE_SYSTEM_PROMPT).toContain("Never invent a topic");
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
