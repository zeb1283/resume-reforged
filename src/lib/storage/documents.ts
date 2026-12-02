import type { SaveYamlResult, Storage } from "./types";
import {
  baseDocumentRef,
  resumeDocumentRef,
  SOURCE_DOCUMENT_REF,
} from "./types";

/**
 * A saveable resume-shaped document: a group's base resume or an
 * application's tailored resume. Serializable so it can cross the
 * server-action boundary.
 */
export type DocumentTarget =
  | { kind: "base"; group: string }
  | { kind: "resume"; group: string; app: string };

/**
 * Anything with revision history that can be restored: a resume-shaped
 * DocumentTarget or the source material. Kept separate from DocumentTarget,
 * which is the resume-shaped save target trim/autofit rely on.
 */
export type RestorableTarget = DocumentTarget | { kind: "source" };

export type RestoreDocumentResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

export type PromoteToBaseResult =
  | { ok: true }
  | { ok: false; error: string };

export function documentRef(target: DocumentTarget): string {
  return target.kind === "base"
    ? baseDocumentRef(target.group)
    : resumeDocumentRef(target.group, target.app);
}

export function saveDocument(
  storage: Storage,
  target: DocumentTarget,
  text: string,
  message?: string | null,
): Promise<SaveYamlResult> {
  return target.kind === "base"
    ? storage.saveBaseYaml(target.group, text, message)
    : storage.saveResumeYaml(target.group, target.app, text, message);
}

/** Current raw text of a target document, or null if it doesn't exist yet. */
export function getDocument(
  storage: Storage,
  target: DocumentTarget,
): Promise<string | null> {
  return target.kind === "base"
    ? storage.getBaseYaml(target.group)
    : storage.getResumeYaml(target.group, target.app);
}

/**
 * Restore = save the old snapshot as a new revision (history is never
 * rewritten). The revision must belong to the target document — restoring
 * another document's snapshot is treated as "not found".
 */
export async function restoreDocumentRevision(
  storage: Storage,
  target: RestorableTarget,
  revisionId: string,
): Promise<RestoreDocumentResult> {
  const revision = await storage.getRevision(revisionId);
  const ref =
    target.kind === "source" ? SOURCE_DOCUMENT_REF : documentRef(target);
  if (
    !revision ||
    revision.documentKind !== target.kind ||
    revision.documentRef !== ref
  ) {
    return { ok: false, error: "Revision not found." };
  }
  const message = `Restored revision from ${revision.createdAt.toISOString()}`;
  const result =
    target.kind === "source"
      ? await storage.saveSourceYaml(revision.yamlSnapshot, message)
      : await saveDocument(storage, target, revision.yamlSnapshot, message);
  if (!result.ok) {
    return {
      ok: false,
      error: "That snapshot no longer validates against the current schema.",
    };
  }
  return { ok: true, text: revision.yamlSnapshot };
}

/**
 * "Update group base from this resume": copy an application's resume.yaml
 * byte-for-byte to its group's base.yaml (same semantics as branching, in
 * reverse). The previous base stays recoverable via base revision history.
 */
export async function promoteResumeToBase(
  storage: Storage,
  groupSlug: string,
  appSlug: string,
): Promise<PromoteToBaseResult> {
  const text = await storage.getResumeYaml(groupSlug, appSlug);
  if (text === null) {
    return { ok: false, error: "This application has no resume yet." };
  }
  const result = await storage.saveBaseYaml(
    groupSlug,
    text,
    `Promoted from ${appSlug}`,
  );
  if (!result.ok) {
    return {
      ok: false,
      error: "The resume doesn't validate — fix it in the editor first.",
    };
  }
  return { ok: true };
}
