import Link from "next/link";
import { notFound } from "next/navigation";
import {
  DeleteApplicationButton,
  DeleteGroupButton,
} from "@/components/delete-controls";
import { Button } from "@/components/ui/button";
import { PageHeader, StatusPill } from "@/components/forge";
import { getStorage } from "@/lib/storage";
import { CreateBaseButton } from "./create-base-button";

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
    <main className="flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[880px] flex-col gap-5 px-8 py-9">
        <PageHeader
          title={group.name}
          description={
            baseYaml !== null
              ? "Has a base resume — new applications in this group branch from it."
              : "No base resume yet — create one from your source material below, or let tailoring create the first one."
          }
          action={
            <div className="flex items-center gap-2">
              <Button
                render={<Link href={`/applications/new?group=${group.slug}`} />}
              >
                + New application
              </Button>
              <DeleteGroupButton
                slug={group.slug}
                name={group.name}
                redirectTo="/"
              />
            </div>
          }
        />

        <div className="border-border bg-card overflow-hidden rounded-lg border">
          <div className="border-border flex items-center gap-3 border-b px-[18px] py-3.5">
            <span className="text-forge-heading text-sm font-semibold">
              Applications
            </span>
            <span className="text-forge-ghost font-mono text-[11px]">
              {group.slug}
            </span>
          </div>
          {applications.length === 0 ? (
            <p className="text-forge-faint px-[18px] py-3 text-[13px]">
              No applications yet.
            </p>
          ) : (
            applications.map((app, i) => (
              <div
                key={app.id}
                className={`hover:bg-forge-inset flex items-center gap-3.5 px-[18px] py-3 ${
                  i < applications.length - 1 ? "border-b border-[#221f26]" : ""
                }`}
              >
                <Link
                  href={`/groups/${group.slug}/${app.slug}`}
                  className="min-w-0 flex-1 truncate text-[13px]"
                >
                  <span className="text-forge-heading font-semibold">
                    {app.company}
                  </span>
                  {" — "}
                  <span className="text-forge-body">{app.title}</span>
                </Link>
                <StatusPill status={app.status} />
                <DeleteApplicationButton
                  groupSlug={group.slug}
                  appSlug={app.slug}
                />
              </div>
            ))
          )}
        </div>

        {baseYaml !== null ? (
          <div className="border-border bg-card overflow-hidden rounded-lg border">
            <div className="border-border flex items-center justify-between gap-3 border-b px-[18px] py-3.5">
              <div className="flex items-center gap-3">
                <span className="text-forge-heading text-sm font-semibold">
                  Base resume
                </span>
                <span className="text-forge-ghost font-mono text-[11px]">
                  base.yaml
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                render={<Link href={`/groups/${group.slug}/base`} />}
              >
                Edit with live preview
              </Button>
            </div>
            <pre className="text-forge-secondary max-h-64 overflow-auto px-[18px] py-3 font-mono text-xs leading-[1.7]">
              {baseYaml}
            </pre>
          </div>
        ) : (
          <div className="border-border bg-card overflow-hidden rounded-lg border">
            <div className="border-border flex items-center gap-3 border-b px-[18px] py-3.5">
              <span className="text-forge-heading text-sm font-semibold">
                Base resume
              </span>
              <span className="text-forge-ghost font-mono text-[11px]">
                base.yaml
              </span>
            </div>
            <div className="flex flex-col gap-3.5 px-[18px] py-4">
              <p className="text-forge-faint text-[13px] leading-[1.55]">
                Seed a base resume from your source material — no API key
                needed. It prefills your basics, education, and skills; add work
                and projects in the editor. New applications in this group
                branch from it.
              </p>
              <CreateBaseButton groupSlug={group.slug} />
            </div>
          </div>
        )}
      </div>
    </main>
  );
}
