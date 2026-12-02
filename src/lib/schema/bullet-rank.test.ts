import { describe, expect, it } from "vitest";
import { rankSourceBullets } from "./bullet-rank";
import type { JobKeywords, KeywordEntry } from "./keywords";
import { sourceMaterialSchema } from "./source";

interface TestBullet {
  id: string;
  text?: string;
  skills?: string[];
  priority?: number;
}

const KEYWORDS = ["Kubernetes", "Terraform", "Go", "AWS"];

/** One project holding `bullets`. */
function project(bullets: TestBullet[], name = "Sidecar") {
  return {
    name,
    bullets: bullets.map((bullet) => ({ text: "Did a thing", ...bullet })),
  };
}

function sourceOf(...projects: ReturnType<typeof project>[]) {
  return sourceMaterialSchema.parse({ basics: { name: "Avery" }, projects });
}

function jobKeywords(
  hard: KeywordEntry[],
  soft: KeywordEntry[] = [],
): JobKeywords {
  return {
    jobHash: "deadbeef",
    extractedAt: "2026-07-06T00:00:00.000Z",
    provider: "anthropic",
    model: "m",
    hard,
    soft,
  };
}

const entries = (...names: string[]): KeywordEntry[] =>
  names.map((keyword) => ({ keyword, variants: [] }));

/** Ids best-first for a single entry, matching against KEYWORDS. */
function order(bullets: TestBullet[]): string[] {
  const [entry] = rankSourceBullets(
    sourceOf(project(bullets)),
    jobKeywords(entries(...KEYWORDS)),
  );
  return entry.bullets.map((bullet) => bullet.id);
}

describe("rankSourceBullets", () => {
  it.each([
    { low: 2, matches: 1, winner: "high" },
    { low: 2, matches: 2, winner: "low" },
    { low: 3, matches: 3, winner: "high" },
    { low: 3, matches: 4, winner: "low" },
  ])(
    "p1 with no matches vs p$low with $matches → $winner first",
    ({ low, matches, winner }) => {
      const bullets = [
        { id: "high", priority: 1 },
        { id: "low", priority: low, skills: KEYWORDS.slice(0, matches) },
      ];
      expect(order(bullets)[0]).toBe(winner);
      expect(order(bullets.toReversed())[0]).toBe(winner);
    },
  );

  it("treats an unset priority as 2", () => {
    expect(
      order([{ id: "p3", priority: 3 }, { id: "unset" }, { id: "p1", priority: 1 }]),
    ).toEqual(["p1", "unset", "p3"]);
  });

  it("matches on text, tags, and variants, reporting display keywords once", () => {
    const [entry] = rankSourceBullets(
      sourceOf(
        project([
          { id: "text", text: "Ran Terraform" },
          { id: "tag", skills: ["Terraform"] },
          { id: "variant", text: "Operated k8s clusters" },
          { id: "both", text: "Terraform modules", skills: ["Terraform"] },
        ]),
      ),
      jobKeywords(
        [...entries("Terraform"), { keyword: "Kubernetes", variants: ["k8s"] }],
        entries("Terraform"),
      ),
    );
    expect(
      Object.fromEntries(entry.bullets.map((b) => [b.id, b.matched])),
    ).toEqual({
      text: ["Terraform"],
      tag: ["Terraform"],
      variant: ["Kubernetes"],
      both: ["Terraform"],
    });
  });

  it("counts hard and soft keywords equally (owner's call)", () => {
    const [entry] = rankSourceBullets(
      sourceOf(
        project([
          { id: "soft", text: "Mentorship" },
          { id: "hard", text: "Terraform" },
        ]),
      ),
      jobKeywords(entries("Terraform"), entries("mentorship")),
    );
    expect(entry.bullets.map((b) => b.score)).toEqual([-1, -1]);
    expect(entry.bullets.map((b) => b.id)).toEqual(["soft", "hard"]);
  });

  it("ranks by priority, then source order, without keywords", () => {
    const [entry] = rankSourceBullets(
      sourceOf(
        project([
          { id: "a", skills: KEYWORDS },
          { id: "b", priority: 3 },
          { id: "c", priority: 2 },
          { id: "d", priority: 1 },
        ]),
      ),
    );
    expect(entry.bullets.map((b) => b.id)).toEqual(["d", "a", "c", "b"]);
    expect(entry.bullets.every((b) => b.matched.length === 0)).toBe(true);
  });

  it("never mixes entries, even when their labels are identical", () => {
    const ranked = rankSourceBullets(
      sourceOf(
        project([{ id: "a", priority: 3 }], "Same"),
        project([{ id: "b", priority: 1 }], "Same"),
      ),
    );
    expect(ranked.map((e) => [e.label, e.bullets.map((b) => b.id)])).toEqual([
      ["Same", ["a"]],
      ["Same", ["b"]],
    ]);
  });
});
