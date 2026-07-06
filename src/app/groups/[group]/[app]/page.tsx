import Link from "next/link";
import { notFound } from "next/navigation";
import { DeleteApplicationButton } from "@/components/delete-controls";
import {
  ApplicationTitleEditor,
  JobDescriptionEditor,
} from "@/components/edit-controls";
import { StatusSelect } from "@/components/status-select";
import { Button } from "@/components/ui/button";
import { PROVIDER_LIST, pickDefaultSelection } from "@/lib/llm/models";
import {
  checkProvenance,
  checkSkillProvenance,
  type ProvenanceFlag,
  type SkillProvenanceFlag,
} from "@/lib/llm/provenance";
import { parseResume } from "@/lib/schema/resume";
import type { ProviderId } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { getStorage } from "@/lib/storage";
import { FinalizePanel } from "./finalize-panel";
import { TailorPanel } from "./tailor-panel";

export const dynamic = "force-dynamic";

/** "2 unsourced bullets · 1 unsourced skill" — omits whichever count is zero. */
function unsourcedSummary(bullets: number, skills: number): string {
  const parts: string[] = [];
  if (bullets > 0) {
    parts.push(`${bullets} unsourced bullet${bullets === 1 ? "" : "s"}`);
  }
  if (skills > 0) {
    parts.push(`${skills} unsourced skill${skills === 1 ? "" : "s"}`);
  }
  return parts.join(" · ");
}

