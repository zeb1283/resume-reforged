import { readFileSync } from "node:fs";
import type { z } from "zod";
import { describe, expect, it } from "vitest";
import {
  classifyDateFormat,
  dateConsistencyFlags,
  type DateFormatClass,
} from "./dates";
import { parseResume, resumeSchema, type Resume } from "./resume";

const sampleText = readFileSync(
  new URL("./fixtures/resume.sample.yaml", import.meta.url),
  "utf8",
);
const sample = parseResume(sampleText);
if (!sample.ok) throw new Error("resume.sample.yaml must parse for these tests");

/** Build a minimal valid resume, overriding sections for a test. */
function makeResume(overrides: Partial<z.input<typeof resumeSchema>>): Resume {
  return resumeSchema.parse({
    basics: { name: "Test Person" },
    ...overrides,
  });
}

describe("classifyDateFormat", () => {
  const cases: [string, DateFormatClass][] = [
    ["2022-03", "ym"],
    ["2022-3", "ym"],
    ["2019", "year"],
    ["Jan 2023", "month-name"],
    ["January 2023", "month-name"],
    ["Sept 2023", "month-name"],
    ["Jan. 2023", "month-name"],
    ["Summer 2021", "other"],
    ["Q1 2023", "other"],
    ["Present", "other"],
    ["03/2022", "other"],
  ];
  for (const [value, cls] of cases) {
    it(`classifies "${value}" as ${cls}`, () => {
      expect(classifyDateFormat(value)).toBe(cls);
    });
  }

  it("trims surrounding whitespace before classifying", () => {
    expect(classifyDateFormat("  2019  ")).toBe("year");
  });
});

describe("dateConsistencyFlags", () => {
  it("leaves the sample fixture flag-free (per-section scoping)", () => {
    // Work is all YYYY-MM; education is all YYYY. Cross-section mixing is fine.
    expect(dateConsistencyFlags(sample.data)).toEqual([]);
  });

  it("flags the minority format within the work section", () => {
    const resume = makeResume({
      work: [
        {
          org: "Alpha",
          positions: [{ role: "Engineer", start: "2022-03", end: "2023-01" }],
        },
        {
          org: "Beta",
          positions: [{ role: "Engineer", start: "2020", end: "2021" }],
        },
      ],
    });
    const flags = dateConsistencyFlags(resume);
    // The two "ym" dates dominate; both "year" dates get flagged.
    expect(flags.map((f) => f.path)).toEqual([
      ["work", 1, "positions", 0, "start"],
      ["work", 1, "positions", 0, "end"],
    ]);
    expect(flags[0].message).toContain("different format");
  });

  it("does NOT flag consistent-but-different formats across sections", () => {
    const resume = makeResume({
      work: [
        {
          org: "Alpha",
          positions: [{ role: "Engineer", start: "2022-03" }],
        },
      ],
      education: [{ school: "State U", start: "2015", end: "2019" }],
      extras: [{ title: "Talk", date: "2024" }],
    });
    expect(dateConsistencyFlags(resume)).toEqual([]);
  });

  it("flags within education and extras independently", () => {
    const resume = makeResume({
      education: [
        { school: "A", start: "2015", end: "2019" },
        { school: "B", start: "Jan 2020", end: "May 2022" },
      ],
      extras: [
        { title: "One", date: "2024" },
        { title: "Two", date: "2023" },
        { title: "Three", date: "Summer 2022" },
      ],
    });
    const flags = dateConsistencyFlags(resume);
    // Education: two "year" dominate, two "month-name" flagged.
    // Extras: two "year" dominate, one "other" flagged.
    expect(flags.map((f) => f.path)).toEqual([
      ["education", 1, "start"],
      ["education", 1, "end"],
      ["extras", 2, "date"],
    ]);
  });

  it("ignores empty and whitespace-only dates", () => {
    const resume = makeResume({
      work: [
        {
          org: "Alpha",
          positions: [
            { role: "Engineer", start: "2022-03" },
            { role: "Manager", start: "2023-01" },
          ],
        },
      ],
    });
    // Only one class present after skipping the absent `end` fields.
    expect(dateConsistencyFlags(resume)).toEqual([]);
  });

  it("does not flag a section with a single date", () => {
    const resume = makeResume({
      extras: [{ title: "Talk", date: "Summer 2021" }],
    });
    expect(dateConsistencyFlags(resume)).toEqual([]);
  });
});
