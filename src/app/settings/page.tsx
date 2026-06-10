import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getStorage } from "@/lib/storage";
import { maskApiKey } from "@/lib/storage/mask";
import { removeAnthropicKey, saveAnthropicKey } from "./actions";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const storage = await getStorage();
  const settings = await storage.getSettings();
  const anthropicKey = settings.apiKeys.anthropic;

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-8">
      <h1 className="text-2xl font-semibold">Settings</h1>
      <Card>
        <CardHeader>
          <CardTitle>API keys</CardTitle>
          <CardDescription>
            Keys are stored in config.json inside your data directory and never
            leave this machine.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {anthropicKey ? (
            <div className="flex items-center justify-between gap-4 rounded-md border px-3 py-2">
              <div className="flex flex-col">
                <span className="text-sm font-medium">Anthropic</span>
                <span className="text-muted-foreground font-mono text-sm">
                  {maskApiKey(anthropicKey)}
                </span>
              </div>
              <form action={removeAnthropicKey}>
                <Button type="submit" variant="outline" size="sm">
                  Remove
                </Button>
              </form>
            </div>
          ) : null}
          <form action={saveAnthropicKey} className="flex flex-col gap-2">
            <Label htmlFor="apiKey">
              {anthropicKey ? "Replace Anthropic API key" : "Anthropic API key"}
            </Label>
            <div className="flex gap-2">
              <Input
                id="apiKey"
                name="apiKey"
                type="password"
                placeholder="sk-ant-…"
                autoComplete="off"
              />
              <Button type="submit">Save</Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
