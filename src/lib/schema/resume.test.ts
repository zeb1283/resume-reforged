import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseResume, resumeSchema, setResumeDensity } from "./resume";

const fixture = (name: string) =>
  readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");

describe("resumeSchema", () => {
  it("validates the sample fixture", () => {
    const result = parseResume(fixture("resume.sample.yaml"));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.meta?.group).toBe("platform-engineer");
      expect(result.data.work[0].positions[0].bullets[0].sourceId).toBe(
        "nw-k8s-migration",
      );
      // Every bullet in the sample is traceable to source material.
      // (Education carries no bullets — it holds factual string lists.)
      const allBullets = [
        ...result.data.work.flatMap((entry) => entry.positions),
        ...result.data.projects,
        ...result.data.extras,
      ].flatMap((entry) => entry.bullets);
      expect(allBullets.length).toBeGreaterThan(0);
      expect(allBullets.every((bullet) => bullet.sourceId)).toBe(true);
    }
  });

  it("validates the oversized fixture", () => {
    const result = parseResume(fixture("resume.oversized.yaml"));
    expect(result.ok).toBe(true);
    if (result.ok) {
      // Sanity-check that it really is oversized relative to the sample.
      expect(result.data.work.length).toBeGreaterThanOrEqual(4);
      const bulletCount = result.data.work
        .flatMap((w) => w.positions)
        .flatMap((p) => p.bullets).length;
      expect(bulletCount).toBeGreaterThanOrEqual(15);
    }
  });

  it("allows bullets without a sourceId (flagged later, not invalid)", () => {
    const result = resumeSchema.safeParse({
      basics: { name: "Avery Chen" },
      work: [
        {
          org: "Acme",
          positions: [
            {
              role: "Engineer",
              start: "2020-01",
              bullets: [{ text: "Hand-written bullet" }],
            },
          ],
        },
      ],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(
        result.data.work[0].positions[0].bullets[0].sourceId,
      ).toBeUndefined();
    }
  });

  it("accepts a tailored summary and project dates", () => {
    const result = resumeSchema.safeParse({
      basics: { name: "Avery Chen" },
      summary: "Platform engineer focused on developer experience.",
      projects: [{ name: "kubelint", start: "2023", end: "2024" }],
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.summary).toContain("Platform engineer");
      expect(result.data.projects[0].start).toBe("2023");
    }
  });

  it("accepts a document without a meta block", () => {
    const result = resumeSchema.safeParse({ basics: { name: "Avery Chen" } });
    expect(result.success).toBe(true);
  });

  it("accepts optional basics.clearance and basics.citizenship", () => {
    const result = resumeSchema.safeParse({
      basics: {
        name: "Avery Chen",
        clearance: "Active TS/SCI",
        citizenship: "U.S. Citizen",
      },
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.basics.clearance).toBe("Active TS/SCI");
      expect(result.data.basics.citizenship).toBe("U.S. Citizen");
    }
  });

  it("rejects empty basics.clearance / basics.citizenship", () => {
    for (const key of ["clearance", "citizenship"]) {
      const result = resumeSchema.safeParse({
        basics: { name: "Avery Chen", [key]: "" },
      });
      expect(result.success).toBe(false);
    }
  });

  it("requires basics.name", () => {
    const result = resumeSchema.safeParse({ basics: {} });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues[0].path).toEqual(["basics", "name"]);
    }
  });

  it("rejects source-style bullets carrying an id key", () => {
    const result = resumeSchema.safeParse({
      basics: { name: "Avery Chen" },
      work: [
        {
          org: "Acme",
          positions: [
            {
              role: "Engineer",
              start: "2020-01",
              bullets: [{ id: "some-id", text: "Bullet" }],
            },
          ],
        },
      ],
    });
    expect(result.success).toBe(false);
  });

  it("accepts a meta.style.density within bounds and rejects out-of-range", () => {
    const ok = resumeSchema.safeParse({
      basics: { name: "Avery Chen" },
      meta: { style: { density: 0.9 } },
    });
    expect(ok.success).toBe(true);
    if (ok.success) expect(ok.data.meta?.style?.density).toBe(0.9);

    expect(
      resumeSchema.safeParse({
        basics: { name: "Avery Chen" },
        meta: { style: { density: 0.5 } },
      }).success,
    ).toBe(false);
  });

  it("reports YAML-level positions through parseResume", () => {
    const text = "basics:\n  name: 123\n";
    const result = parseResume(text);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const [issue] = result.issues;
      expect(issue.path).toEqual(["basics", "name"]);
      const [start, end] = issue.range!;
      expect(text.slice(start, end)).toBe("123");
    }
  });
});

describe("setResumeDensity", () => {
  it("creates meta.style.density and preserves comments", () => {
    const text = "# my resume\nbasics:\n  name: Avery Chen\n";
    const next = setResumeDensity(text, 0.925);
    expect(next).toContain("# my resume");
    const parsed = parseResume(next);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(parsed.data.meta?.style?.density).toBe(0.925);
  });

  it("updates an existing density and rounds float noise away", () => {
    const text =
      "basics:\n  name: Avery Chen\nmeta:\n  group: pe\n  style:\n    density: 0.95\n";
    const next = setResumeDensity(text, 0.8999999999);
    const parsed = parseResume(next);
    if (!parsed.ok) throw new Error("invalid");
    expect(parsed.data.meta?.style?.density).toBe(0.9);
    // Sibling meta keys are untouched.
    expect(parsed.data.meta?.group).toBe("pe");
  });
});
