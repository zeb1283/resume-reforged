import { DEFAULT_APPLICATION_STATUS } from "@/lib/schema/application";
import { parseResume } from "@/lib/schema/resume";
import { resumeDocumentRef, type Storage } from "@/lib/storage";
import { renderResume } from "./resume";

export type FinalizeResult =
  | {
      ok: true;
      fileName: string;
      revisionId: string;
      pageCount: number;
      exceedsOnePage: boolean;
      warnings: string[];
    }
  | { ok: false; error: string };

function localDateStamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Finalize an application's resume: lock the current content to a revision
 * (reusing the latest revision when it already matches, otherwise recording a
 * "Finalized" one), render it, and write final/<revision>-<date>.pdf.
 */
export async function finalizeResume(
  storage: Storage,
  groupSlug: string,
  appSlug: string,
): Promise<FinalizeResult> {
  const text = await storage.getResumeYaml(groupSlug, appSlug);
  if (text === null) {
    return { ok: false, error: "This application has no resume yet." };
  }
  const parsed = parseResume(text);
  if (!parsed.ok) {
    return {
      ok: false,
      error: "The resume doesn't validate — fix it in the editor first.",
    };
  }

  // Lock the exact content being rendered to a revision.
  const ref = resumeDocumentRef(groupSlug, appSlug);
  const [latestMeta] = await storage.listRevisions("resume", ref);
  const latest = latestMeta ? await storage.getRevision(latestMeta.id) : null;
  let revisionId: string;
  if (latest && latest.yamlSnapshot === text) {
    revisionId = latest.id;
  } else {
    const saved = await storage.saveResumeYaml(
      groupSlug,
      appSlug,
      text,
      "Finalized",
    );
    if (!saved.ok) {
      return {
        ok: false,
        error: "The resume doesn't validate — fix it in the editor first.",
      };
    }
    revisionId = saved.revision.id;
  }

  const rendered = renderResume(parsed.data);
  const fileName = `${revisionId.slice(0, 8)}-${localDateStamp(new Date())}.pdf`;
  await storage.saveFinalPdf(groupSlug, appSlug, fileName, rendered.pdf);
  // Only advance from draft: re-finalizing must not pull an applied /
  // interviewing / offer / rejected application back to "finalized".
  const application = await storage.getApplication(groupSlug, appSlug);
  if (application?.status === DEFAULT_APPLICATION_STATUS) {
    await storage.setApplicationStatus(groupSlug, appSlug, "finalized");
  }

  return {
    ok: true,
    fileName,
    revisionId,
    pageCount: rendered.pageCount,
    exceedsOnePage: rendered.exceedsOnePage,
    warnings: rendered.warnings,
  };
}
