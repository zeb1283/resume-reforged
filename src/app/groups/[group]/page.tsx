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
import { getStorage } from "@/lib/storage";

export const dynamic = "force-dynamic";

export default async function GroupPage({
  params,
}: {
  params: Promise<{ group: string }>;
}) {
  const { group: slug } = await params;
  const storage = await getStorage();
  const group = await storage.getGroup(slug);
  if (!group) notFound();
  const [applications, baseYaml] = await Promise.all([
    storage.listApplications(group.slug),
    storage.getBaseYaml(group.slug),
  ]);

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div>
        <Link
          href="/"
          className="text-muted-foreground text-sm hover:underline"
        >
          ← Dashboard
        </Link>
        <h1 className="text-2xl font-semibold">{group.name}</h1>
        <p className="text-muted-foreground text-sm">
          {baseYaml !== null
            ? "Has a base resume — new applications in this group branch from it."
            : "No base resume yet — the first tailored resume can be promoted into one (or it will be created by tailoring)."}
        </p>
      </div>

      <Button
        className="self-start"
        render={<Link href={`/applications/new?group=${group.slug}`} />}
      >
        New application in this group
      </Button>

      <Card>
        <CardHeader>
          <CardTitle>Applications</CardTitle>
          <CardDescription>
            One per job posting; each has its own tailored resume.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {applications.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No applications yet.
            </p>
          ) : (
            <ul className="divide-y rounded-md border">
              {applications.map((app) => (
                <li key={app.id}>
                  <Link
                    href={`/groups/${group.slug}/${app.slug}`}
                    className="hover:bg-muted flex items-center justify-between gap-2 px-3 py-2"
                  >
                    <span className="text-sm">
                      <span className="font-medium">{app.company}</span>
                      <span className="text-muted-foreground">
                        {" — "}
                        {app.title}
                      </span>
                    </span>
                    <span className="text-muted-foreground text-xs">
                      {app.status}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {baseYaml !== null ? (
        <Card>
          <CardHeader>
            <CardTitle>Base resume</CardTitle>
            <CardDescription>
              The starting point for every new application in this group.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Button
              className="self-start"
              variant="outline"
              render={<Link href={`/groups/${group.slug}/base`} />}
            >
              Edit with live preview
            </Button>
            <pre className="max-h-64 overflow-auto rounded-md border px-3 py-2 font-mono text-xs">
              {baseYaml}
            </pre>
          </CardContent>
        </Card>
      ) : null}
    </main>
  );
}
