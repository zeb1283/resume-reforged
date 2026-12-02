"use server";

import { z } from "zod";
import {
  appendSourceBullets,
  draftBulletSchema,
  intakeTargetLabel,
  intakeTargetSchema,
  type DraftBullet,
  type IntakeTarget,
} from "@/lib/schema/source-intake";
import {
  getStorage,
  restoreDocumentRevision,
  type RestoreDocumentResult,
  type SaveYamlResult,
} from "@/lib/storage";

export async function saveSource(text: string): Promise<SaveYamlResult> {
  const storage = await getStorage();
  return storage.saveSourceYaml(text);
}

/** Restore = save the old snapshot as a new revision (history is never rewritten). */
export async function restoreSourceRevision(
  id: string,
): Promise<RestoreDocumentResult> {
  const storage = await getStorage();
  return restoreDocumentRevision(storage, { kind: "source" }, id);
}

export type IntakeAcceptResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

/**
 * M16 intake accept: append reviewed bullets (fresh ids minted in the pure
 * append) to the chosen container in the *saved* source.yaml, and save through
 * the normal revision-recording path. Returns the new document text so the
 * editor can adopt it.
 */
export async function acceptIntakeBullets(
  target: IntakeTarget,
  bullets: DraftBullet[],
): Promise<IntakeAcceptResult> {
  const parsedTarget = intakeTargetSchema.safeParse(target);
  const parsedBullets = z.array(draftBulletSchema).min(1).safeParse(bullets);
  if (!parsedTarget.success || !parsedBullets.success) {
    return { ok: false, error: "Invalid intake payload." };
  }

  const storage = await getStorage();
  const text = await storage.getSourceYaml();
  const appended = appendSourceBullets(
    text,
    parsedTarget.data,
    parsedBullets.data,
  );
  if (!appended.ok) return appended;

  const count = parsedBullets.data.length;
  const saved = await storage.saveSourceYaml(
    appended.text,
    `Intake: added ${count} bullet${count === 1 ? "" : "s"} to ${intakeTargetLabel(parsedTarget.data)}`,
  );
  if (!saved.ok) {
    return {
      ok: false,
      error: "The updated source material failed validation.",
    };
  }
  return { ok: true, text: appended.text };
}
