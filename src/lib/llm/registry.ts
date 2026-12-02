import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import { providerIdSchema, type ProviderId } from "@/lib/schema/settings";
import type { Storage } from "@/lib/storage";
import { isKnownModel } from "./models";

export interface ModelRequest {
  provider: ProviderId;
  model: string;
  apiKey: string;
}

/**
 * BYOK: the key must come from settings. Without this guard the AI SDK
 * factories silently fall back to env vars (ANTHROPIC_API_KEY etc.), which
 * would mask a missing key until a confusing failure later.
 */
export function getLanguageModel({
  provider,
  model,
  apiKey,
}: ModelRequest): LanguageModel {
  if (apiKey.trim() === "") {
    throw new Error(
      `No API key configured for ${provider}. Add one in Settings.`,
    );
  }
  switch (provider) {
    case "anthropic":
      return createAnthropic({ apiKey })(model);
    case "openai":
      return createOpenAI({ apiKey })(model);
    case "google":
      return createGoogleGenerativeAI({ apiKey })(model);
  }
}

export type ResolvedModel =
  | { ok: true; model: LanguageModel }
  | { ok: false; error: string };

/**
 * Untrusted provider/model (request body, action args) → a ready model:
 * validate the provider, check the model is in the catalog, then build it
 * with the stored BYOK key. Every failure is a user-facing error string.
 */
export async function resolveLanguageModel(
  storage: Storage,
  provider: unknown,
  model: unknown,
): Promise<ResolvedModel> {
  const providerParse = providerIdSchema.safeParse(provider);
  if (
    !providerParse.success ||
    typeof model !== "string" ||
    !isKnownModel(providerParse.data, model)
  ) {
    return {
      ok: false,
      error: `Unknown model "${String(model)}" for provider ${String(provider)}.`,
    };
  }
  const settings = await storage.getSettings();
  try {
    return {
      ok: true,
      model: getLanguageModel({
        provider: providerParse.data,
        model,
        apiKey: settings.apiKeys[providerParse.data] ?? "",
      }),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
