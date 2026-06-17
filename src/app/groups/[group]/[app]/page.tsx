import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PROVIDER_LIST, PROVIDERS, isKnownModel } from "@/lib/llm/models";
import { checkProvenance, type ProvenanceFlag } from "@/lib/llm/provenance";
import { parseResume } from "@/lib/schema/resume";
import type { ProviderId, Settings } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { getStorage } from "@/lib/storage";
import { FinalizePanel } from "./finalize-panel";
import { TailorPanel } from "./tailor-panel";

export const dynamic = "force-dynamic";

function pickInitialSelection(
  settings: Settings,
  providerKeys: Record<ProviderId, boolean>,
): string {
  const remembered = settings.defaultModel;
  if (remembered && isKnownModel(remembered.provider, remembered.model)) {
    return `${remembered.provider}:${remembered.model}`;
  }
  const withKey = PROVIDER_LIST.find((p) => providerKeys[p.id]);
  const provider = withKey ?? PROVIDERS.anthropic;
  return `${provider.id}:${provider.defaultModel}`;
}

const FLAG_REASONS: Record<ProvenanceFlag["reason"], string> = {
  "missing-source-id": "no sourceId — cannot be traced to your source material",
  "unknown-source-id": "sourceId not found in your source material",
};

export default async function ApplicationPage({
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
  const [jobDescription, resumeYaml, sourceYaml, settings, finalPdfs] =
    await Promise.all([
      storage.getJobDescription(groupSlug, appSlug),
      storage.getResumeYaml(groupSlug, appSlug),
      storage.getSourceYaml(),
      storage.getSettings(),
      storage.listFinalPdfs(groupSlug, appSlug),
    ]);

  const providerKeys = Object.fromEntries(
    PROVIDER_LIST.map((p) => [p.id, Boolean(settings.apiKeys[p.id]?.trim())]),
  ) as Record<ProviderId, boolean>;

  // Provenance is recomputed from the documents on every render, so it stays
  // honest after hand edits, restores, and regenerations alike.
  let provenanceFlags: ProvenanceFlag[] | null = null;
  if (resumeYaml !== null) {
    const resume = parseResume(resumeYaml);
    const source = parseSourceMaterial(sourceYaml);
    if (resume.ok && source.ok) {
      provenanceFlags = checkProvenance(resume.data, source.data);
    }
  }

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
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
        <h1 className="text-2xl font-semibold">
          {application.company} — {application.title}
        </h1>
        <p className="text-muted-foreground text-sm">
          Status: {application.status} · created{" "}
          <span suppressHydrationWarning>
            {application.createdAt.toLocaleString()}
          </span>
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Tailored resume</CardTitle>
          <CardDescription>
            {resumeYaml !== null
              ? "Every edit and regeneration saves a new revision — nothing is lost."
              : "Pick a model and generate a resume tailored to this job description from your source material."}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <TailorPanel
            groupSlug={group.slug}
            appSlug={application.slug}
            hasResume={resumeYaml !== null}
            providerKeys={providerKeys}
            initialSelection={pickInitialSelection(settings, providerKeys)}
          />
          {resumeYaml !== null ? (
            <>
              <Button
                className="self-start"
                variant="outline"
                render={
                  <Link
                    href={`/groups/${group.slug}/${application.slug}/edit`}
                  />
                }
              >
                Edit with live preview
              </Button>
              <pre className="max-h-64 overflow-auto rounded-md border px-3 py-2 font-mono text-xs">
                {resumeYaml}
              </pre>
            </>
          ) : null}
        </CardContent>
      </Card>

      {resumeYaml !== null ? (
        <Card>
          <CardHeader>
            <CardTitle>Finalize</CardTitle>
            <CardDescription>
              Lock the current revision and render it to a one-page PDF in this
              application&apos;s final/ folder — or promote this resume to be
              the group&apos;s base.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <FinalizePanel
              groupSlug={group.slug}
              appSlug={application.slug}
              finals={finalPdfs.map((pdf) => ({
                fileName: pdf.fileName,
                createdAt: pdf.createdAt.toISOString(),
              }))}
            />
          </CardContent>
        </Card>
      ) : null}

      {provenanceFlags !== null && provenanceFlags.length > 0 ? (
        <Card className="border-amber-500/50">
          <CardHeader>
            <CardTitle>
              {provenanceFlags.length} bullet
              {provenanceFlags.length === 1 ? "" : "s"} need review
            </CardTitle>
            <CardDescription>
              These bullets can&apos;t be traced back to your source material.
              Verify them yourself — the model may have invented or altered
              facts.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="flex flex-col gap-3">
              {provenanceFlags.map((flag, index) => (
                <li key={index} className="rounded-md border px-3 py-2">
                  <p className="text-sm">{flag.text}</p>
                  <p className="text-muted-foreground text-xs">
                    {flag.entryLabel} ·{" "}
                    {flag.sourceId ? `"${flag.sourceId}": ` : ""}
                    {FLAG_REASONS[flag.reason]}
                  </p>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      {provenanceFlags !== null && provenanceFlags.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          ✓ Every bullet traces to your source material.
        </p>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Job description</CardTitle>
          <CardDescription>Stored verbatim as job.md.</CardDescription>
        </CardHeader>
        <CardContent>
          <pre className="max-h-96 overflow-auto rounded-md border px-3 py-2 text-sm whitespace-pre-wrap">
            {jobDescription}
          </pre>
        </CardContent>
      </Card>
    </main>
  );
}
