import { pickDefaultSelection, PROVIDER_LIST } from "@/lib/llm/models";
import type { ProviderId } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { listIntakeContainers } from "@/lib/schema/source-intake";
import { getStorage, SOURCE_DOCUMENT_REF } from "@/lib/storage";
import { SourceEditorClient } from "./source-editor-client";

export const dynamic = "force-dynamic";

export default async function SourcePage() {
  const storage = await getStorage();
  const [text, revisions, settings] = await Promise.all([
    storage.getSourceYaml(),
    storage.listRevisions("source", SOURCE_DOCUMENT_REF),
    storage.getSettings(),
  ]);

  // Intake targets come from the *saved* source; null (invalid/unsaved) keeps
  // the intake button disabled with a hint.
  const parsed = parseSourceMaterial(text);
  const containers = parsed.ok ? listIntakeContainers(parsed.data) : null;
  const providerKeys = Object.fromEntries(
    PROVIDER_LIST.map((p) => [p.id, Boolean(settings.apiKeys[p.id]?.trim())]),
  ) as Record<ProviderId, boolean>;

  return (
    <main className="flex min-h-0 flex-1 flex-col p-3.5">
      <SourceEditorClient
        initialText={text}
        revisions={revisions}
        containers={containers}
        providerKeys={providerKeys}
        initialSelection={pickDefaultSelection(settings, providerKeys)}
      />
    </main>
  );
}
