import { readFileSync } from "node:fs";
import { asSchema, simulateReadableStream } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import { parseResume, type Resume } from "@/lib/schema/resume";
import { parseSourceMaterial } from "@/lib/schema/source";
import {
  buildTailoringPrompt,
  buildTrimPrompt,
  generationSchema,
  streamTailoredResume,
  TAILORING_SYSTEM_PROMPT,
  tailorResume,
  TRIM_SYSTEM_PROMPT,
  trimResumeToFit,
} from "./pipeline";

function loadFixture(name: string): string {
  return readFileSync(
    new URL(`../schema/fixtures/${name}`, import.meta.url),
    "utf8",
  );
}

const sourceResult = parseSourceMaterial(loadFixture("source.sample.yaml"));
if (!sourceResult.ok) throw new Error("fixture source must parse");
const source = sourceResult.data;

// A well-behaved model response: schema-valid, every bullet sourced. The
// generation schema requires every array (see the optional-parameter cap in
// pipeline.ts), so empty sections are `[]`, never omitted.
const goodResume = {
  basics: {
    name: "Avery Chen",
    email: "avery.chen@example.com",
    links: [],
  },
  education: [],
  projects: [],
  extras: [],
  work: [
    {
      org: "Northwind Cloud",
      positions: [
        {
          role: "Senior Platform Engineer",
          start: "2022-03",
          bullets: [
            {
              text: "Led migration of 40+ services to Kubernetes",
              sourceId: "nw-k8s-migration",
            },
            {
              text: "Cut cloud spend 28% via right-sizing and spot instances",
              sourceId: "nw-cost-cuts",
            },
          ],
        },
      ],
    },
  ],
  skills: [{ name: "Infrastructure", keywords: ["Kubernetes", "AWS"] }],
};

function mockModel(object: unknown) {
  return new MockLanguageModelV3({
    doGenerate: generateResult(object),
  });
}

function generateResult(object: unknown) {
  return {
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
  };
}

