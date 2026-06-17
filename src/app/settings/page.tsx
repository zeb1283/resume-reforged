import Link from "next/link";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SubmitButton } from "@/components/ui/submit-button";
import { PROVIDER_LIST, PROVIDERS } from "@/lib/llm/models";
import { getStorage } from "@/lib/storage";
import { maskApiKey } from "@/lib/storage/mask";
import { removeApiKey, saveApiKey, saveDefaultModel } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const storage = await getStorage();
  const settings = await storage.getSettings();
  const defaultModel = settings.defaultModel;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-8">
      <div>
        <Link
          href="/"
          className="text-muted-foreground text-sm hover:underline"
        >
          ← Dashboard
        </Link>
        <h1 className="text-2xl font-semibold">Settings</h1>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>API keys</CardTitle>
          <CardDescription>
            Keys are stored in config.json inside your data directory and never
            leave this machine.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {PROVIDER_LIST.map((provider) => {
            const key = settings.apiKeys[provider.id];
            return (
              <div key={provider.id} className="flex flex-col gap-2">
                {key ? (
                  <div className="flex items-center justify-between gap-4 rounded-md border px-3 py-2">
                    <div className="flex flex-col">
                      <span className="text-sm font-medium">
                        {provider.label}
                      </span>
                      <span className="text-muted-foreground font-mono text-sm">
                        {maskApiKey(key)}
                      </span>
                    </div>
                    <form action={removeApiKey}>
                      <input
                        type="hidden"
                        name="provider"
                        value={provider.id}
                      />
                      <SubmitButton variant="outline" size="sm">
                        Remove
                      </SubmitButton>
                    </form>
                  </div>
                ) : null}
                <form action={saveApiKey} className="flex flex-col gap-2">
                  <input type="hidden" name="provider" value={provider.id} />
                  <Label htmlFor={`apiKey-${provider.id}`}>
                    {key
                      ? `Replace ${provider.label} API key`
                      : `${provider.label} API key`}
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id={`apiKey-${provider.id}`}
                      name="apiKey"
                      type="password"
                      placeholder={provider.keyPlaceholder}
                      autoComplete="off"
                    />
                    <SubmitButton>Save</SubmitButton>
                  </div>
                </form>
              </div>
            );
          })}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Default model</CardTitle>
          <CardDescription>
            Used as the preselected provider and model when tailoring a resume.
            You can still pick a different one per generation.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {defaultModel ? (
            <p className="text-sm">
              Current default:{" "}
              <span className="font-medium">
                {PROVIDERS[defaultModel.provider].label}
              </span>{" "}
              — <span className="font-mono">{defaultModel.model}</span>
            </p>
          ) : (
            <p className="text-muted-foreground text-sm">
              No default selected yet.
            </p>
          )}
          <form action={saveDefaultModel} className="flex gap-2">
            <select
              name="defaultModel"
              defaultValue={
                defaultModel
                  ? `${defaultModel.provider}:${defaultModel.model}`
                  : ""
              }
              className="border-input bg-background h-9 flex-1 rounded-md border px-3 text-sm"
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
                      {model.id === provider.defaultModel ? " (recommended)" : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
            <SubmitButton>Save</SubmitButton>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
