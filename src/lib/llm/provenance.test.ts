import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseResume, type Resume } from "@/lib/schema/resume";
import { parseSourceMaterial } from "@/lib/schema/source";
import { checkProvenance, collectSourceBulletIds } from "./provenance";

function loadFixture(name: string): string {
  return readFileSync(
    new URL(`../schema/fixtures/${name}`, import.meta.url),
    "utf8",
  );
}

function mustParseSource(text: string) {
  const result = parseSourceMaterial(text);
  if (!result.ok) throw new Error("fixture source must parse");
  return result.data;
}

function mustParseResume(text: string): Resume {
  const result = parseResume(text);
  if (!result.ok) throw new Error("fixture resume must parse");
  return result.data;
}

const source = mustParseSource(loadFixture("source.sample.yaml"));
const sampleResume = mustParseResume(loadFixture("resume.sample.yaml"));

describe("collectSourceBulletIds", () => {
  it("collects ids across all bullet sections", () => {
    const ids = collectSourceBulletIds(source);
    expect(ids.has("nw-k8s-migration")).toBe(true); // work
    expect(ids.has("pj-kubelint")).toBe(true); // projects
    expect(ids.has("ex-kubecon-talk")).toBe(true); // extras
    expect(ids.has("not-a-real-id")).toBe(false);
  });
});

describe("checkProvenance", () => {
  it("passes a resume whose bullets all trace to the source", () => {
    expect(checkProvenance(sampleResume, source)).toEqual([]);
  });

  it("flags a bullet with an invented sourceId", () => {
    const resume = structuredClone(sampleResume);
    resume.work[0].positions[0].bullets[0].sourceId = "totally-invented";
    const flags = checkProvenance(resume, source);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      section: "work",
      entryIndex: 0,
      positionIndex: 0,
      bulletIndex: 0,
      sourceId: "totally-invented",
      reason: "unknown-source-id",
    });
  });

  it("flags a bullet with no sourceId at all", () => {
    const resume = structuredClone(sampleResume);
    delete resume.work[0].positions[0].bullets[1].sourceId;
    const flags = checkProvenance(resume, source);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      section: "work",
      entryIndex: 0,
      positionIndex: 0,
      bulletIndex: 1,
      reason: "missing-source-id",
    });
    expect(flags[0].sourceId).toBeUndefined();
  });

  it("labels flagged entries readably per section", () => {
    const resume = structuredClone(sampleResume);
    for (const entry of resume.work) {
      for (const position of entry.positions) {
        for (const bullet of position.bullets) delete bullet.sourceId;
      }
    }
    for (const entry of resume.projects) {
      for (const bullet of entry.bullets) delete bullet.sourceId;
    }
    const flags = checkProvenance(resume, source);
    const labels = new Set(flags.map((f) => f.entryLabel));
    expect(labels).toContain("Northwind Cloud — Senior Platform Engineer");
    expect(labels).toContain("kubelint");
  });

  it("flags every offending bullet, not just the first", () => {
    const resume = structuredClone(sampleResume);
    delete resume.work[0].positions[0].bullets[0].sourceId;
    resume.projects[0].bullets[0].sourceId = "nope";
    const flags = checkProvenance(resume, source);
    expect(flags.map((f) => f.reason).sort()).toEqual([
      "missing-source-id",
      "unknown-source-id",
    ]);
  });
});
