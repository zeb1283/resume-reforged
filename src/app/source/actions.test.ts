import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { parseSourceMaterial } from "@/lib/schema/source";
import type { IntakeTarget } from "@/lib/schema/source-intake";

// Wire-test the intake accept action against mocked storage: it must validate
// the payload, append through the pure document edit, and save through the
// normal revision-recording path.
const { getSourceYaml, saveSourceYaml } = vi.hoisted(() => ({
  getSourceYaml: vi.fn(),
  saveSourceYaml: vi.fn(),
}));

vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({ getSourceYaml, saveSourceYaml })),
}));

const { acceptIntakeBullets } = await import("./actions");

const fixtureText = readFileSync(
  new URL("../../lib/schema/fixtures/source.sample.yaml", import.meta.url),
  "utf8",
);

const target: IntakeTarget = {
  section: "work",
  workIndex: 0,
  positionIndex: 0,
  org: "Northwind Cloud",
  role: "Senior Platform Engineer",
};

beforeEach(() => {
  getSourceYaml.mockReset();
  getSourceYaml.mockResolvedValue(fixtureText);
  saveSourceYaml.mockReset();
  saveSourceYaml.mockResolvedValue({ ok: true, revision: {} });
});

describe("acceptIntakeBullets", () => {
  it("appends to the saved source and saves with an intake message", async () => {
    const result = await acceptIntakeBullets(target, [
      { text: "Migrated CI runners to spot instances", skills: ["AWS"] },
    ]);

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(saveSourceYaml).toHaveBeenCalledWith(
      result.text,
      "Intake: added 1 bullet to Northwind Cloud — Senior Platform Engineer",
    );
    const reparsed = parseSourceMaterial(result.text);
    expect(reparsed.ok).toBe(true);
    if (!reparsed.ok) return;
    expect(reparsed.data.work[0].positions[0].bullets).toHaveLength(4);
  });

  it("saves the chosen priority and drops a topic the saved source lacks", async () => {
    const result = await acceptIntakeBullets(target, [
      { text: "Did a thing", skills: [], priority: 1, topic: "gone" },
    ]);
    if (!result.ok) throw new Error(result.error);
    const saved = parseSourceMaterial(saveSourceYaml.mock.calls[0][0]);
    if (!saved.ok) throw new Error("saved source must parse");
    const bullet = saved.data.work[0].positions[0].bullets[3];
    expect(bullet.priority).toBe(1);
    expect(bullet.topic).toBeUndefined();
  });

  it("rejects an invalid payload without touching storage", async () => {
    const result = await acceptIntakeBullets(target, []);
    expect(result).toEqual({ ok: false, error: "Invalid intake payload." });
    expect(saveSourceYaml).not.toHaveBeenCalled();
  });

  it("surfaces a container mismatch without saving", async () => {
    const result = await acceptIntakeBullets(
      { ...target, role: "Staff Engineer" },
      [{ text: "x", skills: [] }],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/no longer matches/);
    expect(saveSourceYaml).not.toHaveBeenCalled();
  });

  it("maps a save-time validation failure to a friendly error", async () => {
    saveSourceYaml.mockResolvedValue({ ok: false, issues: [] });
    const result = await acceptIntakeBullets(target, [
      { text: "x", skills: [] },
    ]);
    expect(result).toEqual({
      ok: false,
      error: "The updated source material failed validation.",
    });
  });
});
