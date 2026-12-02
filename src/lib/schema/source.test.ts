import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stringify } from "yaml";
import {
  bulletPriority,
  parseSourceMaterial,
  sourceBullets,
  sourceMaterialSchema,
} from "./source";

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

describe("bullet priority and topic", () => {
  function parseBullet(fields: Record<string, unknown>) {
    return sourceMaterialSchema.safeParse({
      ...minimalSource,
      projects: [
        { name: "Sidecar", bullets: [{ id: "p-1", text: "Built it", ...fields }] },
      ],
    });
  }

  it.each([1, 2, 3])("accepts priority %s", (priority) => {
    const result = parseBullet({ priority });
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(bulletPriority(result.data.projects[0].bullets[0])).toBe(priority);
  });

  it.each([0, 4, 1.5, "high"])("rejects priority %s", (priority) => {
    const result = parseBullet({ priority });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(result.error.issues[0].path).toEqual([
      "projects",
      0,
      "bullets",
      0,
      "priority",
    ]);
  });

  it("treats an unset priority as 2 without injecting the key", () => {
    const result = parseBullet({});
    expect(result.success).toBe(true);
    if (!result.success) return;
    const bullet = result.data.projects[0].bullets[0];
    expect(bulletPriority(bullet)).toBe(2);
    expect(Object.keys(bullet)).toEqual(["id", "text", "skills"]);
  });

  it("accepts a slug topic", () => {
    expect(parseBullet({ topic: "k8s-migration" }).success).toBe(true);
  });

  it.each(["K8s Migration", "-x", ""])("rejects topic %j", (topic) => {
    expect(parseBullet({ topic }).success).toBe(false);
  });

  it("round-trips a source with neither field byte-identically", () => {
    const first = parseSourceMaterial(sampleText);
    if (!first.ok) throw new Error("sample fixture must parse");
    const text = stringify(first.data);
    expect(text).not.toMatch(/^\s*(- )?(priority|topic):/m);
    const second = parseSourceMaterial(text);
    if (!second.ok) throw new Error("re-stringified source must parse");
    expect(stringify(second.data)).toBe(text);
  });
});

describe("sourceBullets", () => {
  const result = parseSourceMaterial(sampleText);
  if (!result.ok) throw new Error("sample fixture must parse");
  const visits = sourceBullets(result.data);

  it("visits every bullet in document order (work → projects → extras)", () => {
    expect(visits.map((v) => v.bullet.id)).toEqual([
      "nw-k8s-migration",
      "nw-idp-backstage",
      "nw-cost-cuts",
      "fb-slo-dashboards",
      "fb-failover-drills",
      "fb-terraform-modules",
      "pj-kubelint",
      "ex-kubecon-talk",
    ]);
  });

  it("gives work bullets a positions path, container facts, and an Org — Role label", () => {
    const visit = visits.find((v) => v.bullet.id === "fb-slo-dashboards")!;
    expect(visit.section).toBe("work");
    expect(visit.path).toEqual(["work", 1, "positions", 0, "bullets", 0]);
    expect(visit.container).toEqual({
      section: "work",
      org: "Fabrikam Systems",
      role: "Site Reliability Engineer",
    });
    expect(visit.label).toBe("Fabrikam Systems — Site Reliability Engineer");
  });

  it("gives project and extra bullets their entry path and heading", () => {
    const project = visits.find((v) => v.bullet.id === "pj-kubelint")!;
    expect(project.path).toEqual(["projects", 0, "bullets", 0]);
    expect(project.container).toEqual({ section: "projects", name: "kubelint" });
    expect(project.label).toBe("kubelint");
    const extra = visits.find((v) => v.bullet.id === "ex-kubecon-talk")!;
    expect(extra.path).toEqual(["extras", 0, "bullets", 0]);
    expect(extra.label).toBe("Speaker, KubeCon NA 2024");
  });
});
