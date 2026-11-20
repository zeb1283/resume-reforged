import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { parseResume, type Resume } from "@/lib/schema/resume";
import { renderResume } from "./resume";

function fixture(name: string): Resume {
  const text = readFileSync(
    new URL(`../schema/fixtures/${name}`, import.meta.url),
    "utf8",
  );
  const parsed = parseResume(text);
  if (!parsed.ok) throw new Error(`fixture ${name} is invalid`);
  return parsed.data;
}

const minimalResume = parseResume("basics:\n  name: Avery Chen\n");

describe("renderResume", () => {
  it("renders the sample fixture to a clean one-page PDF", () => {
    const { pdf, pageCount, exceedsOnePage, warnings } = renderResume(
      fixture("resume.sample.yaml"),
    );
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pageCount).toBe(1);
    expect(exceedsOnePage).toBe(false);
    expect(warnings).toEqual([]);
  });

  it("flags the oversized fixture as exceeding one page", () => {
    const { pageCount, exceedsOnePage } = renderResume(
      fixture("resume.oversized.yaml"),
    );
    expect(pageCount).toBeGreaterThan(1);
    expect(exceedsOnePage).toBe(true);
  });

  it("treats meta.style.density = 1 as a no-op", () => {
    // The page-count fixtures only hold if a neutral style changes nothing.
    const sample = fixture("resume.sample.yaml");
    const neutral: Resume = {
      ...sample,
      meta: { ...sample.meta, style: { density: 1 } },
    };
    expect(renderResume(neutral).pageCount).toBe(renderResume(sample).pageCount);
  });

  it("compresses an overflowing resume to one page at a lower density", () => {
    const over = fixture("resume.slightly-over.yaml");
    expect(renderResume(over).exceedsOnePage).toBe(true);
    const fitted: Resume = {
      ...over,
      meta: { ...over.meta, style: { density: 0.95 } },
    };
    expect(renderResume(fitted).exceedsOnePage).toBe(false);
  });

  it("renders M11 additions: summary, stacked positions, project dates", () => {
    const sample = fixture("resume.sample.yaml");
    const resume: Resume = {
      ...sample,
      summary:
        "Platform engineer with seven years across SRE and developer platforms.",
      work: [
        {
          org: "Northwind Cloud",
          location: "Austin, TX",
          // Two roles at one org — exercises the stacked-positions branch.
          positions: [
            sample.work[0].positions[0],
            { ...sample.work[1].positions[0], role: "Platform Engineer" },
          ],
        },
      ],
      projects: sample.projects.map((p) => ({
        ...p,
        start: "2021",
        end: "2024",
      })),
    };
    const { pdf, pageCount, warnings } = renderResume(resume);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pageCount).toBe(1);
    expect(warnings).toEqual([]);
  });

  it("renders a minimal resume (basics only)", () => {
    if (!minimalResume.ok) throw new Error("minimal resume invalid");
    const { pdf, pageCount } = renderResume(minimalResume.data);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pageCount).toBe(1);
  });

  it("renders clearance and citizenship on the contact line", () => {
    const sample = fixture("resume.sample.yaml");
    const resume: Resume = {
      ...sample,
      basics: {
        ...sample.basics,
        clearance: "Active TS/SCI with CI Poly",
        citizenship: "U.S. Citizen",
      },
    };
    const { pdf, pageCount, warnings } = renderResume(resume);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pageCount).toBe(1);
    expect(warnings).toEqual([]);
  });

  it("treats Typst markup in user text as literal data, not code", () => {
    const hostile = `#panic("boom") *bold* @ref <label> \`raw\` $x^2$ ]#let x = 1[`;
    const resume: Resume = {
      basics: {
        name: hostile,
        label: hostile,
        location: hostile,
        clearance: hostile,
        citizenship: hostile,
        links: [],
      },
      education: [],
      summary: hostile,
      work: [
        {
          org: hostile,
          location: hostile,
          positions: [
            {
              role: hostile,
              start: "2020-01",
              bullets: [{ text: hostile, sourceId: "x-1" }],
            },
            {
              role: hostile,
              start: hostile,
              end: hostile,
              bullets: [{ text: hostile }],
            },
          ],
        },
      ],
      projects: [
        {
          name: hostile,
          description: hostile,
          start: hostile,
          end: hostile,
          bullets: [{ text: hostile }],
        },
      ],
      skills: [{ name: hostile, keywords: [hostile] }],
      extras: [{ title: hostile, date: hostile, bullets: [] }],
    };
    // If any field were spliced into Typst source, #panic or the stray
    // bracket would abort compilation. Injection-as-data must succeed.
    const { pdf, warnings } = renderResume(resume);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(warnings).toEqual([]);
  });
});
