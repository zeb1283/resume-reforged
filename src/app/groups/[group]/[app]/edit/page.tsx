import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ResumeEditorClient } from "@/components/editor/resume-editor-client";
import { getStorage, resumeDocumentRef } from "@/lib/storage";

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
  const revisions = await storage.listRevisions(
    "resume",
    resumeDocumentRef(group.slug, application.slug),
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
          {" / "}
          <Link
            href={`/groups/${group.slug}/${application.slug}`}
            className="hover:underline"
          >
            {application.company} — {application.title}
          </Link>
        </p>
        <h1 className="text-2xl font-semibold">
          Resume — {application.company}, {application.title}
        </h1>
        <p className="text-muted-foreground text-sm">
          Edit the tailored resume with a live PDF preview. Every save is a
          revision.
        </p>
      </div>
      <ResumeEditorClient
        target={{
          kind: "resume",
          group: group.slug,
          app: application.slug,
        }}
        initialText={resumeYaml}
        revisions={revisions}
      />
    </main>
  );
}
