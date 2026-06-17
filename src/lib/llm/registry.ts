import { createAnthropic } from "@ai-sdk/anthropic";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import type { LanguageModel } from "ai";
import type { ProviderId } from "@/lib/schema/settings";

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
