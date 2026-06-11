import Link from "next/link";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getStorage } from "@/lib/storage";
import { NewGroupForm } from "./new-group-form";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const storage = await getStorage();
  const groups = await storage.listGroups();
  const groupsWithApps = await Promise.all(
    groups.map(async (group) => ({
      group,
      applications: await storage.listApplications(group.slug),
    })),
  );

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-8">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Resume Reforged</h1>
          <p className="text-muted-foreground text-sm">
            Role groups hold a base resume; each application branches it for
            one job.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" render={<Link href="/source" />}>
            Source material
          </Button>
          <Button variant="outline" render={<Link href="/preview" />}>
            PDF preview
          </Button>
          <Button variant="outline" render={<Link href="/settings" />}>
            Settings
          </Button>
        </div>
      </div>

      <Button className="self-start" render={<Link href="/applications/new" />}>
        New application
      </Button>

      {groupsWithApps.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No role groups yet</CardTitle>
            <CardDescription>
              Start with “New application”: paste a job description and it will
              create your first group — or create an empty group below.
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        groupsWithApps.map(({ group, applications }) => (
          <Card key={group.id}>
            <CardHeader>
              <CardTitle>
                <Link href={`/groups/${group.slug}`} className="hover:underline">
                  {group.name}
                </Link>
              </CardTitle>
              <CardDescription>
                {applications.length} application
                {applications.length === 1 ? "" : "s"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {applications.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  No applications yet in this group.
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
        ))
      )}

      <NewGroupForm />
    </main>
  );
}
