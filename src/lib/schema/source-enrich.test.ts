import { describe, expect, it } from "vitest";
import { parseSourceMaterial } from "./source";
import {
  appendBulletSkillTag,
  appendSkillKeyword,
  listSkillGroups,
  listSourceBullets,
  type SkillGroupTarget,
} from "./source-enrich";

// A hand-authored source with a comment above the skills block, a bullet with
// skills and one without, exercising round-trip preservation.
const SOURCE = `basics:
  name: Avery Chen
work:
  - org: Northwind Cloud
    positions:
      - role: Senior Platform Engineer
        start: "2022-03"
        bullets:
          - id: nw-k8s
            text: Led migration of 40+ services to Kubernetes
            skills: [Kubernetes, CI/CD]
          - id: nw-cost
            text: Cut cloud spend 30% through rightsizing
# Skills the resume can draw from
skills:
  - name: Languages
    keywords: [Go, TypeScript]
  - name: Infrastructure
    keywords: [Node.js, Terraform]
`;

const infraTarget: SkillGroupTarget = { index: 1, name: "Infrastructure" };

function parse(text: string) {
  const result = parseSourceMaterial(text);
  if (!result.ok) throw new Error("test source must parse: " + text);
  return result.data;
}

describe("listSkillGroups / listSourceBullets", () => {
  it("lists groups and bullets in document order", () => {
    const source = parse(SOURCE);
    expect(listSkillGroups(source)).toEqual([
      { index: 0, name: "Languages" },
      { index: 1, name: "Infrastructure" },
    ]);
    expect(listSourceBullets(source).map((b) => b.id)).toEqual([
      "nw-k8s",
      "nw-cost",
    ]);
    expect(listSourceBullets(source)[0].container).toBe(
      "Northwind Cloud — Senior Platform Engineer",
    );
  });
});

describe("appendSkillKeyword", () => {
  it("appends into the group and preserves the comment above skills", () => {
    const result = appendSkillKeyword(SOURCE, { index: 0, name: "Languages" }, "Python");
    expect(result.ok && result.added).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    expect(result.text).toContain("# Skills the resume can draw from");
    const source = parse(result.text);
    expect(source.skills[0].keywords).toEqual(["Go", "TypeScript", "Python"]);
    // Result still validates against the schema.
    expect(parseSourceMaterial(result.text).ok).toBe(true);
  });

  it("is idempotent on an exact duplicate — no change, added: false", () => {
    const result = appendSkillKeyword(SOURCE, { index: 0, name: "Languages" }, "Go");
    expect(result).toEqual({ ok: true, text: SOURCE, added: false });
  });

  it("is idempotent on a punctuation-variant duplicate (Node.js vs NodeJS)", () => {
    const result = appendSkillKeyword(SOURCE, infraTarget, "NodeJS");
    expect(result).toEqual({ ok: true, text: SOURCE, added: false });
  });

  it("errors when the group index/name no longer match", () => {
    const stale = appendSkillKeyword(SOURCE, { index: 1, name: "Observability" }, "GCP");
    expect(stale.ok).toBe(false);
    if (stale.ok) throw new Error("expected error");
    expect(stale.error).toContain("no longer matches");

    const outOfRange = appendSkillKeyword(SOURCE, { index: 9, name: "X" }, "GCP");
    expect(outOfRange.ok).toBe(false);
  });

  it("errors on an empty keyword", () => {
    expect(appendSkillKeyword(SOURCE, infraTarget, "   ").ok).toBe(false);
  });
});

describe("appendBulletSkillTag", () => {
  it("materializes a flow seq on a bullet with no skills key", () => {
    const result = appendBulletSkillTag(SOURCE, "nw-cost", "FinOps");
    expect(result.ok && result.added).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    // Flow seq (single line), matching the hand-authored [A, B] style; the yaml
    // lib pads flow collections, so it emits `[ FinOps ]`.
    expect(result.text).toMatch(/skills: \[ ?FinOps ?\]/);
    const source = parse(result.text);
    const bullet = source.work[0].positions[0].bullets[1];
    expect(bullet.id).toBe("nw-cost");
    expect(bullet.skills).toEqual(["FinOps"]);
    expect(parseSourceMaterial(result.text).ok).toBe(true);
  });

  it("appends onto an existing skills list", () => {
    const result = appendBulletSkillTag(SOURCE, "nw-k8s", "GCP");
    expect(result.ok && result.added).toBe(true);
    if (!result.ok) throw new Error("expected ok");
    const bullet = parse(result.text).work[0].positions[0].bullets[0];
    expect(bullet.skills).toEqual(["Kubernetes", "CI/CD", "GCP"]);
  });

  it("is idempotent on a punctuation-variant duplicate", () => {
    const result = appendBulletSkillTag(SOURCE, "nw-k8s", "ci-cd");
    expect(result).toEqual({ ok: true, text: SOURCE, added: false });
  });

  it("errors on an unknown bullet id", () => {
    const result = appendBulletSkillTag(SOURCE, "does-not-exist", "GCP");
    expect(result.ok).toBe(false);
    if (result.ok) throw new Error("expected error");
    expect(result.error).toContain("does-not-exist");
  });
});
