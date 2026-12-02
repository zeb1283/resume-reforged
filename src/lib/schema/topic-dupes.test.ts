import { describe, expect, it } from "vitest";
import { resumeSchema } from "./resume";
import { sourceMaterialSchema } from "./source";
import { topicDuplicateFlags } from "./topic-dupes";

const source = sourceMaterialSchema.parse({
  basics: { name: "Avery" },
  projects: [
    {
      name: "Everything",
      bullets: [
        { id: "perf-a", text: "A", topic: "perf" },
        { id: "perf-b", text: "B", topic: "perf" },
        { id: "perf-c", text: "C", topic: "perf" },
        { id: "cost-a", text: "D", topic: "cost" },
        { id: "plain-a", text: "E" },
        { id: "plain-b", text: "F" },
      ],
    },
  ],
});

/** A resume with two positions, a project, and an extra holding these sourceIds. */
function flagsFor(ids: {
  first?: string[];
  second?: string[];
  project?: string[];
  extra?: string[];
}) {
  const bullets = (list: string[] = []) =>
    list.map((sourceId) => ({ text: "Did it", sourceId }));
  const resume = resumeSchema.parse({
    basics: { name: "Avery" },
    work: [
      {
        org: "Acme",
        positions: [
          { role: "Senior", start: "2022", bullets: bullets(ids.first) },
          { role: "Junior", start: "2020", bullets: bullets(ids.second) },
        ],
      },
    ],
    projects: [{ name: "Sidecar", bullets: bullets(ids.project) }],
    extras: [{ title: "Talk", bullets: bullets(ids.extra) }],
  });
  return topicDuplicateFlags(resume, source);
}

describe("topicDuplicateFlags", () => {
  it("flags every later use within a position against the first", () => {
    const flag = { topic: "perf", otherSourceId: "perf-a" };
    expect(
      flagsFor({ second: ["perf-a", "plain-a", "perf-b", "perf-c"] }),
    ).toEqual([
      { path: ["work", 0, "positions", 1, "bullets", 2], ...flag },
      { path: ["work", 0, "positions", 1, "bullets", 3], ...flag },
    ]);
  });

  it("flags duplicates within a project and within an extra", () => {
    const pair = ["perf-a", "perf-b"];
    expect(
      flagsFor({ project: pair, extra: pair }).map((flag) => flag.path),
    ).toEqual([
      ["projects", 0, "bullets", 1],
      ["extras", 0, "bullets", 1],
    ]);
  });

  it("lets different entries share a topic, including positions at one org", () => {
    expect(
      flagsFor({ first: ["perf-a"], second: ["perf-b"], project: ["perf-c"] }),
    ).toEqual([]);
  });

  it.each([
    ["different topics", ["perf-a", "cost-a"]],
    ["bullets without a topic", ["plain-a", "plain-b"]],
    ["unknown source ids", ["perf-a", "not-a-real-id"]],
    ["the same source bullet twice", ["perf-a", "perf-a"]],
  ])("does not flag %s", (_, first) => {
    expect(flagsFor({ first })).toEqual([]);
  });

  it("skips bullets without a sourceId", () => {
    const resume = resumeSchema.parse({
      basics: { name: "Avery" },
      projects: [
        { name: "S", bullets: [{ text: "x" }, { text: "y", sourceId: "perf-a" }] },
      ],
    });
    expect(topicDuplicateFlags(resume, source)).toEqual([]);
  });
});
