import os from "node:os";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { PageHeader } from "@/components/forge";
import { PROVIDER_LIST, PROVIDERS } from "@/lib/llm/models";
import { getStorage } from "@/lib/storage";
import { maskApiKey } from "@/lib/storage/mask";
import { dataDir } from "@/lib/storage/paths";
import { removeApiKey, saveApiKey, saveDefaultModel } from "./actions";

export const dynamic = "force-dynamic";

function displayDir(dir: string): string {
  const home = os.homedir();
  return dir.startsWith(home) ? `~${dir.slice(home.length)}` : dir;
}

export default async function SettingsPage() {
  const storage = await getStorage();
  const settings = await storage.getSettings();
  const defaultModel = settings.defaultModel;

  return (
    <main className="flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[640px] flex-col gap-[18px] px-8 py-9">
        <PageHeader title="Settings" />

        {/* API keys */}
        <div className="border-border bg-card rounded-lg border">
          <div className="px-5 pt-4">
            <div className="forge-micro text-forge-ghost">API keys</div>
            <p className="text-forge-faint mt-1.5 text-[12.5px] leading-[1.55]">
              Stored in config.json inside your data directory — they never
              leave this machine.
            </p>
          </div>
          <div className="flex flex-col gap-3 px-5 pt-4 pb-5">
            {PROVIDER_LIST.map((provider) => {
              const key = settings.apiKeys[provider.id];
              return (
                <div key={provider.id} className="flex flex-col gap-2.5">
                  {key ? (
                    <div className="bg-forge-inset border-input flex items-center gap-3 rounded-[7px] border px-3.5 py-3">
                      <div className="flex-1">
                        <div className="text-forge-heading text-[13px] font-medium">
                          {provider.label}
                        </div>
                        <div className="text-forge-ghost mt-0.5 font-mono text-[11.5px]">
                          {maskApiKey(key)}
                        </div>
                      </div>
                      <span className="text-forge-green border-forge-border-green bg-forge-green-tint rounded-full border px-[9px] py-[3px] font-mono text-[9.5px] tracking-[0.08em]">
                        ACTIVE
                      </span>
                      <form action={removeApiKey}>
                        <input
                          type="hidden"
                          name="provider"
                          value={provider.id}
                        />
                        <SubmitButton
                          variant="link"
                          size="sm"
                          className="text-forge-faint hover:text-forge-warn-text px-0 font-mono text-[10.5px] no-underline hover:no-underline"
                        >
                          remove
                        </SubmitButton>
                      </form>
                    </div>
                  ) : null}
                  <form
                    action={saveApiKey}
                    className="flex flex-col gap-2"
                  >
                    <input
                      type="hidden"
                      name="provider"
                      value={provider.id}
                    />
                    <Label
                      htmlFor={`apiKey-${provider.id}`}
                      className="sr-only"
                    >
                      {key
                        ? `Replace ${provider.label} API key`
                        : `${provider.label} API key`}
                    </Label>
                    <div className="flex gap-2.5">
                      <Input
                        id={`apiKey-${provider.id}`}
                        name="apiKey"
                        type="password"
                        placeholder={
                          key
                            ? `Replace ${provider.label} key — ${provider.keyPlaceholder}`
                            : `${provider.label} API key — ${provider.keyPlaceholder}`
                        }
                        autoComplete="off"
                        className="font-mono text-[11.5px]"
                      />
                      <SubmitButton variant="outline">Save</SubmitButton>
                    </div>
                  </form>
                </div>
              );
            })}
          </div>
        </div>

        {/* Default model */}
        <div className="border-border bg-card rounded-lg border">
          <div className="px-5 pt-4">
            <div className="forge-micro text-forge-ghost">Default model</div>
            <p className="text-forge-faint mt-1.5 text-[12.5px] leading-[1.55]">
              Preselected when tailoring — you can still pick a different model
              per generation.
            </p>
          </div>
          <div className="flex flex-col gap-2.5 px-5 pt-3.5 pb-5">
            {defaultModel ? (
              <p className="text-forge-body text-[13px]">
                Current default:{" "}
                <span className="font-medium">
                  {PROVIDERS[defaultModel.provider].label}
                </span>{" "}
                — <span className="font-mono">{defaultModel.model}</span>
              </p>
            ) : (
              <p className="text-forge-faint text-[13px]">
                No default selected yet.
              </p>
            )}
            <form action={saveDefaultModel} className="flex gap-2.5">
              <select
                name="defaultModel"
                defaultValue={
                  defaultModel
                    ? `${defaultModel.provider}:${defaultModel.model}`
                    : ""
                }
                className="border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-9 flex-1 rounded-md border px-3 font-mono text-[12px] outline-none"
              >
                <option value="" disabled>
                  Choose a model…
                </option>
                {PROVIDER_LIST.map((provider) => (
                  <optgroup key={provider.id} label={provider.label}>
                    {provider.models.map((model) => (
                      <option
                        key={model.id}
                        value={`${provider.id}:${model.id}`}
                      >
                        {model.label}
                        {model.id === provider.defaultModel
                          ? " (recommended)"
                          : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <SubmitButton variant="outline">Save</SubmitButton>
            </form>
          </div>
        </div>

        {/* Data directory */}
        <div className="border-border bg-card rounded-lg border">
          <div className="px-5 pt-4">
            <div className="forge-micro text-forge-ghost">Data directory</div>
          </div>
          <div className="flex flex-wrap items-center gap-3 px-5 pt-3 pb-5">
            <span className="bg-forge-inset border-input text-forge-heading rounded-md border px-3.5 py-2 font-mono text-[11.5px]">
              {displayDir(dataDir())}
            </span>
            <span className="text-forge-faint text-[12px]">
              YAML, revisions and finalized PDFs live here — point it at a git
              repo if you want.
            </span>
          </div>
        </div>
      </div>
    </main>
  );
}
