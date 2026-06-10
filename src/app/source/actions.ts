"use server";

import { getStorage, type SaveSourceResult } from "@/lib/storage";

export type RestoreResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

export async function saveSource(text: string): Promise<SaveSourceResult> {
  const storage = await getStorage();
  return storage.saveSourceYaml(text);
}

export async function getRevisionSnapshot(id: string): Promise<string | null> {
  const storage = await getStorage();
  const revision = await storage.getRevision(id);
  return revision?.yamlSnapshot ?? null;
}

/** Restore = save the old snapshot as a new revision (history is never rewritten). */
export async function restoreSourceRevision(id: string): Promise<RestoreResult> {
  const storage = await getStorage();
  const revision = await storage.getRevision(id);
  if (!revision || revision.documentKind !== "source") {
    return { ok: false, error: "Revision not found." };
  }
  const result = await storage.saveSourceYaml(
    revision.yamlSnapshot,
    `Restored revision from ${revision.createdAt.toISOString()}`,
  );
  if (!result.ok) {
    return {
      ok: false,
      error: "That snapshot no longer validates against the current schema.",
    };
  }
  return { ok: true, text: revision.yamlSnapshot };
}
