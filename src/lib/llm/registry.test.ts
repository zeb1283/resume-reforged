import { describe, expect, it, vi } from "vitest";
import { PROVIDER_IDS } from "@/lib/schema/settings";
import {
  isKnownModel,
  PROVIDER_LIST,
  PROVIDERS,
  providerKeyFlags,
} from "./models";
import type { Settings } from "@/lib/schema/settings";
import type { Storage } from "@/lib/storage";
import { getLanguageModel, resolveLanguageModel } from "./registry";

describe("model catalog", () => {
  it("covers every provider id", () => {
    expect(PROVIDER_LIST.map((p) => p.id)).toEqual([...PROVIDER_IDS]);
  });

  it("each provider's default model is one of its listed models", () => {
    for (const provider of PROVIDER_LIST) {
      expect(provider.models.length).toBeGreaterThan(0);
      expect(provider.models.map((m) => m.id)).toContain(
        provider.defaultModel,
      );
    }
  });

  it("isKnownModel accepts catalog models and rejects others", () => {
    expect(isKnownModel("anthropic", "claude-opus-5-5")).toBe(true);
    expect(isKnownModel("anthropic", "gpt-6.2-astra")).toBe(false);
    expect(isKnownModel("openai", "claude-opus-5-5")).toBe(false);
  });

  // The spec pins exact model IDs (verified 2026-11-20). This guards against
  // accidental "helpful" edits like appending date suffixes.
  it("pins the exact Anthropic model ids", () => {
    expect(PROVIDERS.anthropic.models.map((m) => m.id)).toEqual([
      "claude-opus-5-5",
      "claude-sonnet-5-5",
      "claude-haiku-5-5",
    ]);
  });
});

describe("providerKeyFlags", () => {
  it("flags only providers with a non-blank key", () => {
    expect(
      providerKeyFlags({ apiKeys: { anthropic: "sk-ant-x", openai: "   " } }),
    ).toEqual({ anthropic: true, openai: false, google: false });
  });
});

describe("getLanguageModel", () => {
  it("builds a model instance per provider with the exact model id", () => {
    for (const provider of PROVIDER_LIST) {
      const model = getLanguageModel({
        provider: provider.id,
        model: provider.defaultModel,
        apiKey: "test-key",
      });
      expect(model).toMatchObject({ modelId: provider.defaultModel });
      expect(model).toHaveProperty("provider");
    }
  });

  it("routes each provider id to its own AI SDK provider", () => {
    const anthropic = getLanguageModel({
      provider: "anthropic",
      model: "claude-opus-5-5",
      apiKey: "k",
    });
    const openai = getLanguageModel({
      provider: "openai",
      model: "gpt-6.2-astra",
      apiKey: "k",
    });
    const google = getLanguageModel({
      provider: "google",
      model: "gemini-4-argon",
      apiKey: "k",
    });
    const providerNames = [anthropic, openai, google].map(
      (m) => (m as { provider: string }).provider,
    );
    expect(providerNames[0]).toContain("anthropic");
    expect(providerNames[1]).toContain("openai");
    expect(providerNames[2]).toContain("google");
    expect(new Set(providerNames).size).toBe(3);
  });

  it("rejects a missing API key instead of falling back to env vars", () => {
    expect(() =>
      getLanguageModel({
        provider: "anthropic",
        model: "claude-opus-5-5",
        apiKey: "",
      }),
    ).toThrow(/Settings/);
    expect(() =>
      getLanguageModel({
        provider: "openai",
        model: "gpt-6.2-astra",
        apiKey: "   ",
      }),
    ).toThrow(/openai/);
  });
});

describe("resolveLanguageModel", () => {
  function storageWith(apiKeys: Settings["apiKeys"]) {
    const getSettings = vi.fn(async (): Promise<Settings> => ({ apiKeys }));
    return { storage: { getSettings } as unknown as Storage, getSettings };
  }

  it("rejects an unknown provider without reading settings", async () => {
    const { storage, getSettings } = storageWith({ anthropic: "sk-ant-1" });
    await expect(
      resolveLanguageModel(storage, "mistral", "claude-opus-5-5"),
    ).resolves.toEqual({
      ok: false,
      error: 'Unknown model "claude-opus-5-5" for provider mistral.',
    });
    expect(getSettings).not.toHaveBeenCalled();
  });

  it("rejects a model outside the provider's catalog", async () => {
    const { storage, getSettings } = storageWith({ anthropic: "sk-ant-1" });
    await expect(
      resolveLanguageModel(storage, "anthropic", "gpt-6.2-astra"),
    ).resolves.toEqual({
      ok: false,
      error: 'Unknown model "gpt-6.2-astra" for provider anthropic.',
    });
    expect(getSettings).not.toHaveBeenCalled();
  });

  it("reports a missing key with the Settings hint", async () => {
    const { storage } = storageWith({});
    const resolved = await resolveLanguageModel(
      storage,
      "anthropic",
      "claude-opus-5-5",
    );
    expect(resolved).toEqual({
      ok: false,
      error: "No API key configured for anthropic. Add one in Settings.",
    });
  });

  it("builds the model with the stored key", async () => {
    const { storage } = storageWith({ anthropic: "sk-ant-1" });
    const resolved = await resolveLanguageModel(
      storage,
      "anthropic",
      "claude-opus-5-5",
    );
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.model).toMatchObject({ modelId: "claude-opus-5-5" });
    }
  });
});
