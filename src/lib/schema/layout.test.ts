import { readFileSync } from "node:fs";
import type { z } from "zod";
import { describe, expect, it } from "vitest";
import {
  layoutFlags,
  MAX_BULLET_CHARS,
  MAX_BULLETS_PER_POSITION,
  MAX_PROJECT_DESCRIPTION_CHARS,
} from "./layout";
import { parseResume, resumeSchema, type Resume } from "./resume";

function makeResume(overrides: Partial<z.input<typeof resumeSchema>>): Resume {
  return resumeSchema.parse({ basics: { name: "Test Person" }, ...overrides });
}

const bullets = (n: number, len = 40) =>
  Array.from({ length: n }, (_, i) => ({
    text: "x".repeat(len),
    sourceId: `b${i}`,
  }));

describe("layoutFlags", () => {
  it("leaves the rendered sample fixture flag-free", () => {
    const sample = parseResume(
      readFileSync(
        new URL("./fixtures/resume.sample.yaml", import.meta.url),
        "utf8",
      ),
    );
    if (!sample.ok) throw new Error("sample must parse");
    expect(layoutFlags(sample.data)).toEqual([]);
  });

  it("allows exactly the limits", () => {
    const resume = makeResume({
      work: [
        {
          org: "Acme",
          positions: [
            {
              role: "Engineer",
              start: "2020",
              bullets: bullets(MAX_BULLETS_PER_POSITION, MAX_BULLET_CHARS),
            },
          ],
        },
      ],
      projects: [
        {
          name: "tool",
          description: "d".repeat(MAX_PROJECT_DESCRIPTION_CHARS),
          bullets: bullets(1, MAX_BULLET_CHARS),
        },
      ],
    });
    expect(layoutFlags(resume)).toEqual([]);
  });

  it("flags each bullet past the 4th, per position (not per org)", () => {
    const resume = makeResume({
      work: [
        {
          org: "Acme",
          positions: [
            { role: "Senior", start: "2022", bullets: bullets(4) },
            { role: "Junior", start: "2020", bullets: bullets(6) },
          ],
        },
      ],
    });
    const flags = layoutFlags(resume);
    expect(flags.map((f) => f.path)).toEqual([
      ["work", 0, "positions", 1, "bullets", 4],
      ["work", 0, "positions", 1, "bullets", 5],
    ]);
    expect(flags[0].message).toContain("6 bullets");
  });

  it("flags over-long bullets in work, projects, and extras", () => {
    const long = MAX_BULLET_CHARS + 1;
    const resume = makeResume({
      work: [
        { org: "Acme", positions: [{ role: "R", start: "2020", bullets: bullets(2, long) }] },
      ],
      projects: [{ name: "p", bullets: bullets(1, long) }],
      extras: [{ title: "x", bullets: bullets(1, long) }],
    });
    expect(layoutFlags(resume).map((f) => f.path)).toEqual([
      ["work", 0, "positions", 0, "bullets", 0, "text"],
      ["work", 0, "positions", 0, "bullets", 1, "text"],
      ["projects", 0, "bullets", 0, "text"],
      ["extras", 0, "bullets", 0, "text"],
    ]);
  });

  it("flags a project description longer than one line", () => {
    const resume = makeResume({
      projects: [
        { name: "p", description: "d".repeat(MAX_PROJECT_DESCRIPTION_CHARS + 1) },
      ],
    });
    const flags = layoutFlags(resume);
    expect(flags.map((f) => f.path)).toEqual([["projects", 0, "description"]]);
    expect(flags[0].message).toContain("one line");
  });
});
