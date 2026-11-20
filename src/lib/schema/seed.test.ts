import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseResume } from "./resume";
import { seedBaseResume, seedBaseResumeYaml } from "./seed";
import { parseSourceMaterial } from "./source";

const sampleText = readFileSync(
  new URL("./fixtures/source.sample.yaml", import.meta.url),
  "utf8",
);

const parsed = parseSourceMaterial(sampleText);
if (!parsed.ok) throw new Error("sample source fixture must be valid");
const source = parsed.data;

const meta = { group: "platform-engineer", role: "Platform Engineer" };

describe("seedBaseResume", () => {
  it("copies basics, education, and skills verbatim from source", () => {
    const resume = seedBaseResume(source, meta);
    expect(resume.basics).toEqual(source.basics);
    expect(resume.education).toEqual(source.education);
    expect(resume.skills).toEqual(source.skills);
  });

  it("carries clearance and citizenship from source basics", () => {
    const withExtras = {
      ...source,
      basics: {
        ...source.basics,
        clearance: "Active Secret",
        citizenship: "U.S. Citizen",
      },
    };
    const resume = seedBaseResume(withExtras, meta);
    expect(resume.basics.clearance).toBe("Active Secret");
    expect(resume.basics.citizenship).toBe("U.S. Citizen");
    const yaml = seedBaseResumeYaml(withExtras, meta);
    const reparsed = parseResume(yaml);
    expect(reparsed.ok && reparsed.data.basics.clearance).toBe("Active Secret");
  });

  it("leaves the accomplishment sections empty", () => {
    const resume = seedBaseResume(source, meta);
    expect(resume.work).toEqual([]);
    expect(resume.projects).toEqual([]);
    expect(resume.extras).toEqual([]);
  });

  it("stamps group/role meta and carries no summary", () => {
    const resume = seedBaseResume(source, meta);
    expect(resume.meta).toEqual({
      group: "platform-engineer",
      role: "Platform Engineer",
    });
    expect(resume.summary).toBeUndefined();
  });
});

describe("seedBaseResumeYaml", () => {
  it("round-trips through parseResume", () => {
    const yaml = seedBaseResumeYaml(source, meta);
    const result = parseResume(yaml);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.basics.name).toBe("Avery Chen");
      expect(result.data.skills).toHaveLength(3);
      expect(result.data.work).toEqual([]);
      expect(result.data.summary).toBeUndefined();
    }
  });

  it("prunes empty defaulted arrays from copied sections", () => {
    const yaml = seedBaseResumeYaml(source, meta);
    // The sample has no coursework/activities on some entries; pruning keeps
    // the file clean rather than emitting `coursework: []` etc.
    expect(yaml).not.toContain("activities: []");
    expect(yaml).not.toContain("coursework: []");
  });
});
