import { Spinner } from "@/components/ui/spinner";

/** Full-page pending state for route loading.tsx boundaries. */
export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <main className="flex h-dvh items-center justify-center" role="status">
      <div className="text-muted-foreground flex items-center gap-2 text-sm">
        <Spinner />
        {label}
      </div>
    </main>
  );
}
