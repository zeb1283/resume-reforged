import { PageHeader } from "@/components/forge";
import { getStorage } from "@/lib/storage";
import { NewApplicationForm } from "./new-application-form";

export const dynamic = "force-dynamic";

export default async function NewApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string }>;
}) {
  const { group } = await searchParams;
  const storage = await getStorage();
  const groups = await storage.listGroups();

  return (
    <main className="flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[640px] flex-col gap-[18px] px-8 py-9">
        <PageHeader
          title="New application"
          description="Paste the job description, then branch from a group's base resume or start a new role group."
        />
        <NewApplicationForm
          groups={groups.map(({ slug, name }) => ({ slug, name }))}
          initialGroup={group ?? null}
        />
      </div>
    </main>
  );
}
