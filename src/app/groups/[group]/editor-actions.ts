"use server";

import { isKnownModel } from "@/lib/llm/models";
import { trimResumeToFit } from "@/lib/llm/pipeline";
import type {
  ProvenanceFlag,
  SkillProvenanceFlag,
} from "@/lib/llm/provenance";
import { getLanguageModel } from "@/lib/llm/registry";
import { autoFitToOnePage } from "@/lib/render/autofit";
import { renderResume } from "@/lib/render/resume";
import { parseResume } from "@/lib/schema/resume";
import { providerIdSchema, type ProviderId } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import type { DocumentTarget, RestoreDocumentResult } from "@/lib/storage";
import {
  getDocument,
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

export type TrimToFitResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

const AUTOFIT_ERRORS = {
  "no-resume": "There's no resume to fit yet.",
  invalid: "The resume doesn't validate — fix it before fitting.",
  "already-fits": "This resume already fits on one page.",
  "cannot-fit":
    "Spacing alone can't get this onto one page — try trimming with AI.",
} as const;

/**
 * Auto-fit (no LLM): nudge `meta.style.density` down until the resume fits one
 * page, saving the result as a revision. Returns the new YAML so the editor can
 * swap it in. The cheap first resort before spending API budget on a trim.
 */
export async function autoFitResume(
  target: DocumentTarget,
): Promise<TrimToFitResult> {
  const storage = await getStorage();
  const result = await autoFitToOnePage(storage, target);
  return result.ok
    ? { ok: true, text: result.text }
    : { ok: false, error: AUTOFIT_ERRORS[result.reason] };
}

export type TrimWithAiResult =
  | {
      ok: true;
      text: string;
      provenance: ProvenanceFlag[];
      skillFlags: SkillProvenanceFlag[];
    }
  | { ok: false; error: string };

/**
 * LLM "trim to fit": tighten and drop bullets to reach one page, preserving
 * provenance, then save as a revision. Returns the new YAML and any bullets
 * that no longer trace to source so the editor can warn about them.
 */
export async function trimResumeWithAi(
  target: DocumentTarget,
  provider: ProviderId,
  model: string,
): Promise<TrimWithAiResult> {
  const providerParse = providerIdSchema.safeParse(provider);
  if (!providerParse.success || !isKnownModel(provider, model)) {
    return { ok: false, error: "Unknown model." };
  }

  const storage = await getStorage();
  const text = await getDocument(storage, target);
  if (text === null) return { ok: false, error: "There's no resume yet." };
  const parsed = parseResume(text);
  if (!parsed.ok) {
    return {
      ok: false,
      error: "The resume doesn't validate — fix it before trimming.",
    };
  }

  const { pageCount, exceedsOnePage } = renderResume(parsed.data);
  if (!exceedsOnePage) {
    return { ok: false, error: "This resume already fits on one page." };
  }

  const [sourceText, settings] = await Promise.all([
    storage.getSourceYaml(),
    storage.getSettings(),
  ]);
  const source = parseSourceMaterial(sourceText);
  if (!source.ok) {
    return {
      ok: false,
      error: "Your source material is invalid — fix it in the source editor.",
    };
  }
  // Only application resumes have a job description to prioritize against.
  const jobDescription =
    target.kind === "resume"
      ? await storage.getJobDescription(target.group, target.app)
      : undefined;

  let languageModel;
  try {
    languageModel = getLanguageModel({
      provider,
      model,
      apiKey: settings.apiKeys[provider] ?? "",
    });
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }

  let result;
  try {
    result = await trimResumeToFit({
      model: languageModel,
      resume: parsed.data,
      source: source.data,
      jobDescription,
      pageCount,
    });
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Trimming failed unexpectedly.",
    };
  }

  const saved = await saveDocument(
    storage,
    target,
    result.yaml,
    `Trimmed to fit with ${provider}/${model}`,
  );
  if (!saved.ok) {
    return { ok: false, error: "The trimmed resume failed validation on save." };
  }
  return {
    ok: true,
    text: result.yaml,
    provenance: result.provenance,
    skillFlags: result.skillFlags,
  };
}
