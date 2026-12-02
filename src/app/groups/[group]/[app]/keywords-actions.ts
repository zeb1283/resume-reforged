"use server";

import { revalidatePath } from "next/cache";
import { extractJobKeywords } from "@/lib/llm/keywords";
import { resolveLanguageModel } from "@/lib/llm/registry";
import { hashText } from "@/lib/schema/keywords";
import type { ProviderId } from "@/lib/schema/settings";
import { getStorage } from "@/lib/storage";

export type ExtractKeywordsResult =
  | { ok: true }
  | { ok: false; error: string };

/**
 * Extract JD keywords for an application and persist keywords.json. One
 * non-streaming BYOK call — a server action, not an API route. Coverage
 * (matched/missing) is never stored; it's recomputed on every page read.
 */
export async function extractJobKeywordsAction(
  groupSlug: string,
  appSlug: string,
  provider: ProviderId,
  model: string,
): Promise<ExtractKeywordsResult> {
  const storage = await getStorage();
  const resolved = await resolveLanguageModel(storage, provider, model);
  if (!resolved.ok) return { ok: false, error: resolved.error };

  const jobDescription = await storage.getJobDescription(groupSlug, appSlug);
  if (jobDescription.trim() === "") {
    return {
      ok: false,
      error: "This application has no job description — add one first.",
    };
  }

  let extracted;
  try {
    extracted = await extractJobKeywords({
      model: resolved.model,
      jobDescription,
    });
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Keyword extraction failed unexpectedly.",
    };
  }

  await storage.saveJobKeywords(groupSlug, appSlug, {
    jobHash: hashText(jobDescription),
    extractedAt: new Date().toISOString(),
    provider,
    model,
    hard: extracted.hard,
    soft: extracted.soft,
  });
  revalidatePath(`/groups/${groupSlug}/${appSlug}`);
  return { ok: true };
}
