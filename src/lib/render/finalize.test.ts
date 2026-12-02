import { readFileSync } from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { LocalStorage } from "@/lib/storage/local";
import { resumeDocumentRef } from "@/lib/storage/types";
import { finalizeResume } from "./finalize";

const SAMPLE_RESUME = readFileSync(
  new URL("../schema/fixtures/resume.sample.yaml", import.meta.url),
  "utf8",
);
const OVERSIZED_RESUME = readFileSync(
  new URL("../schema/fixtures/resume.oversized.yaml", import.meta.url),
  "utf8",
);

let dir: string;
let storage: LocalStorage;
let group: string;
let app: string;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-reforged-test-"));
  storage = await LocalStorage.open(dir);
  const groupMeta = await storage.createGroup("Platform Engineer");
  group = groupMeta.slug;
  const appMeta = await storage.createApplication({
    groupSlug: group,
    company: "Acme Corp",
    title: "SRE",
    jobDescription: "jd",
  });
  app = appMeta.slug;
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe("finalizeResume", () => {
  it("locks the latest revision and writes final/<revision>-<date>.pdf", async () => {
    await storage.saveResumeYaml(group, app, SAMPLE_RESUME, "tailored");
    const [latest] = await storage.listRevisions(
      "resume",
      resumeDocumentRef(group, app),
    );

    const result = await finalizeResume(storage, group, app);
    if (!result.ok) throw new Error(result.error);
    expect(result.revisionId).toBe(latest.id);
    expect(result.fileName).toMatch(
      new RegExp(`^${latest.id.slice(0, 8)}-\\d{4}-\\d{2}-\\d{2}\\.pdf$`),
    );
    expect(result.pageCount).toBe(1);
    expect(result.exceedsOnePage).toBe(false);

    // The PDF lives at the documented path and is a real PDF.
    const file = path.join(dir, "groups", group, app, "final", result.fileName);
    const bytes = await fs.readFile(file);
    expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // No new revision was created — the existing one was reused.
    const after = await storage.listRevisions(
      "resume",
      resumeDocumentRef(group, app),
    );
    expect(after).toHaveLength(1); // just "tailored" — finalize added none
    const application = await storage.getApplication(group, app);
    expect(application?.status).toBe("finalized");
  });

  it("records a 'Finalized' revision when the file drifted from history", async () => {
    // A hand-placed file that no revision row matches (e.g. edited on disk).
    await fs.writeFile(
      path.join(dir, "groups", group, app, "resume.yaml"),
      SAMPLE_RESUME,
    );

    const result = await finalizeResume(storage, group, app);
    if (!result.ok) throw new Error(result.error);
    const [latest] = await storage.listRevisions(
      "resume",
      resumeDocumentRef(group, app),
    );
    expect(latest.message).toBe("Finalized");
    expect(result.revisionId).toBe(latest.id);
  });

  it("reports the >1-page warning while still producing the PDF", async () => {
    await storage.saveResumeYaml(group, app, OVERSIZED_RESUME);
    const result = await finalizeResume(storage, group, app);
    if (!result.ok) throw new Error(result.error);
    expect(result.exceedsOnePage).toBe(true);
    expect(result.pageCount).toBeGreaterThan(1);
    const list = await storage.listFinalPdfs(group, app);
    expect(list.map((f) => f.fileName)).toEqual([result.fileName]);
  });

  it("fails when the application has no resume yet", async () => {
    const result = await finalizeResume(storage, group, app);
    expect(result).toEqual({
      ok: false,
      error: "This application has no resume yet.",
    });
  });

  it("fails when the resume doesn't validate", async () => {
    await fs.writeFile(
      path.join(dir, "groups", group, app, "resume.yaml"),
      "nope: 1\n",
    );
    const result = await finalizeResume(storage, group, app);
    expect(result).toEqual({
      ok: false,
      error: "The resume doesn't validate — fix it in the editor first.",
    });
    await expect(storage.listFinalPdfs(group, app)).resolves.toEqual([]);
  });

  it.each([
    ["draft", "finalized"],
    ["finalized", "finalized"],
    ["applied", "applied"],
    ["interviewing", "interviewing"],
  ] as const)("status %s → %s after finalize", async (before, after) => {
    await storage.saveResumeYaml(group, app, SAMPLE_RESUME, "tailored");
    await storage.setApplicationStatus(group, app, before);

    const result = await finalizeResume(storage, group, app);
    if (!result.ok) throw new Error(result.error);
    expect((await storage.getApplication(group, app))?.status).toBe(after);
  });
});
