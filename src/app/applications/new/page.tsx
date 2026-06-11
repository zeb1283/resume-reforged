import Link from "next/link";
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
    <main className="mx-auto flex max-w-xl flex-col gap-6 p-8">
      <div>
        <Link
          href="/"
          className="text-muted-foreground text-sm hover:underline"
        >
          ← Dashboard
        </Link>
        <h1 className="text-2xl font-semibold">New application</h1>
        <p className="text-muted-foreground text-sm">
          Paste the job description, then either branch from a group&apos;s
          base resume or start a new role group.
        </p>
      </div>
      <NewApplicationForm
        groups={groups.map(({ slug, name }) => ({ slug, name }))}
        initialGroup={group ?? null}
      />
    </main>
  );
}
