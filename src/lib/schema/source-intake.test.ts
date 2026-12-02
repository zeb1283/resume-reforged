import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSourceMaterial } from "./source";
import {
  appendSourceBullets,
  draftBulletSchema,
  freshBulletId,
  intakeTargetLabel,
  listIntakeContainers,
  listSourceTopics,
  type IntakeTarget,
} from "./source-intake";

const fixtureText = readFileSync(
  new URL("./fixtures/source.sample.yaml", import.meta.url),
  "utf8",
);
const fixtureResult = parseSourceMaterial(fixtureText);
if (!fixtureResult.ok) throw new Error("fixture source must parse");
const fixture = fixtureResult.data;

const northwindTarget: IntakeTarget = {
  section: "work",
  workIndex: 0,
  positionIndex: 0,
  org: "Northwind Cloud",
  role: "Senior Platform Engineer",
};

describe("listIntakeContainers", () => {
  it("lists every work position, project, and extra in document order", () => {
    const containers = listIntakeContainers(fixture);
    expect(containers.map((c) => intakeTargetLabel(c.target))).toEqual([
      "Northwind Cloud — Senior Platform Engineer",
      "Fabrikam Systems — Site Reliability Engineer",
      "kubelint",
      "Speaker, KubeCon NA 2024",
    ]);
  });

  it("marks only end-less work positions as current", () => {
    const containers = listIntakeContainers(fixture);
    expect(containers.map((c) => c.current)).toEqual([
      true, // Northwind: no end date
      false, // Fabrikam: ended 2022-02
      false, // projects are never "current"
      false, // extras are never "current"
    ]);
  });
});

describe("draftBulletSchema", () => {
  const base = { text: "x", skills: [] };

  it.each([{}, { priority: 1 }, { priority: 3, topic: "k8s-migration" }])(
    "accepts %j",
    (fields) => {
      expect(draftBulletSchema.safeParse({ ...base, ...fields }).success).toBe(
        true,
      );
    },
  );

  it.each([{ priority: 4 }, { priority: "1" }, { topic: "Not A Slug" }, { topic: "" }])(
    "rejects %j",
    (fields) => {
      expect(draftBulletSchema.safeParse({ ...base, ...fields }).success).toBe(
        false,
      );
    },
  );
});

describe("priority and topic on append", () => {
  const withTopic = fixtureText.replace(
    "- id: nw-k8s-migration\n",
    "- id: nw-k8s-migration\n            topic: k8s-migration\n",
  );

  /** Append one bullet and return it re-parsed (neither field has a zod default). */
  function append(fields: { priority?: 1 | 2 | 3; topic?: string }) {
    const result = appendSourceBullets(withTopic, northwindTarget, [
      { text: "Did a thing", skills: [], ...fields },
    ]);
    if (!result.ok) throw new Error(result.error);
    const parsed = parseSourceMaterial(result.text);
    if (!parsed.ok) throw new Error("appended source must parse");
    return parsed.data.work[0].positions[0].bullets[3];
  }

  it("lists each topic once, glossed by its first bullet", () => {
    const shared = withTopic.replace(
      "- id: nw-cost-cuts\n",
      "- id: nw-cost-cuts\n            topic: k8s-migration\n",
    );
    const parsed = parseSourceMaterial(shared);
    if (!parsed.ok) throw new Error("must parse");
    expect(listSourceTopics(parsed.data)).toEqual([
      {
        topic: "k8s-migration",
        example: parsed.data.work[0].positions[0].bullets[0].text,
      },
    ]);
    expect(listSourceTopics(fixture)).toEqual([]);
  });

  it.each([1, 3] as const)("writes priority %s and an existing topic", (priority) => {
    expect(append({ priority, topic: "k8s-migration" })).toEqual({
      id: "did-a-thing",
      text: "Did a thing",
      skills: [],
      priority,
      topic: "k8s-migration",
    });
  });

  it("never writes the default priority", () => {
    expect(append({ priority: 2 })).not.toHaveProperty("priority");
    expect(append({})).not.toHaveProperty("priority");
  });

  it("silently drops a topic the document no longer has", () => {
    expect(append({ topic: "gone" })).not.toHaveProperty("topic");
  });
});

describe("freshBulletId", () => {
  it("slugs the first words of the bullet text", () => {
    expect(freshBulletId("Migrated 40+ services to Kubernetes", new Set())).toBe(
      "migrated-40-services-to",
    );
  });

  it("numbers past collisions with existing ids", () => {
    const used = new Set(["migrated-40-services-to", "migrated-40-services-to-2"]);
    expect(freshBulletId("Migrated 40+ services to Kubernetes", used)).toBe(
      "migrated-40-services-to-3",
    );
  });

  it("falls back to a valid slug for symbol-only text", () => {
    expect(freshBulletId("!!! ???", new Set())).toBe("bullet");
  });

  it("always satisfies the source schema's id shape", () => {
    for (const text of ["  Étude — 100% café  ", "a", "9 lives", "---"]) {
      expect(freshBulletId(text, new Set())).toMatch(/^[a-z0-9][a-z0-9-]*$/);
    }
  });
});

