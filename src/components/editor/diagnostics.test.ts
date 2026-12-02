import { describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ProvenanceFlag,
  SkillProvenanceFlag,
} from "@/lib/llm/provenance";
import { resumeSchema } from "@/lib/schema/resume";
import { sourceMaterialSchema } from "@/lib/schema/source";
import { sourceLintFlags } from "@/lib/schema/source-lint";
import { topicDuplicateFlags } from "@/lib/schema/topic-dupes";
import { parseYaml } from "@/lib/schema/yaml";
import {
  formatPath,
  issuesToDiagnostics,
  provenanceDiagnostics,
  skillProvenanceDiagnostics,
  sourceLintDiagnostics,
  topicDiagnostics,
} from "./diagnostics";

describe("issuesToDiagnostics", () => {
  it("maps a ranged issue to an error diagnostic at that range", () => {
    const diagnostics = issuesToDiagnostics(
      [{ message: "boom", range: [3, 7] }],
      20,
    );
    expect(diagnostics).toEqual([
      { from: 3, to: 7, severity: "error", message: "boom" },
    ]);
  });

  it("prefixes the message with the issue path", () => {
    const diagnostics = issuesToDiagnostics(
      [
        {
          message: "expected string",
          path: ["work", 0, "bullets", 2, "id"],
          range: [5, 9],
        },
      ],
      20,
    );
    expect(diagnostics[0].message).toBe(
      "work[0].bullets[2].id: expected string",
    );
  });

  it("falls back to a point at the document start when range is absent", () => {
    const diagnostics = issuesToDiagnostics([{ message: "boom" }], 20);
    expect(diagnostics[0]).toMatchObject({ from: 0, to: 0 });
  });

  it("clamps ranges to the document length", () => {
    // Unclosed-collection syntax errors point at end-of-input: range[0] can
    // equal text.length, and yaml's pos can run one past it.
    const diagnostics = issuesToDiagnostics(
      [{ message: "unclosed", range: [10, 11] }],
      10,
    );
    expect(diagnostics[0]).toMatchObject({ from: 10, to: 10 });
  });

  it("stays in bounds for a real unclosed-collection parse error", () => {
    const text = "basics: {name: [";
    const result = parseYaml(text, sourceMaterialSchema);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    for (const diagnostic of issuesToDiagnostics(result.issues, text.length)) {
      expect(diagnostic.from).toBeGreaterThanOrEqual(0);
      expect(diagnostic.to).toBeLessThanOrEqual(text.length);
      expect(diagnostic.from).toBeLessThanOrEqual(diagnostic.to);
    }
  });

  it("produces positioned diagnostics for schema violations", () => {
    const text = "basics:\n  name: Jane Doe\n  email: not-an-email\n";
    const result = parseYaml(text, sourceMaterialSchema);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const diagnostics = issuesToDiagnostics(result.issues, text.length);
    const emailDiagnostic = diagnostics.find((d) =>
      d.message.startsWith("basics.email:"),
    );
    expect(emailDiagnostic).toBeDefined();
    // The range covers the offending value, not the start of the document.
    expect(emailDiagnostic!.from).toBe(text.indexOf("not-an-email"));
  });

  it("returns no diagnostics for a valid document", () => {
    const text = "value: ok\n";
    const result = parseYaml(text, z.strictObject({ value: z.string() }));
    expect(result.ok).toBe(true);
  });
});

describe("provenanceDiagnostics", () => {
  const resumeText = [
    "basics:",
    "  name: Jane Doe",
    "work:",
    "  - org: Acme",
    "    positions:",
    "      - role: Engineer",
    '        start: "2020"',
    "        bullets:",
    "          - text: Shipped the widget pipeline",
    "          - text: Invented something",
    "            sourceId: w-99",
    "projects:",
    "  - name: Sidecar",
    "    bullets:",
    "      - text: Built a sidecar",
    "        sourceId: p-1",
    "",
  ].join("\n");

  function parsedDoc() {
    const result = parseYaml(resumeText, resumeSchema);
    expect(result.ok).toBe(true);
    return result.doc;
  }

  it("puts a warning on the flagged work bullet's lines", () => {
    const flag: ProvenanceFlag = {
      section: "work",
      entryIndex: 0,
      positionIndex: 0,
      entryLabel: "Acme — Engineer",
      bulletIndex: 0,
      text: "Shipped the widget pipeline",
      reason: "missing-source-id",
    };
    const [diagnostic] = provenanceDiagnostics(
      [flag],
      parsedDoc(),
      resumeText.length,
    );
    expect(diagnostic.severity).toBe("warning");
    expect(diagnostic.from).toBe(
      resumeText.indexOf("text: Shipped the widget pipeline"),
    );
    expect(diagnostic.message).toContain("no sourceId");
  });

  it("covers the whole bullet map and names the sourceId", () => {
    const flag: ProvenanceFlag = {
      section: "work",
      entryIndex: 0,
      positionIndex: 0,
      entryLabel: "Acme — Engineer",
      bulletIndex: 1,
      text: "Invented something",
      sourceId: "w-99",
      reason: "unknown-source-id",
    };
    const [diagnostic] = provenanceDiagnostics(
      [flag],
      parsedDoc(),
      resumeText.length,
    );
    expect(diagnostic.from).toBe(resumeText.indexOf("text: Invented something"));
    // The range spans through the bullet's sourceId line, not just `text`.
    expect(diagnostic.to).toBeGreaterThan(resumeText.indexOf("sourceId: w-99"));
    expect(diagnostic.message).toContain("w-99");
    expect(diagnostic.message).toContain("not found");
  });

  it("locates bullets in sections without positions", () => {
    const flag: ProvenanceFlag = {
      section: "projects",
      entryIndex: 0,
      entryLabel: "Sidecar",
      bulletIndex: 0,
      text: "Built a sidecar",
      sourceId: "p-1",
      reason: "misplaced",
    };
    const [diagnostic] = provenanceDiagnostics(
      [flag],
      parsedDoc(),
      resumeText.length,
    );
    expect(diagnostic.from).toBe(resumeText.indexOf("text: Built a sidecar"));
    expect(diagnostic.message).toContain("different position or entry");
  });

  it("returns nothing when there are no flags", () => {
    expect(provenanceDiagnostics([], parsedDoc(), resumeText.length)).toEqual(
      [],
    );
  });
});

