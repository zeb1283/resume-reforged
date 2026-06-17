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
    <main className="mx-auto flex h-dvh max-w-7xl flex-col gap-4 p-8">
      <div>
        <p className="text-muted-foreground text-sm">
          <Link href="/" className="hover:underline">
            Dashboard
          </Link>
          {" / "}
          <Link href={`/groups/${group.slug}`} className="hover:underline">
            {group.name}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">Base resume — {group.name}</h1>
        <p className="text-muted-foreground text-sm">
          The starting point for every new application in this group. Every
          save is a revision.
        </p>
      </div>
      <ResumeEditorClient
        target={{ kind: "base", group: group.slug }}
        initialText={baseYaml}
        revisions={revisions}
      />
    </main>
  );
}
