import Link from "next/link";
import {
  DeleteApplicationButton,
  DeleteGroupButton,
} from "@/components/delete-controls";
import { Button } from "@/components/ui/button";
import { PageHeader, StatusPill } from "@/components/forge";
import { getStorage } from "@/lib/storage";
import { NewGroupForm } from "./new-group-form";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const storage = await getStorage();
  const groups = await storage.listGroups();
  const groupsWithApps = await Promise.all(
    groups.map(async (group) => {
      const [applications, baseYaml] = await Promise.all([
        storage.listApplications(group.slug),
        storage.getBaseYaml(group.slug),
      ]);
      return { group, applications, hasBase: baseYaml !== null };
    }),
  );

  return (
    <main className="flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[880px] flex-col gap-5 px-8 py-9">
        <PageHeader
          title="Role groups"
          description="One source of truth, many tailored views. Each group holds a base resume; each application branches it for one job."
          action={
            <Button render={<Link href="/applications/new" />}>
              + New application
            </Button>
          }
        />

        {groupsWithApps.length === 0 ? (
          <div className="border-border bg-card rounded-lg border p-5">
            <p className="text-forge-heading text-sm font-medium">
              No role groups yet
            </p>
            <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
              Start with “+ New application”: paste a job description and it
              creates your first group — or create an empty group below.
            </p>
          </div>
        ) : (
          groupsWithApps.map(({ group, applications, hasBase }) => (
            <div
              key={group.id}
              className="border-border bg-card overflow-hidden rounded-lg border"
            >
              <div className="border-border flex items-center gap-3 border-b px-[18px] py-3.5">
                <Link
                  href={`/groups/${group.slug}`}
                  className="text-forge-heading text-sm font-semibold hover:underline"
                >
                  {group.name}
                </Link>
                <span className="text-forge-ghost font-mono text-[11px]">
                  {group.slug}
                </span>
                {hasBase ? (
                  <span className="text-forge-green border-forge-border-green bg-forge-green-tint rounded-full border px-[9px] py-[3px] font-mono text-[9.5px] tracking-[0.08em]">
                    base.yaml
                  </span>
                ) : (
                  <span className="text-forge-faint border-forge-border-strong bg-forge-inset rounded-full border px-[9px] py-[3px] font-mono text-[9.5px] tracking-[0.08em]">
                    no base yet
                  </span>
                )}
                <Link
                  href={`/applications/new?group=${group.slug}`}
                  className="text-forge-faint hover:text-forge-orange-badge ml-auto font-mono text-[11px]"
                >
                  + application
                </Link>
                <DeleteGroupButton slug={group.slug} name={group.name} />
              </div>

              {applications.length === 0 ? (
                <p className="text-forge-faint px-[18px] py-3 text-[13px]">
                  No applications yet in this group.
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
                      className="flex min-w-0 flex-1 items-center gap-3.5"
                    >
                      <span className="text-forge-blue w-[150px] shrink-0 font-mono text-[11.5px]">
                        {app.slug}
                      </span>
                      <span className="text-forge-body truncate text-[13px]">
                        <span className="text-forge-heading font-semibold">
                          {app.company}
                        </span>
                        {" — "}
                        {app.title}
                      </span>
                    </Link>
                    <span
                      className="text-forge-ghost font-mono text-[10px]"
                      suppressHydrationWarning
                    >
                      {app.createdAt.toLocaleDateString()}
                    </span>
                    <StatusPill status={app.status} />
                    <DeleteApplicationButton
                      groupSlug={group.slug}
                      appSlug={app.slug}
                    />
                  </div>
                ))
              )}

              {!hasBase ? (
                <p className="text-forge-ghost border-t border-[#221f26] px-[18px] py-2.5 font-mono text-[10.5px]">
                  first finalized resume can be promoted to base.yaml
                </p>
              ) : null}
            </div>
          ))
        )}

        <NewGroupForm />
      </div>
    </main>
  );
}
