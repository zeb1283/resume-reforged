import { PROVIDER_LIST } from "@/lib/llm/models";
import type { ProviderId } from "@/lib/schema/settings";

/**
 * The `<optgroup>` list for a provider/model picker: one group per provider,
 * option values are `"provider:model"`, and models of a provider with no API
 * key are suffixed so the user sees why Generate/Extract/Trim stays disabled.
 * Each caller owns its `<select>` (state, sizing, disabled).
 */
export function ModelOptions({
  providerKeys,
}: {
  providerKeys: Record<ProviderId, boolean>;
}) {
  return PROVIDER_LIST.map((providerInfo) => (
    <optgroup key={providerInfo.id} label={providerInfo.label}>
      {providerInfo.models.map((modelOption) => (
        <option
          key={modelOption.id}
          value={`${providerInfo.id}:${modelOption.id}`}
        >
          {modelOption.label}
          {providerKeys[providerInfo.id] ? "" : " — no API key"}
        </option>
      ))}
    </optgroup>
  ));
}
