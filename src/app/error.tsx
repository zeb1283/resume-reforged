"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

// Route-segment error boundary. Rendered inside the AppShell, so the chrome
// (top bar + drawer) and forge theme stay intact. Catches unexpected throws
// from server components and actions that aren't handled with a structured
// result (fs/DB failures, corrupt data dir, …).
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-0 flex-1 items-center justify-center p-8">
      <div className="border-border bg-card w-full max-w-[460px] rounded-lg border p-6">
        <div className="forge-micro text-forge-warn">⚠ something broke</div>
        <h1 className="text-forge-heading mt-2 text-lg font-semibold tracking-[-0.01em]">
          This page hit an unexpected error
        </h1>
        <p className="text-forge-faint mt-1.5 text-[13px] leading-[1.55]">
          Your data is safe — nothing on disk was changed. Try again, or head
          back to the dashboard.
        </p>
        {error.message ? (
          <pre className="border-border bg-forge-inset text-forge-faint mt-3.5 max-h-32 overflow-auto rounded-md border px-3 py-2.5 font-mono text-[11px] leading-[1.6] whitespace-pre-wrap">
            {error.message}
            {error.digest ? `\n\ndigest: ${error.digest}` : ""}
          </pre>
        ) : null}
        <div className="mt-4 flex items-center gap-2.5">
          <Button onClick={reset}>Try again</Button>
          <Button variant="outline" render={<Link href="/" />}>
            Back to dashboard
          </Button>
        </div>
      </div>
    </main>
  );
}
