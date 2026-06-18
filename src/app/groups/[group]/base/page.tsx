import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ResumeEditorClient } from "@/components/editor/resume-editor-client";
import { baseDocumentRef, getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function BaseEditorPage({
  params,
}: {
  params: Promise<{ group: string }>;
}) {
  const { group: groupSlug } = await params;
  const storage = await getStorage();
  const group = await storage.getGroup(groupSlug);
  if (!group) notFound();
  const baseYaml = await storage.getBaseYaml(group.slug);
  // No base yet — nothing to edit; the group page explains how one appears.
  if (baseYaml === null) redirect(`/groups/${group.slug}`);
  const revisions = await storage.listRevisions(
    "base",
    baseDocumentRef(group.slug),
  );

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 p-3.5">
      <div className="flex items-center gap-3">
        <h1 className="text-forge-heading text-[15px] font-semibold tracking-[-0.01em]">
          Base resume — {group.name}
        </h1>
        <Link
          href={`/groups/${group.slug}`}
          className="text-forge-ghost hover:text-forge-muted font-mono text-[11px]"
        >
          ← {group.slug}
        </Link>
      </div>
      <ResumeEditorClient
        target={{ kind: "base", group: group.slug }}
        initialText={baseYaml}
        revisions={revisions}
      />
    </main>
  );
}
