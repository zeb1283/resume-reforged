import { Spinner } from "@/components/ui/spinner";

/** Full-page pending state for route loading.tsx boundaries. */
export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <main className="flex min-h-0 flex-1 items-center justify-center" role="status">
      <div className="text-forge-faint flex items-center gap-2 font-mono text-[12px]">
        <Spinner />
        {label}
      </div>
    </main>
  );
}