describe("skillProvenanceDiagnostics", () => {
  const resumeText = [
    "basics:",
    "  name: Jane Doe",
    "skills:",
    "  - name: Languages",
    "    keywords: [Go, Kotlin]",
    "",
  ].join("\n");

  function parsedDoc() {
    const result = parseYaml(resumeText, resumeSchema);
    expect(result.ok).toBe(true);
    return result.doc;
  }

  it("puts a warning on the flagged keyword and names it", () => {
    const flag: SkillProvenanceFlag = {
      groupIndex: 0,
      groupName: "Languages",
      keywordIndex: 1,
      keyword: "Kotlin",
    };
    const [diagnostic] = skillProvenanceDiagnostics(
      [flag],
      parsedDoc(),
      resumeText.length,
    );
    expect(diagnostic.severity).toBe("warning");
    expect(diagnostic.from).toBe(resumeText.indexOf("Kotlin"));
    expect(diagnostic.message).toContain("Kotlin");
    expect(diagnostic.message).toContain(
      "not found in your source skills or bullet tags",
    );
  });

  it("returns nothing when there are no flags", () => {
    expect(
      skillProvenanceDiagnostics([], parsedDoc(), resumeText.length),
    ).toEqual([]);
  });
});

describe("sourceLintDiagnostics", () => {
  it("puts a warning on the single-use topic's value", () => {
    const text = [
      "basics:",
      "  name: Jane Doe",
      "projects:",
      "  - name: Sidecar",
      "    bullets:",
      "      - id: p-1",
      "        text: Built a sidecar",
      "        topic: lonely-topic",
      "",
    ].join("\n");
    const result = parseYaml(text, sourceMaterialSchema);
    if (!result.ok) throw new Error("test source must parse");
    const diagnostics = sourceLintDiagnostics(
      sourceLintFlags(result.data),
      result.doc,
      text.length,
    );
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0].severity).toBe("warning");
    expect(text.slice(diagnostics[0].from, diagnostics[0].to)).toBe(
      "lonely-topic",
    );
  });
});

describe("topicDiagnostics", () => {
  const source = sourceMaterialSchema.parse({
    basics: { name: "Jane Doe" },
    projects: [
      {
        name: "Sidecar",
        bullets: [
          { id: "p-1", text: "Sped it up", topic: "perf" },
          { id: "p-2", text: "Made it fast", topic: "perf" },
        ],
      },
    ],
  });
  const first = [
    "basics:",
    "  name: Jane Doe",
    "projects:",
    "  - name: Sidecar",
    "    bullets:",
    "      - text: Sped it up",
    "        sourceId: p-1",
    "",
  ].join("\n");
  const both = `${first}      - text: Made it fast\n        sourceId: p-2\n`;

  function lint(text: string) {
    const result = parseYaml(text, resumeSchema);
    if (!result.ok) throw new Error("test resume must parse");
    return topicDiagnostics(
      topicDuplicateFlags(result.data, source),
      result.doc,
      text.length,
    );
  }

  it("puts a warning on the duplicate bullet and names the earlier one", () => {
    const diagnostics = lint(both);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]).toMatchObject({
      from: both.indexOf("text: Made it fast"),
      severity: "warning",
      message: 'Covers the same topic "perf" as bullet "p-1" — keep one.',
    });
  });

  it("clears once the duplicate is removed", () => {
    expect(lint(first)).toEqual([]);
  });
});

describe("formatPath", () => {
  it("joins keys with dots and indexes with brackets", () => {
    expect(formatPath(["work", 0, "bullets", 12, "id"])).toBe(
      "work[0].bullets[12].id",
    );
    expect(formatPath(["basics"])).toBe("basics");
    expect(formatPath([0, "name"])).toBe("[0].name");
  });
});
