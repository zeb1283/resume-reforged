import { getStorage, SOURCE_DOCUMENT_REF } from "@/lib/storage";
import { SourceEditorClient } from "./source-editor-client";

export const dynamic = "force-dynamic";

export default async function SourcePage() {
  const storage = await getStorage();
  const [text, revisions] = await Promise.all([
    storage.getSourceYaml(),
    storage.listRevisions("source", SOURCE_DOCUMENT_REF),
  ]);

  return (
    <main className="flex min-h-0 flex-1 flex-col p-3.5">
      <SourceEditorClient initialText={text} revisions={revisions} />
    </main>
  );
}