describe("appendSourceBullets", () => {
  it("appends to a work position with fresh ids and the document revalidates", () => {
    const result = appendSourceBullets(fixtureText, northwindTarget, [
      { text: "Migrated CI runners to spot instances", skills: ["AWS"] },
      { text: "Wrote the on-call runbook", skills: [] },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const reparsed = parseSourceMaterial(result.text);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    const bullets = reparsed.data.work[0].positions[0].bullets;
    expect(bullets).toHaveLength(5);
    expect(bullets[3]).toEqual({
      id: "migrated-ci-runners-to",
      text: "Migrated CI runners to spot instances",
      skills: ["AWS"],
    });
    // No skills key drafted → schema default fills in [].
    expect(bullets[4]).toEqual({
      id: "wrote-the-on-call",
      text: "Wrote the on-call runbook",
      skills: [],
    });
    // The empty-skills bullet must not carry a skills key in the YAML itself.
    expect(result.text).not.toContain("wrote-the-on-call\n    skills");
  });

  it("preserves comments and ordering elsewhere in the document", () => {
    const result = appendSourceBullets(fixtureText, northwindTarget, [
      { text: "Did a thing", skills: [] },
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.text).toContain("# Sample source material fixture");
    expect(result.text).toContain(
      "# Raw summary material — the LLM rewrites this per job",
    );
    // Sections after work are untouched.
    expect(result.text.indexOf("projects:")).toBeGreaterThan(
      result.text.indexOf("did-a-thing"),
    );
  });

  it("avoids colliding with ids anywhere in the document", () => {
    const first = appendSourceBullets(fixtureText, northwindTarget, [
      { text: "Did a thing", skills: [] },
    ]);
    if (!first.ok) throw new Error("first append must succeed");
    // Same text into a *different* container: the id must dedupe globally
    // (the schema's superRefine rejects duplicate ids document-wide).
    const second = appendSourceBullets(
      first.text,
      { section: "projects", index: 0, name: "kubelint" },
      [{ text: "Did a thing", skills: [] }],
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    const reparsed = parseSourceMaterial(second.text);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.data.projects[0].bullets.at(-1)?.id).toBe("did-a-thing-2");
  });

  it("appends to projects and extras containers", () => {
    const toExtra = appendSourceBullets(
      fixtureText,
      { section: "extras", index: 0, title: "Speaker, KubeCon NA 2024" },
      [{ text: "Published the slide deck", skills: [] }],
    );
    expect(toExtra.ok).toBe(true);
    if (!toExtra.ok) return;
    const reparsed = parseSourceMaterial(toExtra.text);
    if (!reparsed.ok) throw new Error("must reparse");
    expect(reparsed.data.extras[0].bullets).toHaveLength(2);
  });

  it("materializes the bullets list when the container has none", () => {
    const bulletless = [
      "basics:",
      "  name: A",
      "  email: a@example.com",
      "work:",
      "  - org: Acme",
      "    positions:",
      "      - role: Engineer",
      "        start: 2024-01",
      "",
    ].join("\n");
    const result = appendSourceBullets(
      bulletless,
      {
        section: "work",
        workIndex: 0,
        positionIndex: 0,
        org: "Acme",
        role: "Engineer",
      },
      [{ text: "Shipped the widget", skills: ["Go"] }],
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const reparsed = parseSourceMaterial(result.text);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.data.work[0].positions[0].bullets[0]).toEqual({
      id: "shipped-the-widget",
      text: "Shipped the widget",
      skills: ["Go"],
    });
  });

  it("rejects when the target no longer matches the document", () => {
    for (const target of [
      { ...northwindTarget, role: "Staff Engineer" }, // heading changed
      { ...northwindTarget, workIndex: 5 }, // index out of range
      { section: "projects", index: 0, name: "renamed" } as IntakeTarget,
    ]) {
      const result = appendSourceBullets(fixtureText, target, [
        { text: "x", skills: [] },
      ]);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/no longer matches/);
    }
  });

  it("rejects invalid source text and empty bullet lists", () => {
    const invalid = appendSourceBullets("work: nope", northwindTarget, [
      { text: "x", skills: [] },
    ]);
    expect(invalid.ok).toBe(false);

    const empty = appendSourceBullets(fixtureText, northwindTarget, [
      { text: "   ", skills: [] },
    ]);
    expect(empty.ok).toBe(false);
  });
});
