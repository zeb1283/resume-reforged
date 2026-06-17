import Link from "next/link";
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
    <main className="mx-auto flex h-dvh max-w-6xl flex-col gap-4 p-8">
      <div>
        <Link
          href="/"
          className="text-muted-foreground text-sm hover:underline"
        >
          ← Dashboard
        </Link>
        <h1 className="text-2xl font-semibold">Source material</h1>
        <p className="text-muted-foreground text-sm">
          Everything you have ever done, in one YAML file. Tailored resumes
          only ever select from here. Every save is a revision.
        </p>
      </div>
      <SourceEditorClient initialText={text} revisions={revisions} />
    </main>
  );
}
