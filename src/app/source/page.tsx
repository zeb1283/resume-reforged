import { pickDefaultSelection, providerKeyFlags } from "@/lib/llm/models";
import { parseSourceMaterial } from "@/lib/schema/source";
import { listIntakeContainers, listSourceTopics } from "@/lib/schema/source-intake";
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
  const topics = parsed.ok
    ? listSourceTopics(parsed.data).map(({ topic }) => topic)
    : [];
  const providerKeys = providerKeyFlags(settings);

  return (
    <main className="flex min-h-0 flex-1 flex-col p-3.5">
      <SourceEditorClient
        initialText={text}
        revisions={revisions}
        containers={containers}
        topics={topics}
        providerKeys={providerKeys}
        initialSelection={pickDefaultSelection(settings, providerKeys)}
      />
    </main>
  );
}
