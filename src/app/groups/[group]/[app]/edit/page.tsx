import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ResumeEditorClient } from "@/components/editor/resume-editor-client";
import { PROVIDER_LIST, pickDefaultSelection } from "@/lib/llm/models";
import type { ProviderId } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { getStorage, resumeDocumentRef } from "@/lib/storage";
import { pdfDownloadName } from "@/lib/utils";

export const dynamic = "force-dynamic";

export default async function ResumeEditorPage({
  params,
}: {
  params: Promise<{ group: string; app: string }>;
}) {
  const { group: groupSlug, app: appSlug } = await params;
  const storage = await getStorage();
  const [group, application] = await Promise.all([
    storage.getGroup(groupSlug),
    storage.getApplication(groupSlug, appSlug),
  ]);
  if (!group || !application) notFound();
  const resumeYaml = await storage.getResumeYaml(group.slug, application.slug);
  // Nothing to edit until tailoring (or branching) produces a resume.yaml.
  if (resumeYaml === null) redirect(`/groups/${group.slug}/${application.slug}`);
  const [revisions, settings, sourceYaml, keywords, jobDescription] =
    await Promise.all([
      storage.listRevisions(
        "resume",
        resumeDocumentRef(group.slug, application.slug),
      ),
      storage.getSettings(),
      storage.getSourceYaml(),
      storage.getJobKeywords(group.slug, application.slug),
      storage.getJobDescription(group.slug, application.slug),
    ]);
  // Live provenance flags need parsed source; an invalid source just means
  // no flags in the editor (the application page reports the same way).
  const source = parseSourceMaterial(sourceYaml);
  const providerKeys = Object.fromEntries(
    PROVIDER_LIST.map((p) => [p.id, Boolean(settings.apiKeys[p.id]?.trim())]),
  ) as Record<ProviderId, boolean>;

  return (
    <main className="flex min-h-0 flex-1 flex-col gap-3 p-3.5">
      <div className="flex items-center gap-3">
        <h1 className="text-forge-heading text-[15px] font-semibold tracking-[-0.01em]">
          {application.company} — {application.title}
        </h1>
        <Link
          href={`/groups/${group.slug}/${application.slug}`}
          className="text-forge-ghost hover:text-forge-muted font-mono text-[11px]"
        >
          ← overview
        </Link>
      </div>
      <ResumeEditorClient
        target={{
          kind: "resume",
          group: group.slug,
          app: application.slug,
        }}
        initialText={resumeYaml}
        revisions={revisions}
        providerKeys={providerKeys}
        initialSelection={pickDefaultSelection(settings, providerKeys)}
        source={source.ok ? source.data : null}
        downloadName={pdfDownloadName(application.company, application.title)}
        coverage={{ keywords, jobDescription }}
      />
    </main>
  );
}
