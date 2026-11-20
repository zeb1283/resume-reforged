"use server";

import { revalidatePath } from "next/cache";
import { extractJobKeywords } from "@/lib/llm/keywords";
import { isKnownModel } from "@/lib/llm/models";
import { getLanguageModel } from "@/lib/llm/registry";
import { hashText } from "@/lib/schema/keywords";
import { providerIdSchema, type ProviderId } from "@/lib/schema/settings";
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
  const providerParse = providerIdSchema.safeParse(provider);
  if (!providerParse.success || !isKnownModel(provider, model)) {
    return { ok: false, error: "Unknown model." };
  }

  const storage = await getStorage();
  const jobDescription = await storage.getJobDescription(groupSlug, appSlug);
  if (jobDescription.trim() === "") {
    return {
      ok: false,
      error: "This application has no job description — add one first.",
    };
  }

  const settings = await storage.getSettings();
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

  let extracted;
  try {
    extracted = await extractJobKeywords({
      model: languageModel,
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
