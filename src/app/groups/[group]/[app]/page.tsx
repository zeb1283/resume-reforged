import Link from "next/link";
import { notFound } from "next/navigation";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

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
  const [jobDescription, resumeYaml] = await Promise.all([
    storage.getJobDescription(groupSlug, appSlug),
    storage.getResumeYaml(groupSlug, appSlug),
  ]);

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
              ? "Branched from the group's base resume. Tailoring to the job description and editing arrive in the next milestones."
              : "Not generated yet — the tailoring milestone (M4) turns the job description plus your source material into this resume."}
          </CardDescription>
        </CardHeader>
        {resumeYaml !== null ? (
          <CardContent>
            <pre className="max-h-64 overflow-auto rounded-md border px-3 py-2 font-mono text-xs">
              {resumeYaml}
            </pre>
          </CardContent>
        ) : null}
      </Card>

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
