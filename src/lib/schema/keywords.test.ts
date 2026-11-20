import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  hashText,
  matchKeywords,
  resumeTextCorpus,
  type KeywordEntry,
} from "./keywords";
import { parseResume } from "./resume";

/** Terse helper: string → keyword-only entry, or [display, ...variants]. */
function entry(keyword: string, ...variants: string[]): KeywordEntry {
  return { keyword, variants };
}

const sampleText = readFileSync(
  new URL("./fixtures/resume.sample.yaml", import.meta.url),
  "utf8",
);
const sample = parseResume(sampleText);
if (!sample.ok) throw new Error("resume.sample.yaml must parse for these tests");
const resume = sample.data;

describe("hashText", () => {
  it("is stable for the same input and ignores surrounding whitespace", () => {
    expect(hashText("Senior Platform Engineer")).toBe(
      hashText("  Senior Platform Engineer  "),
    );
  });

  it("differs when the text changes", () => {
    expect(hashText("Senior Platform Engineer")).not.toBe(
      hashText("Senior Platform Engineerr"),
    );
  });

  it("returns an 8-char hex string", () => {
    expect(hashText("anything")).toMatch(/^[0-9a-f]{8}$/);
  });
});

describe("matchKeywords", () => {
  it("matches on word boundaries — Java does not match JavaScript", () => {
    expect(matchKeywords([entry("Java")], "I write JavaScript daily")).toEqual({
      matched: [],
      missing: ["Java"],
    });
    expect(matchKeywords([entry("Java")], "I write Java daily")).toEqual({
      matched: ["Java"],
      missing: [],
    });
  });

  it("is case-insensitive", () => {
    expect(
      matchKeywords([entry("kubernetes")], "We run Kubernetes").matched,
    ).toEqual(["kubernetes"]);
  });

  it("matches multi-word phrases literally", () => {
    const corpus = "Owned the CI/CD pipeline and machine learning platform";
    expect(
      matchKeywords([entry("machine learning"), entry("CI/CD")], corpus),
    ).toEqual({
      matched: ["machine learning", "CI/CD"],
      missing: [],
    });
  });

  it("matches punctuation variants via the normalized fallback (Node.js ↔ NodeJS)", () => {
    expect(
      matchKeywords([entry("Node.js")], "Built services in NodeJS").matched,
    ).toEqual(["Node.js"]);
    expect(
      matchKeywords([entry("NodeJS")], "Built services in Node.js").matched,
    ).toEqual(["NodeJS"]);
  });

  it("partitions matched and missing", () => {
    const result = matchKeywords(
      [entry("Kubernetes"), entry("Rust"), entry("Terraform")],
      "Kubernetes and Terraform experts",
    );
    expect(result.matched).toEqual(["Kubernetes", "Terraform"]);
    expect(result.missing).toEqual(["Rust"]);
  });

  it("matches an entry when only a variant is in the corpus", () => {
    // "mentorship" never appears literally, but the "mentored" variant does.
    const result = matchKeywords(
      [entry("mentorship", "mentored", "mentoring")],
      "Mentored two junior engineers to promotion",
    );
    expect(result.matched).toEqual(["mentorship"]);
    expect(result.missing).toEqual([]);
  });

  it("reports the display keyword (not the variant) when matched via a variant", () => {
    const result = matchKeywords(
      [entry("GCP", "Google Cloud Platform", "Google Cloud")],
      "Deployed workloads on Google Cloud Platform",
    );
    expect(result.matched).toEqual(["GCP"]);
    // The variant text must never leak into either list.
    expect(result.matched).not.toContain("Google Cloud Platform");
    expect(result.missing).not.toContain("Google Cloud Platform");
  });

  it("lands an entry with no keyword or variant hit in missing", () => {
    const result = matchKeywords(
      [entry("Rust", "rustlang")],
      "We build in Go and Python",
    );
    expect(result.matched).toEqual([]);
    expect(result.missing).toEqual(["Rust"]);
  });
});

describe("resumeTextCorpus", () => {
  it("includes human-visible text but not sourceIds", () => {
    const corpus = resumeTextCorpus(resume);
    // A known bullet text is present.
    expect(corpus).toContain("Led migration of 40+ services to Kubernetes");
    // Skill keywords and org names are present.
    expect(corpus).toContain("Terraform");
    expect(corpus).toContain("Northwind Cloud");
    // sourceIds must never leak in — they would fake keyword matches.
    expect(corpus).not.toContain("nw-k8s-migration");
    expect(corpus).not.toContain("fb-slo-dashboards");
  });

  it("does not include meta or urls", () => {
    const corpus = resumeTextCorpus(resume);
    expect(corpus).not.toContain("platform-engineer"); // meta.group slug
    expect(corpus).not.toContain("github.com/averychen"); // link url
  });
});
