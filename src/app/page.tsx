import Link from "next/link";
import {
  DeleteApplicationButton,
  DeleteGroupButton,
} from "@/components/delete-controls";
import { PageHeader, StatusPill } from "@/components/forge";
import { StatusSelect } from "@/components/status-select";
import { Button } from "@/components/ui/button";
import {
  APPLICATION_STATUSES,
  isApplicationStatus,
} from "@/lib/schema/application";
import { getStorage, type ApplicationMeta } from "@/lib/storage";
import { NewGroupForm } from "./new-group-form";

export const dynamic = "force-dynamic";

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string }>;
}) {
  const { view } = await searchParams;
  const byStatus = view === "status";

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
  const allApplications = groupsWithApps.flatMap((g) => g.applications);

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

        <div className="border-border bg-card inline-flex w-fit gap-0.5 rounded-lg border p-0.5">
          <ViewTab href="/" label="By group" active={!byStatus} />
          <ViewTab href="/?view=status" label="By status" active={byStatus} />
        </div>

        {byStatus ? (
          <StatusBoard applications={allApplications} />
        ) : (
          <GroupList groupsWithApps={groupsWithApps} />
        )}

        <NewGroupForm />
      </div>
    </main>
  );
}

function ViewTab({
  href,
  label,
  active,
}: {
  href: string;
  label: string;
  active: boolean;
}) {
  return (
    <Link
      href={href}
      className={
        active
          ? "text-forge-orange-badge bg-forge-orange-tint rounded-md px-3 py-1.5 font-mono text-[11px]"
          : "text-forge-faint hover:text-forge-muted rounded-md px-3 py-1.5 font-mono text-[11px]"
      }
    >
      {label}
    </Link>
  );
}

function GroupList({
  groupsWithApps,
}: {
  groupsWithApps: {
    group: { id: string; slug: string; name: string };
    applications: ApplicationMeta[];
    hasBase: boolean;
  }[];
}) {
  if (groupsWithApps.length === 0) {
    return (
      <div className="border-border bg-card rounded-lg border p-5">
        <p className="text-forge-heading text-sm font-medium">
          No role groups yet
        </p>
        <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
          Start with “+ New application”: paste a job description and it creates
          your first group — or create an empty group below.
        </p>
      </div>
    );
  }

  return (
    <>
      {groupsWithApps.map(({ group, applications, hasBase }) => (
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
      ))}
    </>
  );
}

function StatusBoard({ applications }: { applications: ApplicationMeta[] }) {
  if (applications.length === 0) {
    return (
      <div className="border-border bg-card rounded-lg border p-5">
        <p className="text-forge-heading text-sm font-medium">
          No applications yet
        </p>
        <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
          Create one with “+ New application”, then move it through the pipeline
          as you apply and interview.
        </p>
      </div>
    );
  }

  // Bucket by canonical status; any legacy/unknown value shows under draft so
  // no application is ever silently hidden from the board.
  const buckets = new Map<string, ApplicationMeta[]>(
    APPLICATION_STATUSES.map((s) => [s, []]),
  );
  for (const app of applications) {
    const key = isApplicationStatus(app.status) ? app.status : "draft";
    buckets.get(key)?.push(app);
  }
  for (const list of buckets.values()) {
    list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  }

  return (
    <>
      {APPLICATION_STATUSES.map((status) => {
        const apps = buckets.get(status) ?? [];
        return (
          <div
            key={status}
            className="border-border bg-card overflow-hidden rounded-lg border"
          >
            <div className="border-border flex items-center gap-3 border-b px-[18px] py-3.5">
              <StatusPill status={status} />
              <span className="text-forge-ghost font-mono text-[11px]">
                {apps.length}
              </span>
            </div>
            {apps.length === 0 ? (
              <p className="text-forge-ghost px-[18px] py-3 font-mono text-[11px]">
                none
              </p>
            ) : (
              apps.map((app, i) => (
                <div
                  key={app.id}
                  className={`hover:bg-forge-inset flex items-center gap-3.5 px-[18px] py-3 ${
                    i < apps.length - 1 ? "border-b border-[#221f26]" : ""
                  }`}
                >
                  <Link
                    href={`/groups/${app.groupSlug}/${app.slug}`}
                    className="flex min-w-0 flex-1 items-center gap-3.5"
                  >
                    <span className="text-forge-ghost w-[150px] shrink-0 truncate font-mono text-[11px]">
                      {app.groupSlug}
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
                  <StatusSelect
                    groupSlug={app.groupSlug}
                    appSlug={app.slug}
                    status={app.status}
                  />
                </div>
              ))
            )}
          </div>
        );
      })}
    </>
  );
}
