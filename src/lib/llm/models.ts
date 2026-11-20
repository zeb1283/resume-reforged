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
 * Model IDs verified against each provider's current docs on 2026-11-20
 * (Anthropic models overview, OpenAI models docs, Gemini API models page).
 * IDs are exact strings — no date suffixes, no invented variants.
 * Claude Fable is deliberately left out (owner's call, 2026-07-04).
 * The @ai-sdk providers detect capabilities (e.g. max output tokens) from the
 * ID string, so a new ID may need a provider bump — check before adding one.
 */
export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    id: "anthropic",
    label: "Anthropic",
    keyPlaceholder: "sk-ant-…",
    models: [
      { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
      { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    ],
    defaultModel: "claude-opus-5-5",
  },
  openai: {
    id: "openai",
    label: "OpenAI",
    keyPlaceholder: "sk-…",
    models: [
      { id: "gpt-6.2-astra", label: "GPT-6.2 Astra" },
      { id: "gpt-6.2-sol", label: "GPT-6.2 Sol" },
      { id: "gpt-6.1-terra", label: "GPT-6.1 Terra" },
    ],
    defaultModel: "gpt-6.2-astra",
  },
  google: {
    id: "google",
    label: "Google",
    keyPlaceholder: "AIza…",
    models: [
      { id: "gemini-4-carbon", label: "Gemini 4 Carbon" },
      { id: "gemini-4-argon", label: "Gemini 4 Argon" },
      { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen" },
    ],
    defaultModel: "gemini-4-argon",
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
