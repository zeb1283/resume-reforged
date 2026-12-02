import { readFileSync } from "node:fs";
import { simulateReadableStream } from "ai";
import { MockLanguageModelV3 } from "ai/test";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import type { JobKeywords } from "@/lib/schema/keywords";
import { parseResume, type Resume } from "@/lib/schema/resume";
import { parseSourceMaterial, sourceBullets } from "@/lib/schema/source";
import {
  buildTailoringPrompt,
  buildTrimPrompt,
  generationWireSchema,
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

/** The sample source with explicit priorities set on some bullets. */
function withPriorities(priorities: Record<string, 1 | 2 | 3>) {
  const marked = structuredClone(source);
  for (const { bullet } of sourceBullets(marked)) {
    if (bullet.id in priorities) bullet.priority = priorities[bullet.id];
  }
  return marked;
}

const rankingKeywords: JobKeywords = {
  jobHash: "deadbeef",
  extractedAt: "2026-07-06T00:00:00.000Z",
  provider: "anthropic",
  model: "claude-opus-5-5",
  hard: [
    { keyword: "AWS", variants: [] },
    { keyword: "FinOps", variants: [] },
  ],
  soft: [],
};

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
    // goodResume's keywords (Kubernetes, AWS) both trace to source bullet tags.
    expect(result.skillFlags).toEqual([]);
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

  it("re-homes a bullet the model placed under the wrong position", async () => {
    // The model drops a Northwind bullet under the Fabrikam role despite the
    // prompt; sourceId is ground truth, so the pipeline repairs placement.
    const misplaced = structuredClone(goodResume);
    misplaced.work.push({
      org: "Fabrikam Systems",
      positions: [
        {
          role: "Site Reliability Engineer",
          start: "2019-06",
          bullets: [
            {
              text: "Designed SLO dashboards, reducing page volume 60%",
              sourceId: "fb-slo-dashboards",
            },
            {
              text: "Built an internal developer platform on Backstage",
              sourceId: "nw-idp-backstage", // belongs to Northwind
            },
          ],
        },
      ],
    });
    const result = await tailorResume({
      model: mockModel(misplaced),
      source,
      jobDescription: "JD",
    });
    expect(
      result.resume.work[0].positions[0].bullets.map((b) => b.sourceId),
    ).toEqual(["nw-k8s-migration", "nw-cost-cuts", "nw-idp-backstage"]);
    expect(
      result.resume.work[1].positions[0].bullets.map((b) => b.sourceId),
    ).toEqual(["fb-slo-dashboards"]);
    expect(result.provenance).toEqual([]);
  });

  it("flags a misplaced bullet whose true position is not on the resume", async () => {
    const misplaced = structuredClone(goodResume);
    misplaced.work[0].positions[0].bullets.push({
      text: "Designed SLO dashboards, reducing page volume 60%",
      sourceId: "fb-slo-dashboards", // Fabrikam isn't on this resume
    });
    const result = await tailorResume({
      model: mockModel(misplaced),
      source,
      jobDescription: "JD",
    });
    expect(result.provenance).toHaveLength(1);
    expect(result.provenance[0]).toMatchObject({
      section: "work",
      sourceId: "fb-slo-dashboards",
      reason: "misplaced",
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

  it("flags a skill keyword the model invented, without dropping it", async () => {
    const withBadSkill = structuredClone(goodResume);
    withBadSkill.skills.push({ name: "Mobile", keywords: ["Kotlin"] });
    const result = await tailorResume({
      model: mockModel(withBadSkill),
      source,
      jobDescription: "JD",
    });
    expect(result.provenance).toEqual([]);
    expect(result.skillFlags).toHaveLength(1);
    expect(result.skillFlags[0]).toMatchObject({
      groupName: "Mobile",
      keyword: "Kotlin",
    });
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

  it("appends the target-keywords section only when keywords are given", async () => {
    const keywords = {
      jobHash: "deadbeef",
      extractedAt: "2026-07-06T00:00:00.000Z",
      provider: "anthropic",
      model: "claude-opus-5-5",
      hard: [{ keyword: "Kubernetes", variants: ["k8s", "K8S"] }],
      soft: [{ keyword: "mentorship", variants: ["mentored"] }],
    };

    const withKeywords = buildTailoringPrompt({
      source,
      jobDescription: "JD",
      keywords,
    });
    expect(withKeywords).toContain("## Target keywords");
    expect(withKeywords).toContain("Never force an unsupported keyword");
    // Display keywords are listed; variants are matcher-internal and never
    // appear in the section (the keyword lines carry no variant tokens). The
    // source YAML itself mentions "k8s", so assert the lines, not the prompt.
    expect(withKeywords).toContain("Hard keywords: Kubernetes\n");
    expect(withKeywords).toMatch(/^Soft keywords: mentorship$/m);

    const withoutKeywords = buildTailoringPrompt({ source, jobDescription: "JD" });
    expect(withoutKeywords).not.toContain("## Target keywords");
  });

  it("ranks bullets with their matches when keywords are given", () => {
    const prompt = buildTailoringPrompt({
      source: withPriorities({ "nw-k8s-migration": 1 }),
      jobDescription: "JD",
      keywords: rankingKeywords,
    });
    // After the keywords; nw-cost-cuts (p2, two matches) beats the p1 bullet.
    const ranking = prompt.slice(prompt.indexOf("## Bullet ranking"));
    expect(prompt.indexOf("## Target keywords")).toBeLessThan(
      prompt.indexOf("## Bullet ranking"),
    );
    expect(ranking).toContain(
      [
        "Northwind Cloud — Senior Platform Engineer:",
        "1. nw-cost-cuts (priority 2; matches: AWS, FinOps)",
        "2. nw-k8s-migration (priority 1)",
        "3. nw-idp-backstage (priority 2)",
      ].join("\n"),
    );
    // Single-bullet entries have nothing to order.
    expect(ranking).not.toContain("pj-kubelint");
  });

  it("ranks by priority alone, without matches, when there are no keywords", () => {
    const prompt = buildTailoringPrompt({
      source: withPriorities({ "nw-cost-cuts": 1, "nw-k8s-migration": 3 }),
      jobDescription: "JD",
    });
    const ranking = prompt.slice(prompt.indexOf("## Bullet ranking"));
    expect(ranking).toContain(
      [
        "1. nw-cost-cuts (priority 1)",
        "2. nw-idp-backstage (priority 2)",
        "3. nw-k8s-migration (priority 3)",
      ].join("\n"),
    );
    expect(ranking).not.toContain("matches:");
  });

  it("annotates the ranking with topics, only on bullets that have one", () => {
    const marked = withPriorities({ "nw-k8s-migration": 1 });
    for (const { bullet } of sourceBullets(marked)) {
      if (bullet.id === "nw-cost-cuts") bullet.topic = "cloud-costs";
    }
    const prompt = buildTailoringPrompt({
      source: marked,
      jobDescription: "JD",
      keywords: rankingKeywords,
    });
    expect(prompt).toContain(
      [
        "1. nw-cost-cuts (priority 2; topic: cloud-costs; matches: AWS, FinOps)",
        "2. nw-k8s-migration (priority 1)",
      ].join("\n"),
    );
  });

  it("leaves the prompt byte-identical for an unmarked source without keywords", () => {
    expect(buildTailoringPrompt({ source, jobDescription: "JD" })).toBe(
      `## Job description\n\nJD\n\n## Source material (YAML)\n\n${stringify(source)}`,
    );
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

    expect(countOptionals(generationWireSchema)).toBeLessThanOrEqual(24);
  });

  it("keeps grammar-hostile constraint keywords out of the wire schema", () => {
    // Providers grammar-compile constraint keywords; `format: "uri"`, zod's
    // lookahead email `pattern`, and dozens of `minLength` blew past
    // Anthropic's grammar size cap ("The compiled grammar is too large").
    // The wire schema must carry none of them — zod still validates locally.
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
    function collectKeys(node: unknown, keys: Set<string>): void {
      if (node === null || typeof node !== "object") return;
      if (Array.isArray(node)) {
        for (const item of node) collectKeys(item, keys);
        return;
      }
      for (const [key, value] of Object.entries(node)) {
        keys.add(key);
        collectKeys(value, keys);
      }
    }
    const keys = new Set<string>();
    collectKeys(generationWireSchema, keys);
    for (const keyword of banned) expect(keys).not.toContain(keyword);
    // Structure the provider needs must survive the strip.
    expect(keys).toContain("properties");
    expect(keys).toContain("required");
    expect(keys).toContain("additionalProperties");
    const serialized = JSON.stringify(generationWireSchema);
    expect(serialized).toContain('"email"'); // field names untouched
    expect(serialized).toContain('"sourceId"');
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
    // M13: concrete bullet-length numbers, calibrated to template.typ at
    // density 1 (~110 chars per rendered line; re-measured in M28).
    expect(TAILORING_SYSTEM_PROMPT).toContain("110 characters per bullet line");
    expect(TAILORING_SYSTEM_PROMPT).toContain("under 105 characters");
    expect(TAILORING_SYSTEM_PROMPT).toContain("never exceed 210 characters");
    expect(TAILORING_SYSTEM_PROMPT).toContain("15-25 words");
    expect(TAILORING_SYSTEM_PROMPT).toContain("orphan");
    expect(TAILORING_SYSTEM_PROMPT).toContain("action verb");
    // M19: skills sizing/selection guidance.
    expect(TAILORING_SYSTEM_PROMPT).toContain("2-4 skill groups");
    expect(TAILORING_SYSTEM_PROMPT).toContain("8-15 keywords");
    expect(TAILORING_SYSTEM_PROMPT).toContain("Amazon Web Services (AWS)");
    // Layout limits (lockstep with lib/schema/layout.ts).
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "Never include more than 4 bullets in a single position",
    );
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "description\` to one line: under 110 characters",
    );
    // M27: skill group names are reused verbatim from the source.
    expect(TAILORING_SYSTEM_PROMPT).toContain("group names verbatim");
    expect(TAILORING_SYSTEM_PROMPT).toContain('"Backend and Leadership"');
    // M21: bullet/summary acronym guidance mirrors the JD's terminology.
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "Match the job description's terminology",
    );
    // M24: the tag-surfacing carve-out on the "facts must remain" hard rule.
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "name technologies or skills listed in that same bullet's \`skills\` tags",
    );
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "never skills tagged on other bullets",
    );
    // M34: how to use the ranking, and what it must not decide.
    expect(TAILORING_SYSTEM_PROMPT).toContain('"Bullet ranking"');
    expect(TAILORING_SYSTEM_PROMPT).toContain("never decides which entries");
    // M35: one bullet per topic within an entry; across entries, prefer breadth.
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "at most one bullet per topic within an entry",
    );
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "of the same or lower priority, that matches different parts of the job description",
    );
    expect(TAILORING_SYSTEM_PROMPT).toContain(
      "or the \`topic\` guidance below favors another",
    );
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

  it("re-homes a bullet the trim pass moved to the wrong position", async () => {
    const shuffled = structuredClone(trimmed);
    shuffled.work.push({
      org: "Fabrikam Systems",
      positions: [
        {
          role: "Site Reliability Engineer",
          start: "2019-06",
          bullets: [
            {
              text: "Migrated 40+ services to Kubernetes",
              sourceId: "nw-k8s-migration", // belongs to Northwind
            },
          ],
        },
      ],
    });
    shuffled.work[0].positions[0].bullets.shift(); // gone from its true home
    const result = await trimResumeToFit({
      model: mockModel(shuffled),
      resume: longResume,
      source,
      pageCount: 2,
    });
    expect(
      result.resume.work[0].positions[0].bullets.map((b) => b.sourceId),
    ).toEqual(["nw-cost-cuts", "nw-k8s-migration"]);
    expect(result.resume.work[1].positions[0].bullets).toEqual([]);
    expect(result.provenance).toEqual([]);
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
    // M13: line math so the model trims where it reclaims whole lines.
    expect(TRIM_SYSTEM_PROMPT).toContain("110 characters per bullet line");
    expect(TRIM_SYSTEM_PROMPT).toContain("under 105 characters");
    // M19: skills may be trimmed too.
    expect(TRIM_SYSTEM_PROMPT).toContain("Skills may be trimmed");
    expect(TRIM_SYSTEM_PROMPT).toContain("never rename");
    expect(TRIM_SYSTEM_PROMPT).toContain(
      "never keep more than 4 bullets in a single position",
    );
    expect(TRIM_SYSTEM_PROMPT).toContain(
      "description\` to one line: under 110 characters",
    );
    // M35: trimming respects topics too.
    expect(TRIM_SYSTEM_PROMPT).toContain(
      "Never keep two bullets that share a source \`topic\` within one entry",
    );
    // M34: the ranking decides which bullets go first.
    expect(TRIM_SYSTEM_PROMPT).toContain(
      "lowest-ranked bullets first when a Bullet ranking section is present; otherwise weaker bullets first (duty-listing before metric-bearing)",
    );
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

  it("ranks only the bullets present in the current resume", () => {
    const resume = structuredClone(longResume);
    const { bullets } = resume.work[0].positions[0];
    bullets[1] = { text: "Untraceable", sourceId: "not-a-real-id" };
    const prompt = buildTrimPrompt({
      resume,
      source: withPriorities({ "nw-k8s-migration": 1 }),
      keywords: rankingKeywords,
      pageCount: 2,
    });
    expect(prompt.slice(prompt.indexOf("## Bullet ranking"))).toBe(
      [
        "## Bullet ranking",
        "",
        "Best first within each entry:",
        "",
        "Northwind Cloud — Senior Platform Engineer:",
        "1. nw-cost-cuts (priority 2; matches: AWS, FinOps)",
        "2. nw-k8s-migration (priority 1)",
      ].join("\n"),
    );
  });

  it("omits the ranking for an unmarked source without keywords", () => {
    const prompt = buildTrimPrompt({ resume: longResume, source, pageCount: 2 });
    expect(prompt).not.toContain("## Bullet ranking");
  });

  it("omits the job-description section when none is given", () => {
    const prompt = buildTrimPrompt({ resume: longResume, source, pageCount: 2 });
    expect(prompt).not.toContain("## Job description");
  });
});
