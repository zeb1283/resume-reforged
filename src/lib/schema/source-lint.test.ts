import { describe, expect, it } from "vitest";
import { sourceMaterialSchema } from "./source";
import { sourceLintFlags } from "./source-lint";

/** One bullet each in work / project / extra, with the given topics. */
function sourceWith(topics: { work?: string; project?: string; extra?: string }) {
  return sourceMaterialSchema.parse({
    basics: { name: "Avery Chen" },
    work: [
      {
        org: "Acme",
        positions: [
          {
            role: "Engineer",
            start: "2020-01",
            bullets: [
              { id: "w-0", text: "Untagged" },
              { id: "w-1", text: "Work bullet", topic: topics.work },
            ],
          },
        ],
      },
    ],
    projects: [
      {
        name: "Sidecar",
        bullets: [{ id: "p-1", text: "Project bullet", topic: topics.project }],
      },
    ],
    extras: [
      {
        title: "Talk",
        bullets: [{ id: "x-1", text: "Extra bullet", topic: topics.extra }],
      },
    ],
  });
}

describe("sourceLintFlags", () => {
  it("flags single-use topics on the topic node in every section", () => {
    const flags = sourceLintFlags(
      sourceWith({ work: "topic-a", project: "topic-b", extra: "topic-c" }),
    );
    expect(flags.map((flag) => flag.path)).toEqual([
      ["work", 0, "positions", 0, "bullets", 1, "topic"],
      ["projects", 0, "bullets", 0, "topic"],
      ["extras", 0, "bullets", 0, "topic"],
    ]);
    expect(flags[0].message).toBe(
      'Topic "topic-a" is only used by this bullet — topics mark duplicates, so a single use is likely a typo.',
    );
  });

  it("does not flag a topic shared across sections", () => {
    expect(
      sourceLintFlags(sourceWith({ work: "shared", project: "shared" })),
    ).toEqual([]);
  });

  it("returns nothing when no bullet has a topic", () => {
    expect(sourceLintFlags(sourceWith({}))).toEqual([]);
  });
});