const FLAG_REASONS: Record<ProvenanceFlag["reason"], string> = {
  "missing-source-id": "no sourceId — cannot be traced to your source material",
  "unknown-source-id": "sourceId not found in your source material",
  misplaced:
    "sourceId belongs to a different position or entry in your source material",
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
  const [jobDescription, resumeYaml, baseYaml, sourceYaml, settings, finalPdfs] =
    await Promise.all([
      storage.getJobDescription(groupSlug, appSlug),
      storage.getResumeYaml(groupSlug, appSlug),
      storage.getBaseYaml(groupSlug),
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
  let skillFlags: SkillProvenanceFlag[] = [];
  if (resumeYaml !== null) {
    const resume = parseResume(resumeYaml);
    const source = parseSourceMaterial(sourceYaml);
    if (resume.ok && source.ok) {
      provenanceFlags = checkProvenance(resume.data, source.data);
      skillFlags = checkSkillProvenance(resume.data, source.data);
    }
  }
  const totalFlags = (provenanceFlags?.length ?? 0) + skillFlags.length;

  return (
    <main className="flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[880px] flex-col gap-5 px-8 py-9">
        <div>
          <p className="text-forge-ghost font-mono text-[11px]">
            <Link
              href={`/groups/${group.slug}`}
              className="hover:text-forge-muted"
            >
              {group.slug}
            </Link>
            <span className="text-forge-border-hover"> / </span>
            <span className="text-forge-muted">{application.slug}</span>
          </p>
          <div className="mt-2 flex items-center gap-3">
            <ApplicationTitleEditor
              groupSlug={group.slug}
              appSlug={application.slug}
              company={application.company}
              title={application.title}
            />
            <StatusSelect
              groupSlug={group.slug}
              appSlug={application.slug}
              status={application.status}
            />
            <div className="ml-auto">
              <DeleteApplicationButton
                groupSlug={group.slug}
                appSlug={application.slug}
                trigger="Delete application"
                prompt="Delete this application, its resume, and any finalized PDFs?"
                redirectTo={`/groups/${group.slug}`}
              />
            </div>
          </div>
        </div>

        {/* Tailor */}
        <div className="border-border bg-card flex flex-col gap-4 rounded-lg border p-5">
          <div>
            <div className="forge-micro text-forge-ghost">Tailored resume</div>
            <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
              {resumeYaml !== null
                ? "Every edit and regeneration saves a new revision."
                : "Generate a resume tailored to this job description from your source material."}
            </p>
          </div>
          <TailorPanel
            groupSlug={group.slug}
            appSlug={application.slug}
            hasResume={resumeYaml !== null}
            hasJobDescription={jobDescription.trim() !== ""}
            hasBase={baseYaml !== null}
            providerKeys={providerKeys}
            initialSelection={pickDefaultSelection(settings, providerKeys)}
          />
          {resumeYaml !== null ? (
            <>
              <Button
                className="self-start"
                variant="outline"
                render={
                  <Link href={`/groups/${group.slug}/${application.slug}/edit`} />
                }
              >
                Edit with live preview
              </Button>
              <pre className="border-border text-forge-secondary max-h-64 overflow-auto rounded-md border px-3 py-2.5 font-mono text-xs leading-[1.7]">
                {resumeYaml}
              </pre>
            </>
          ) : null}
        </div>

        {/* Finalize */}
        {resumeYaml !== null ? (
          <div className="border-border bg-card flex flex-col gap-4 rounded-lg border p-5">
            <div>
              <div className="forge-micro text-forge-ghost">Finalize</div>
              <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
                Lock the current revision and render it to a one-page PDF in
                this application&apos;s final/ folder — or promote this resume
                to be the group&apos;s base.
              </p>
            </div>
            <FinalizePanel
              groupSlug={group.slug}
              appSlug={application.slug}
              finals={finalPdfs.map((pdf) => ({
                fileName: pdf.fileName,
                createdAt: pdf.createdAt.toISOString(),
              }))}
            />
          </div>
        ) : null}

        {/* Provenance */}
        {provenanceFlags !== null && totalFlags > 0 ? (
          <div className="border-forge-border-orange bg-card rounded-lg border p-5">
            <div className="flex items-baseline justify-between">
              <span className="forge-micro text-forge-warn">
                ⚠ {unsourcedSummary(provenanceFlags.length, skillFlags.length)}
              </span>
            </div>
            <p className="text-forge-faint mt-2 text-[13px] leading-[1.55]">
              These can&apos;t be traced back to your source material. Verify
              them yourself — the model may have invented or altered facts.
            </p>
            <ul className="mt-3 flex flex-col gap-2.5">
              {provenanceFlags.map((flag, index) => (
                <li
                  key={`bullet-${index}`}
                  className="border-border bg-forge-inset rounded-md border px-3 py-2.5"
                >
                  <p className="text-forge-string text-[12.5px]">
                    “{flag.text}”
                  </p>
                  <p className="text-forge-faint mt-1 font-mono text-[10.5px]">
                    {flag.entryLabel} ·{" "}
                    {flag.sourceId ? (
                      <span className="text-forge-warn-text">
                        “{flag.sourceId}”{" "}
                      </span>
                    ) : (
                      ""
                    )}
                    {FLAG_REASONS[flag.reason]}
                  </p>
                </li>
              ))}
              {skillFlags.map((flag, index) => (
                <li
                  key={`skill-${index}`}
                  className="border-border bg-forge-inset rounded-md border px-3 py-2.5"
                >
                  <p className="text-forge-string text-[12.5px]">
                    “{flag.keyword}”
                  </p>
                  <p className="text-forge-faint mt-1 font-mono text-[10.5px]">
                    Skills → {flag.groupName} · keyword not found in your source
                    skills or bullet tags
                  </p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {provenanceFlags !== null && totalFlags === 0 ? (
          <p className="text-forge-green font-mono text-[11px]">
            ✓ every bullet and skill keyword traces to your source material
          </p>
        ) : null}

        {/* Job description */}
        <div className="border-border bg-card flex flex-col gap-3 rounded-lg border p-5">
          <div>
            <div className="forge-micro text-forge-ghost">Job description</div>
            <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
              Stored verbatim as job.md.
              {jobDescription.trim() === ""
                ? " Add it to enable tailoring."
                : ""}
            </p>
          </div>
          <JobDescriptionEditor
            groupSlug={group.slug}
            appSlug={application.slug}
            jobDescription={jobDescription}
          />
        </div>
      </div>
    </main>
  );
}