describe("tailorResume", () => {
  it("returns a validated resume with round-trippable YAML and no flags", async () => {
    const result = await tailorResume({
      model: mockModel(goodResume),
      source,
      jobDescription: "We need a senior platform engineer who knows AWS.",
    });
    expect(result.resume.work[0].org).toBe("Northwind Cloud");
    expect(result.provenance).toEqual([]);
    const reparsed = parseResume(result.yaml);
    expect(reparsed.ok).toBe(true);
    if (reparsed.ok) expect(reparsed.data).toEqual(result.resume);
  });

  it("stamps meta linkage from the pipeline, not the model", async () => {
    const meta = { group: "platform-engineer", job: "acme-corp-sre" };
    const result = await tailorResume({
      model: mockModel(goodResume),
      source,
      jobDescription: "JD",
      meta,
    });
    expect(result.resume.meta).toEqual(meta);
  });

  it("flags an invented bullet from the model instead of failing", async () => {
    const embellished = structuredClone(goodResume);
    embellished.work[0].positions[0].bullets.push({
      text: "Single-handedly rescued the company from bankruptcy",
      sourceId: "heroic-invention",
    });
    const result = await tailorResume({
      model: mockModel(embellished),
      source,
      jobDescription: "JD",
    });
    expect(result.provenance).toHaveLength(1);
    expect(result.provenance[0]).toMatchObject({
      section: "work",
      bulletIndex: 2,
      sourceId: "heroic-invention",
      reason: "unknown-source-id",
    });
  });

  it("flags a bullet the model emitted without a sourceId", async () => {
    const unsourced = structuredClone(goodResume);
    const bullets: Array<{ text: string; sourceId?: string }> =
      unsourced.work[0].positions[0].bullets;
    bullets.push({ text: "Improved reliability significantly" });
    const result = await tailorResume({
      model: mockModel(unsourced),
      source,
      jobDescription: "JD",
    });
    expect(result.provenance).toHaveLength(1);
    expect(result.provenance[0].reason).toBe("missing-source-id");
  });

  it("sends the anti-embellishment system prompt and the JD + source to the model", async () => {
    const model = mockModel(goodResume);
    await tailorResume({
      model,
      source,
      jobDescription: "UNIQUE-JD-MARKER: kubernetes platform role",
    });
    expect(model.doGenerateCalls).toHaveLength(1);
    const sent = JSON.stringify(model.doGenerateCalls[0].prompt);
    expect(sent).toContain("Never invent or embellish");
    expect(sent).toContain("sourceId");
    expect(sent).toContain("UNIQUE-JD-MARKER");
    expect(sent).toContain("nw-k8s-migration"); // source bullet ids travel along
  });

  it("includes the base resume in the prompt only when branching", async () => {
    const baseResult = parseResume(loadFixture("resume.sample.yaml"));
    if (!baseResult.ok) throw new Error("fixture resume must parse");
    const base: Resume = baseResult.data;

    const withBase = buildTailoringPrompt({
      source,
      jobDescription: "JD",
      baseResume: base,
    });
    expect(withBase).toContain("Base resume to start from");
    expect(withBase).toContain("fb-failover-drills");

    const withoutBase = buildTailoringPrompt({ source, jobDescription: "JD" });
    expect(withoutBase).not.toContain("Base resume to start from");
  });

  it("rejects an empty job description before calling the model", async () => {
    const model = mockModel(goodResume);
    await expect(
      tailorResume({ model, source, jobDescription: "   " }),
    ).rejects.toThrow(/empty/i);
    expect(model.doGenerateCalls).toHaveLength(0);
  });

  it("rejects when the model output does not match the resume schema", async () => {
    const model = mockModel({ basics: {}, work: "not-an-array" });
    await expect(
      tailorResume({ model, source, jobDescription: "JD" }),
    ).rejects.toThrow();
  });

  it("streams partial objects and resolves the same final result", async () => {
    const text = JSON.stringify(goodResume);
    const mid = Math.floor(text.length / 2);
    const model = new MockLanguageModelV3({
      doStream: {
        stream: simulateReadableStream({
          chunks: [
            { type: "stream-start", warnings: [] },
            { type: "text-start", id: "1" },
            { type: "text-delta", id: "1", delta: text.slice(0, mid) },
            { type: "text-delta", id: "1", delta: text.slice(mid) },
            { type: "text-end", id: "1" },
            {
              type: "finish",
              finishReason: { unified: "stop" as const, raw: "stop" },
              usage: generateResult(goodResume).usage,
            },
          ],
        }),
      },
    });

    const meta = { group: "platform-engineer", job: "acme-corp-sre" };
    const handle = streamTailoredResume({
      model,
      source,
      jobDescription: "JD",
      meta,
    });
    const partials = [];
    for await (const partial of handle.partials) partials.push(partial);
    expect(partials.length).toBeGreaterThan(0);

    const result = await handle.result;
    expect(result.resume.meta).toEqual(meta);
    expect(result.resume.work[0].positions[0].bullets).toHaveLength(2);
    expect(result.provenance).toEqual([]);
  });

  it("surfaces the underlying provider error from a failed stream", async () => {
    // Stream failures don't propagate through partialOutputStream, and the
    // AI SDK's own rejection is an opaque NoOutputGeneratedError — the
    // pipeline must surface the real cause (e.g. an auth failure) instead.
    const model = new MockLanguageModelV3({
      doStream: () => Promise.reject(new Error("invalid x-api-key (401)")),
    });
    const handle = streamTailoredResume({
      model,
      source,
      jobDescription: "JD",
    });
    for await (const partial of handle.partials) void partial;
    await expect(handle.result).rejects.toThrow("invalid x-api-key (401)");
  });

  it("keeps the generation schema within the provider optional-parameter cap", () => {
    // Providers grammar-compile the output schema and reject more than 24
    // optional parameters ("Schemas contains too many optional parameters").
    // Count properties absent from `required` across the JSON schema actually
    // sent to the provider — every occurrence counts, including repeats of
    // inlined sub-schemas.
    function countOptionals(node: unknown): number {
      if (node === null || typeof node !== "object") return 0;
      if (Array.isArray(node)) {
        return node.reduce((sum, item) => sum + countOptionals(item), 0);
      }
      const obj = node as Record<string, unknown>;
      let count = 0;
      if (obj.properties !== null && typeof obj.properties === "object") {
        const required = Array.isArray(obj.required) ? obj.required : [];
        for (const key of Object.keys(
          obj.properties as Record<string, unknown>,
        )) {
          if (!required.includes(key)) count += 1;
        }
      }
      return (
        count +
        Object.values(obj).reduce<number>(
          (sum, value) => sum + countOptionals(value),
          0,
        )
      );
    }

    const jsonSchema = asSchema(generationSchema).jsonSchema;
    expect(countOptionals(jsonSchema)).toBeLessThanOrEqual(24);
  });

  it("system prompt spells out the hard rules", () => {
    // Pins the load-bearing phrases so a rewrite can't silently drop them.
    expect(TAILORING_SYSTEM_PROMPT).toContain("Never invent or embellish");
    expect(TAILORING_SYSTEM_PROMPT).toContain("sourceId");
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "You may omit anything; you may never add anything.",
    );
    // M11: the summary is prompt-guarded — only from source material.
    expect(TAILORING_SYSTEM_PROMPT).toContain("\`summary\`");
  });
});

