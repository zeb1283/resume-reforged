import Link from "next/link";
import { Button } from "@/components/ui/button";

// Friendly 404, rendered inside the AppShell. Covers notFound() calls in the
// group/application pages and any unknown route.
export default function NotFound() {
  return (
    <main className="flex min-h-0 flex-1 items-center justify-center p-8">
      <div className="border-border bg-card w-full max-w-[460px] rounded-lg border p-6">
        <div className="forge-micro text-forge-ghost">404 · not found</div>
        <h1 className="text-forge-heading mt-2 text-lg font-semibold tracking-[-0.01em]">
          Nothing here
        </h1>
        <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
          That group, application, or page doesn&apos;t exist — it may have been
          renamed, deleted, or never created.
        </p>
        <div className="mt-4">
          <Button render={<Link href="/" />}>Back to dashboard</Button>
        </div>
      </div>
    </main>
  );
}
