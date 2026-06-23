import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { parseResume } from "@/lib/schema/resume";
import { LocalStorage } from "@/lib/storage/local";
import { resumeDocumentRef, type DocumentTarget } from "@/lib/storage";
import { autoFitToOnePage } from "./autofit";
import { renderResume } from "./resume";

function fixture(name: string): string {
  return readFileSync(
    new URL(`../schema/fixtures/${name}`, import.meta.url),
    "utf8",
  );
}

const SAMPLE = fixture("resume.sample.yaml"); // already one page
const SLIGHTLY_OVER = fixture("resume.slightly-over.yaml"); // ~2 pages at density 1
const OVERSIZED = fixture("resume.oversized.yaml"); // far too long for any density

let dir: string;
let storage: LocalStorage;
let group: string;
let app: string;
let target: DocumentTarget;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-reforged-test-"));
  storage = await LocalStorage.open(dir);
  group = (await storage.createGroup("Platform Engineer")).slug;
  app = (
    await storage.createApplication({
      groupSlug: group,
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
    })
  ).slug;
  target = { kind: "resume", group, app };
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("autoFitToOnePage", () => {
  it("shrinks an overflowing resume to one page and records a revision", async () => {
    await storage.saveResumeYaml(group, app, SLIGHTLY_OVER, "tailored");

    const result = await autoFitToOnePage(storage, target);
    if (!result.ok) throw new Error(`expected fit, got ${result.reason}`);

    // It chose the gentlest density that fits, no harsher than the floor.
    expect(result.density).toBeLessThan(1);
    expect(result.density).toBeGreaterThanOrEqual(0.85);
    expect(result.pageCount).toBe(1);

    // The persisted YAML carries the density and actually fits one page.
    const reparsed = parseResume(result.text);
    if (!reparsed.ok) throw new Error("auto-fit produced invalid YAML");
    expect(reparsed.data.meta?.style?.density).toBe(result.density);
    expect(renderResume(reparsed.data).exceedsOnePage).toBe(false);

    // A revision captured the change.
    const revisions = await storage.listRevisions(
      "resume",
      resumeDocumentRef(group, app),
    );
    expect(revisions[0].message).toMatch(/Auto-fit to one page/);
    expect(revisions).toHaveLength(2); // "tailored" + the auto-fit
  });

  it("preserves the user's comments when persisting the density", async () => {
    await storage.saveResumeYaml(group, app, SLIGHTLY_OVER, "tailored");
    const result = await autoFitToOnePage(storage, target);
    if (!result.ok) throw new Error("expected fit");
    // The fixture's leading comment survives the in-place edit.
    expect(result.text).toContain("# A resume that runs just over one page");
  });

  it("reports already-fits for a resume that is already one page", async () => {
    await storage.saveResumeYaml(group, app, SAMPLE, "tailored");
    const result = await autoFitToOnePage(storage, target);
    expect(result).toEqual({ ok: false, reason: "already-fits" });
    // Nothing was written.
    const revisions = await storage.listRevisions(
      "resume",
      resumeDocumentRef(group, app),
    );
    expect(revisions).toHaveLength(1);
  });

  it("reports cannot-fit when even the floor density overflows", async () => {
    await storage.saveResumeYaml(group, app, OVERSIZED, "tailored");
    const result = await autoFitToOnePage(storage, target);
    expect(result).toEqual({ ok: false, reason: "cannot-fit" });
    const revisions = await storage.listRevisions(
      "resume",
      resumeDocumentRef(group, app),
    );
    expect(revisions).toHaveLength(1); // no doomed revision recorded
  });

  it("reports no-resume when the document doesn't exist", async () => {
    const result = await autoFitToOnePage(storage, target);
    expect(result).toEqual({ ok: false, reason: "no-resume" });
  });
});