describe("trimResumeToFit", () => {
  // An over-long resume whose meta carries linkage and a style nudge to keep.
  const longResume: Resume = {
    meta: {
      group: "platform-engineer",
      job: "acme-corp-sre",
      style: { density: 0.95 },
    },
    basics: { name: "Avery Chen", email: "avery.chen@example.com", links: [] },
    education: [],
    projects: [],
    extras: [],
    work: [
      {
        org: "Northwind Cloud",
        positions: [
          {
            role: "Senior Platform Engineer",
            start: "2022-03",
            bullets: [
              {
                text: "Led migration of 40+ services to Kubernetes",
                sourceId: "nw-k8s-migration",
              },
              {
                text: "Built an internal developer platform on Backstage",
                sourceId: "nw-idp-backstage",
              },
              { text: "Cut cloud spend 28%", sourceId: "nw-cost-cuts" },
            ],
          },
        ],
      },
    ],
    skills: [{ name: "Infrastructure", keywords: ["Kubernetes", "AWS"] }],
  };

  // The model's reply: one bullet dropped, the rest tightened. `meta` omitted,
  // exactly as the generation schema requires.
  const trimmed = {
    basics: { name: "Avery Chen", email: "avery.chen@example.com", links: [] },
    education: [],
    projects: [],
    extras: [],
    work: [
      {
        org: "Northwind Cloud",
        positions: [
          {
            role: "Senior Platform Engineer",
            start: "2022-03",
            bullets: [
              {
                text: "Migrated 40+ services to Kubernetes",
                sourceId: "nw-k8s-migration",
              },
              {
                text: "Cut cloud spend 28% via right-sizing and spot",
                sourceId: "nw-cost-cuts",
              },
            ],
          },
        ],
      },
    ],
    skills: [{ name: "Infrastructure", keywords: ["Kubernetes", "AWS"] }],
  };

  it("returns a tightened resume, preserving meta linkage and style", async () => {
    const result = await trimResumeToFit({
      model: mockModel(trimmed),
      resume: longResume,
      source,
      jobDescription: "platform engineer",
      pageCount: 2,
    });
    expect(result.resume.work[0].positions[0].bullets).toHaveLength(2);
    // Linkage and the style nudge ride through unchanged.
    expect(result.resume.meta).toEqual(longResume.meta);
    expect(result.provenance).toEqual([]);
    const reparsed = parseResume(result.yaml);
    expect(reparsed.ok).toBe(true);
  });

  it("flags an invented bullet the trim pass may have introduced", async () => {
    const embellished = structuredClone(trimmed);
    embellished.work[0].positions[0].bullets.push({
      text: "Invented heroics",
      sourceId: "not-a-real-id",
    });
    const result = await trimResumeToFit({
      model: mockModel(embellished),
      resume: longResume,
      source,
      pageCount: 2,
    });
    expect(result.provenance).toHaveLength(1);
    expect(result.provenance[0].reason).toBe("unknown-source-id");
  });

  it("works without a job description (e.g. trimming a base resume)", async () => {
    const result = await trimResumeToFit({
      model: mockModel(trimmed),
      resume: { ...longResume, meta: undefined },
      source,
      pageCount: 2,
    });
    expect(result.resume.meta).toBeUndefined();
    expect(result.provenance).toEqual([]);
  });

  it("tells the model to cut, not invent, and passes page count + content", () => {
    expect(TRIM_SYSTEM_PROMPT).toContain("Only remove or tighten");
    expect(TRIM_SYSTEM_PROMPT).toContain("sourceId");
    const prompt = buildTrimPrompt({
      resume: longResume,
      source,
      jobDescription: "UNIQUE-TRIM-JD",
      pageCount: 3,
    });
    expect(prompt).toContain("3 pages");
    expect(prompt).toContain("exactly one printed page");
    expect(prompt).toContain("UNIQUE-TRIM-JD");
    expect(prompt).toContain("nw-k8s-migration"); // current resume travels along
  });

  it("omits the job-description section when none is given", () => {
    const prompt = buildTrimPrompt({ resume: longResume, source, pageCount: 2 });
    expect(prompt).not.toContain("## Job description");
  });
});
