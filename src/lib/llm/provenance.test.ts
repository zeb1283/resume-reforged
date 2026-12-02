import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseResume, type Resume } from "@/lib/schema/resume";
import { normalizeSkillToken } from "@/lib/schema/skill-token";
import { parseSourceMaterial } from "@/lib/schema/source";
import {
  checkProvenance,
  checkSkillProvenance,
  collectSourceBulletIds,
  collectSourceBulletLocations,
  collectSourceSkillVocabulary,
  rehomeMisplacedBullets,
} from "./provenance";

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

describe("collectSourceBulletLocations", () => {
  it("records which position or entry each bullet belongs to", () => {
    const locations = collectSourceBulletLocations(source);
    expect(locations.get("fb-slo-dashboards")).toEqual({
      section: "work",
      org: "Fabrikam Systems",
      role: "Site Reliability Engineer",
    });
    expect(locations.get("pj-kubelint")).toEqual({
      section: "projects",
      name: "kubelint",
    });
    expect(locations.get("ex-kubecon-talk")).toEqual({
      section: "extras",
      title: "Speaker, KubeCon NA 2024",
    });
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

  it("flags a bullet sitting under the wrong position as misplaced", () => {
    const resume = structuredClone(sampleResume);
    // A Fabrikam bullet dropped under the Northwind position.
    const [moved] = resume.work[1].positions[0].bullets.splice(0, 1);
    resume.work[0].positions[0].bullets.push(moved);
    const flags = checkProvenance(resume, source);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      section: "work",
      entryIndex: 0,
      positionIndex: 0,
      bulletIndex: 3,
      sourceId: "fb-slo-dashboards",
      reason: "misplaced",
    });
  });

  it("flags a bullet from another section as misplaced", () => {
    const resume = structuredClone(sampleResume);
    resume.work[0].positions[0].bullets.push({
      text: "Open-source linter with 1.4k GitHub stars",
      sourceId: "pj-kubelint",
    });
    const flags = checkProvenance(resume, source);
    expect(flags).toHaveLength(1);
    expect(flags[0].reason).toBe("misplaced");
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

describe("normalizeSkillToken", () => {
  it("folds case and punctuation but keeps + and #", () => {
    expect(normalizeSkillToken("Node.js")).toBe("nodejs");
    expect(normalizeSkillToken("NodeJS")).toBe("nodejs");
    expect(normalizeSkillToken("CI/CD")).toBe("cicd");
    // + and # are kept so C / C++ / C# stay distinct tokens.
    expect(normalizeSkillToken("C")).toBe("c");
    expect(normalizeSkillToken("C++")).toBe("c++");
    expect(normalizeSkillToken("C#")).toBe("c#");
  });
});

describe("collectSourceSkillVocabulary", () => {
  it("unions skills keywords with bullet tags from every section", () => {
    const vocab = collectSourceSkillVocabulary(source);
    expect(vocab.has("opentelemetry")).toBe(true); // skills group keyword
    expect(vocab.has("cicd")).toBe(true); // work bullet tag "CI/CD"
    expect(vocab.has("backstage")).toBe(true); // work bullet tag
    expect(vocab.has("go")).toBe(true); // project bullet tag
    expect(vocab.has("kotlin")).toBe(false);
  });
});

describe("checkSkillProvenance", () => {
  it("passes the sample fixture pair with no flags", () => {
    expect(checkSkillProvenance(sampleResume, source)).toEqual([]);
  });

  it("matches case- and punctuation-insensitively", () => {
    const resume = structuredClone(sampleResume);
    resume.skills[0].keywords = ["go", "Type-Script"]; // fold to go / typescript
    expect(checkSkillProvenance(resume, source)).toEqual([]);
  });

  it("flags a keyword absent from the source with its indexes", () => {
    const resume = structuredClone(sampleResume);
    resume.skills[0].keywords.push("Kotlin");
    const flags = checkSkillProvenance(resume, source);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toEqual({
      groupIndex: 0,
      groupName: "Languages",
      keywordIndex: resume.skills[0].keywords.length - 1,
      keyword: "Kotlin",
    });
  });

  it('accepts the combined "Full (Acr)" form only when both parts are sourced', () => {
    const resume = structuredClone(sampleResume);
    // AWS is in the vocabulary, "Amazon Web Services" is not → flagged.
    resume.skills[0].keywords = ["Amazon Web Services (AWS)"];
    expect(checkSkillProvenance(resume, source)).toHaveLength(1);

    // Add the spelled-out form to the source and the combined form passes.
    const richerSource = structuredClone(source);
    richerSource.skills.push({
      name: "Cloud",
      keywords: ["Amazon Web Services"],
    });
    expect(checkSkillProvenance(resume, richerSource)).toEqual([]);
  });
});

describe("rehomeMisplacedBullets", () => {
  it("moves a bullet back to the position its sourceId belongs to", () => {
    const resume = structuredClone(sampleResume);
    const [moved] = resume.work[1].positions[0].bullets.splice(0, 1);
    resume.work[0].positions[0].bullets.push(moved);

    const rehomed = rehomeMisplacedBullets(resume, source);
    expect(rehomed.work[0].positions[0].bullets).toHaveLength(3);
    const fabrikamIds = rehomed.work[1].positions[0].bullets.map(
      (b) => b.sourceId,
    );
    expect(fabrikamIds).toContain("fb-slo-dashboards");
    expect(checkProvenance(rehomed, source)).toEqual([]);
  });

  it("moves a bullet back across sections", () => {
    const resume = structuredClone(sampleResume);
    const [moved] = resume.projects[0].bullets.splice(0, 1);
    resume.work[0].positions[0].bullets.push(moved);

    const rehomed = rehomeMisplacedBullets(resume, source);
    expect(rehomed.work[0].positions[0].bullets).toHaveLength(3);
    expect(rehomed.projects[0].bullets.map((b) => b.sourceId)).toEqual([
      "pj-kubelint",
    ]);
  });

  it("leaves a bullet in place when its true container is not on the resume", () => {
    const resume = structuredClone(sampleResume);
    const [moved] = resume.work[1].positions[0].bullets.splice(0, 1);
    resume.work[0].positions[0].bullets.push(moved);
    resume.work.splice(1, 1); // drop Fabrikam entirely — nowhere to go

    const rehomed = rehomeMisplacedBullets(resume, source);
    expect(rehomed).toEqual(resume);
    const flags = checkProvenance(rehomed, source);
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({
      sourceId: "fb-slo-dashboards",
      reason: "misplaced",
    });
  });

  it("is a no-op on a correctly placed resume and never mutates its input", () => {
    const resume = structuredClone(sampleResume);
    const rehomed = rehomeMisplacedBullets(resume, source);
    expect(rehomed).toEqual(sampleResume);
    expect(resume).toEqual(sampleResume);
  });

  it("ignores unknown and missing sourceIds (flagging is checkProvenance's job)", () => {
    const resume = structuredClone(sampleResume);
    resume.work[0].positions[0].bullets[0].sourceId = "totally-invented";
    delete resume.work[0].positions[0].bullets[1].sourceId;
    const rehomed = rehomeMisplacedBullets(resume, source);
    expect(rehomed).toEqual(resume);
  });
});
