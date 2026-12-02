"use server";

import { getStorage } from "@/lib/storage";

/** Raw YAML of any revision (source, base, or resume), for the history viewer. */
export async function getRevisionSnapshot(id: string): Promise<string | null> {
  const storage = await getStorage();
  const revision = await storage.getRevision(id);
  return revision?.yamlSnapshot ?? null;
}
