import {
  PROVIDER_IDS,
  type ProviderId,
  type Settings,
} from "@/lib/schema/settings";

export interface ModelOption {
  /** Exact model ID string as the provider's API expects it. Never modify. */
  id: string;
  label: string;
}

export interface ProviderInfo {
  id: ProviderId;
  label: string;
  keyPlaceholder: string;
  models: ModelOption[];
  /** The model offered as the default pick for this provider. */
  defaultModel: string;
}

/**
 * Model IDs verified against each provider's current docs on 2026-07-04
 * (Anthropic models overview, OpenAI models docs, Gemini API models/changelog).
 * IDs are exact strings — no date suffixes, no invented variants.
 * Claude Fable 5 is deliberately left out (owner's call, 2026-07-04).
 */
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    keyPlaceholder: "sk-ant-…",
    models: [
      { id: "claude-opus-4-8", label: "Claude Opus 4.8" },
      { id: "claude-sonnet-5", label: "Claude Sonnet 5" },
      { id: "claude-haiku-4-5", label: "Claude Haiku 4.5" },
    ],
    defaultModel: "claude-opus-4-8",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    keyPlaceholder: "sk-…",
    models: [
      { id: "gpt-5.5", label: "GPT-5.5" },
      { id: "gpt-5.4", label: "GPT-5.4" },
      { id: "gpt-5.4-mini", label: "GPT-5.4 mini" },
    ],
    defaultModel: "gpt-5.5",
  },
  google: {
    id: "google",
    label: "Google",
    keyPlaceholder: "AIza…",
    models: [
      { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash" },
      { id: "gemini-3.1-pro-preview", label: "Gemini 3.1 Pro (preview)" },
      { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite" },
    ],
    defaultModel: "gemini-3.5-flash",
  },
};

export const PROVIDER_LIST: ProviderInfo[] = PROVIDER_IDS.map(
  (id) => PROVIDERS[id],
);

export function isKnownModel(provider: ProviderId, model: string): boolean {
  return PROVIDERS[provider].models.some((m) => m.id === model);
}

/**
 * Which providers have a non-blank API key — booleans only, safe to pass to
 * client components (the keys themselves never leave the server).
 */
export function providerKeyFlags(
  settings: Settings,
): Record<ProviderId, boolean> {
  return Object.fromEntries(
    PROVIDER_LIST.map((p) => [p.id, Boolean(settings.apiKeys[p.id]?.trim())]),
  ) as Record<ProviderId, boolean>;
}

/**
 * The "provider:model" to preselect in a model picker: the user's remembered
 * default when it's still valid, else the first provider with a key, else
 * Anthropic. Shared by the tailor panel and the editor's trim control.
 */
export function pickDefaultSelection(
  settings: Settings,
  providerKeys: Record<ProviderId, boolean>,
): string {
  const remembered = settings.defaultModel;
  if (remembered && isKnownModel(remembered.provider, remembered.model)) {
    return `${remembered.provider}:${remembered.model}`;
  }
  const withKey = PROVIDER_LIST.find((p) => providerKeys[p.id]);
  const provider = withKey ?? PROVIDERS.anthropic;
  return `${provider.id}:${provider.defaultModel}`;
}
