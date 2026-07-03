import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseSourceMaterial, sourceMaterialSchema } from "./source";

const sampleText = readFileSync(
  new URL("./fixtures/source.sample.yaml", import.meta.url),
  "utf8",
);

const minimalSource = {
  basics: { name: "Avery Chen" },
};

describe("sourceMaterialSchema", () => {
  it("validates the sample fixture", () => {
    const result = parseSourceMaterial(sampleText);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.basics.name).toBe("Avery Chen");
      expect(result.data.summary).toContain("Platform engineer");
      expect(result.data.work).toHaveLength(2);
      expect(result.data.work[0].positions[0].bullets[0].id).toBe(
        "nw-k8s-migration",
      );
    }
  });

  it("accepts a minimal document and defaults all sections", () => {
    const result = sourceMaterialSchema.safeParse(minimalSource);
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.work).toEqual([]);
      expect(result.data.skills).toEqual([]);
      expect(result.data.basics.links).toEqual([]);
    }
  });

  it("requires an id on every bullet", () => {
    const result = sourceMaterialSchema.safeParse({
      ...minimalSource,
      work: [
        {
          org: "Acme",
          positions: [
            {
              role: "Engineer",
              start: "2020-01",
              bullets: [{ text: "Did things" }],
            },
          ],
        },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual([
        "work",
        0,
        "positions",
        0,
        "bullets",
        0,
        "id",
      ]);
    }
  });

  it("rejects bullet ids that are not lowercase slugs", () => {
    const result = sourceMaterialSchema.safeParse({
      ...minimalSource,
      work: [
        {
          org: "Acme",
          positions: [
            {
              role: "Engineer",
              start: "2020-01",
              bullets: [{ id: "Not A Slug!", text: "Did things" }],
            },
          ],
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("requires at least one position on a work entry", () => {
    const result = sourceMaterialSchema.safeParse({
      ...minimalSource,
      work: [{ org: "Acme", positions: [] }],
    });
    expect(result.success).toBe(false);
  });

  it("rejects duplicate bullet ids across sections", () => {
    const result = sourceMaterialSchema.safeParse({
      ...minimalSource,
      work: [
        {
          org: "Acme",
          positions: [
            {
              role: "Engineer",
              start: "2020-01",
              bullets: [{ id: "dup-id", text: "First" }],
            },
          ],
        },
      ],
      projects: [
        {
          name: "Side project",
          bullets: [{ id: "dup-id", text: "Second" }],
        },
      ],
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const issue = result.error.issues[0];
      expect(issue.message).toContain('duplicate bullet id "dup-id"');
      expect(issue.path).toEqual(["projects", 0, "bullets", 0, "id"]);
    }
  });

  it("rejects unknown keys (typo protection)", () => {
    const result = sourceMaterialSchema.safeParse({
      ...minimalSource,
      werk: [],
    });
    expect(result.success).toBe(false);
  });

  it("rejects invalid link URLs and emails", () => {
    const result = sourceMaterialSchema.safeParse({
      basics: {
        name: "Avery Chen",
        email: "not-an-email",
        links: [{ label: "GitHub", url: "not a url" }],
      },
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      const paths = result.error.issues.map((issue) => issue.path.join("."));
      expect(paths).toContain("basics.email");
      expect(paths).toContain("basics.links.0.url");
    }
  });
});
