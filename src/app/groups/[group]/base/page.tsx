import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ResumeEditorClient } from "@/components/editor/resume-editor-client";
import { PROVIDER_LIST, pickDefaultSelection } from "@/lib/llm/models";
import type { ProviderId } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { baseDocumentRef, getStorage } from "@/lib/storage";
import { pdfDownloadName } from "@/lib/utils";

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
  const [revisions, settings, sourceYaml] = await Promise.all([
    storage.listRevisions("base", baseDocumentRef(group.slug)),
    storage.getSettings(),
    storage.getSourceYaml(),
  ]);
  const source = parseSourceMaterial(sourceYaml);
  const providerKeys = Object.fromEntries(
    PROVIDER_LIST.map((p) => [p.id, Boolean(settings.apiKeys[p.id]?.trim())]),
  ) as Record<ProviderId, boolean>;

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
        providerKeys={providerKeys}
        initialSelection={pickDefaultSelection(settings, providerKeys)}
        source={source.ok ? source.data : null}
        downloadName={pdfDownloadName(group.name, "base")}
      />
    </main>
  );
}
