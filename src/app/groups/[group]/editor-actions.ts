"use server";

import type { DocumentTarget, RestoreDocumentResult } from "@/lib/storage";
import {
  getStorage,
  restoreDocumentRevision,
  saveDocument,
  type SaveYamlResult,
} from "@/lib/storage";

export async function saveResumeDocument(
  target: DocumentTarget,
  text: string,
): Promise<SaveYamlResult> {
  const storage = await getStorage();
  return saveDocument(storage, target, text);
}

export async function getRevisionSnapshot(id: string): Promise<string | null> {
  const storage = await getStorage();
  const revision = await storage.getRevision(id);
  return revision?.yamlSnapshot ?? null;
}

export async function restoreResumeDocument(
  target: DocumentTarget,
  id: string,
): Promise<RestoreDocumentResult> {
  const storage = await getStorage();
  return restoreDocumentRevision(storage, target, id);
}
