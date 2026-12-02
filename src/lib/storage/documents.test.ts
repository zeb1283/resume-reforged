import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { revisions } from "@/lib/db/schema";
import {
  documentRef,
  promoteResumeToBase,
  restoreDocumentRevision,
  saveDocument,
  type DocumentTarget,
} from "./documents";
import { LocalStorage } from "./local";

let dir: string;
let storage: LocalStorage;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), "resume-reforged-test-"));
  storage = await LocalStorage.open(dir);
});

afterEach(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

const V1 = "basics:\n  name: Jane Doe\n";
const V2 = "meta:\n  role: Platform Engineer\nbasics:\n  name: Jane Doe\n";

// listRevisions orders by createdAt (ms precision) — keep saves apart.
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

async function makeApp(): Promise<{
  base: DocumentTarget;
  resume: DocumentTarget;
}> {
  const group = await storage.createGroup("Platform Engineer");
  const app = await storage.createApplication({
    groupSlug: group.slug,
    company: "Acme",
    title: "SRE",
    jobDescription: "JD",
  });
  return {
    base: { kind: "base", group: group.slug },
    resume: { kind: "resume", group: group.slug, app: app.slug },
  };
}

describe("documentRef / saveDocument", () => {
  it("routes base and resume targets to the right document", async () => {
    const { base, resume } = await makeApp();
    expect(documentRef(base)).toBe("platform-engineer");
    expect(documentRef(resume)).toBe("platform-engineer/acme-sre");

    expect((await saveDocument(storage, base, V1)).ok).toBe(true);
    expect((await saveDocument(storage, resume, V2)).ok).toBe(true);
    await expect(storage.getBaseYaml("platform-engineer")).resolves.toBe(V1);
    await expect(
      storage.getResumeYaml("platform-engineer", "acme-sre"),
    ).resolves.toBe(V2);
  });

  it("rejects invalid documents with issues", async () => {
    const { resume } = await makeApp();
    const result = await saveDocument(storage, resume, "nope: 1\n");
    expect(result.ok).toBe(false);
  });
});

describe("restoreDocumentRevision", () => {
  it("restores an old base revision as a new revision", async () => {
    const { base } = await makeApp();
    await saveDocument(storage, base, V1, "v1");
    await tick();
    await saveDocument(storage, base, V2, "v2");
    await tick();

    const history = await storage.listRevisions("base", documentRef(base));
    const v1Revision = history.at(-1)!;
    const result = await restoreDocumentRevision(storage, base, v1Revision.id);

    expect(result).toEqual({ ok: true, text: V1 });
    await expect(storage.getBaseYaml(base.group)).resolves.toBe(V1);
    const after = await storage.listRevisions("base", documentRef(base));
    expect(after).toHaveLength(3);
    expect(after[0].message).toMatch(/^Restored revision from /);
  });

  it("restores an old resume revision", async () => {
    const { resume } = await makeApp();
    await saveDocument(storage, resume, V1);
    await tick();
    await saveDocument(storage, resume, V2);
    await tick();

    const history = await storage.listRevisions("resume", documentRef(resume));
    const result = await restoreDocumentRevision(
      storage,
      resume,
      history.at(-1)!.id,
    );

    expect(result.ok).toBe(true);
    if (resume.kind === "resume") {
      await expect(
        storage.getResumeYaml(resume.group, resume.app),
      ).resolves.toBe(V1);
    }
  });

  it("treats another document's revision as not found", async () => {
    const { base, resume } = await makeApp();
    await saveDocument(storage, base, V1);
    const [baseRevision] = await storage.listRevisions(
      "base",
      documentRef(base),
    );

    const result = await restoreDocumentRevision(
      storage,
      resume,
      baseRevision.id,
    );
    expect(result).toEqual({ ok: false, error: "Revision not found." });
  });

  it("returns not found for an unknown revision id", async () => {
    const { base } = await makeApp();
    const result = await restoreDocumentRevision(storage, base, "missing-id");
    expect(result).toEqual({ ok: false, error: "Revision not found." });
  });

  it("fails visibly when a snapshot no longer validates", async () => {
    const { base } = await makeApp();
    // Simulate schema drift: a revision row whose snapshot predates the
    // current schema and no longer validates.
    const id = crypto.randomUUID();
    storage.db
      .insert(revisions)
      .values({
        id,
        documentKind: "base",
        documentRef: documentRef(base),
        yamlSnapshot: "legacy_field: true\n",
        message: "from an older schema",
      })
      .run();

    const result = await restoreDocumentRevision(storage, base, id);
    expect(result).toEqual({
      ok: false,
      error: "That snapshot no longer validates against the current schema.",
    });
    await expect(storage.getBaseYaml(base.group)).resolves.toBeNull();
  });
});

describe("restoreDocumentRevision — source target", () => {
  const SOURCE_V1 = "basics:\n  name: Jane Doe\n";
  const SOURCE_V2 = "basics:\n  name: Jane Q. Doe\n";

  it("restores an old source revision as a new revision", async () => {
    await storage.saveSourceYaml(SOURCE_V1, "v1");
    await tick();
    await storage.saveSourceYaml(SOURCE_V2, "v2");
    await tick();
    const history = await storage.listRevisions("source", "source");
    const v1 = history.find((r) => r.message === "v1")!;

    const result = await restoreDocumentRevision(storage, { kind: "source" }, v1.id);
    expect(result).toEqual({ ok: true, text: SOURCE_V1 });
    await expect(storage.getSourceYaml()).resolves.toBe(SOURCE_V1);
    const [latest] = await storage.listRevisions("source", "source");
    expect(latest.message).toMatch(/^Restored revision from /);
  });

  it("treats a resume revision as not found", async () => {
    const { base } = await makeApp();
    await saveDocument(storage, base, V1);
    const [baseRevision] = await storage.listRevisions("base", documentRef(base));

    const result = await restoreDocumentRevision(
      storage,
      { kind: "source" },
      baseRevision.id,
    );
    expect(result).toEqual({ ok: false, error: "Revision not found." });
  });
});

describe("promoteResumeToBase", () => {
  it("copies the resume byte-for-byte to the group base with a revision", async () => {
    const { base, resume } = await makeApp();
    if (resume.kind !== "resume") throw new Error("unreachable");
    await saveDocument(storage, resume, V2);

    const result = await promoteResumeToBase(storage, resume.group, resume.app);
    expect(result).toEqual({ ok: true });
    await expect(storage.getBaseYaml(resume.group)).resolves.toBe(V2);
    const [latest] = await storage.listRevisions("base", documentRef(base));
    expect(latest.message).toBe(`Promoted from ${resume.app}`);
  });

  it("makes the promoted base the starting point for the next branch", async () => {
    const { resume } = await makeApp();
    if (resume.kind !== "resume") throw new Error("unreachable");
    await saveDocument(storage, resume, V2);
    await promoteResumeToBase(storage, resume.group, resume.app);

    const next = await storage.createApplication({
      groupSlug: resume.group,
      company: "Globex",
      title: "Platform Engineer",
      jobDescription: "JD",
    });
    await expect(
      storage.getResumeYaml(resume.group, next.slug),
    ).resolves.toBe(V2);
  });

  it("fails when the application has no resume yet", async () => {
    const group = await storage.createGroup("Data Engineer");
    const app = await storage.createApplication({
      groupSlug: group.slug,
      company: "Acme",
      title: "DE",
      jobDescription: "JD",
    });
    const result = await promoteResumeToBase(storage, group.slug, app.slug);
    expect(result).toEqual({
      ok: false,
      error: "This application has no resume yet.",
    });
  });

  it("fails visibly when the resume no longer validates", async () => {
    const { resume } = await makeApp();
    if (resume.kind !== "resume") throw new Error("unreachable");
    // Simulate a hand-edited file that bypassed validation.
    await fs.writeFile(
      path.join(dir, "groups", resume.group, resume.app, "resume.yaml"),
      "nope: 1\n",
    );
    const result = await promoteResumeToBase(storage, resume.group, resume.app);
    expect(result).toEqual({
      ok: false,
      error: "The resume doesn't validate — fix it in the editor first.",
    });
    await expect(storage.getBaseYaml(resume.group)).resolves.toBeNull();
  });
});
