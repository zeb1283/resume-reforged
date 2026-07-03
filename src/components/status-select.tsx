"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { setApplicationStatusAction } from "@/app/groups/actions";
import { statusTone } from "@/components/forge";
import { Spinner } from "@/components/ui/spinner";
import {
  APPLICATION_STATUSES,
  type ApplicationStatus,
} from "@/lib/schema/application";
import { cn } from "@/lib/utils";

/**
 * Inline status picker for one application. Updates optimistically, reverting and
 * showing an error if the server action fails, then refreshes so every view
 * (dashboard, group, this page) reflects the new status.
 */
export function StatusSelect({
  groupSlug,
  appSlug,
  status,
}: {
  groupSlug: string;
  appSlug: string;
  status: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState(status);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function onChange(event: React.ChangeEvent<HTMLSelectElement>) {
    const next = event.target.value as ApplicationStatus;
    const previous = value;
    setValue(next);
    setError(null);
    startTransition(async () => {
      const result = await setApplicationStatusAction(groupSlug, appSlug, next);
      if (!result.ok) {
        setValue(previous);
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex items-center gap-2">
      <div className="relative">
        <select
          aria-label="Application status"
          value={value}
          onChange={onChange}
          disabled={pending}
          className={cn(
            "appearance-none rounded-full border py-[3px] pr-6 pl-[9px] font-mono text-[9.5px] tracking-[0.1em] uppercase outline-none transition-colors focus-visible:border-ring disabled:opacity-60",
            statusTone(value),
          )}
        >
          {APPLICATION_STATUSES.map((s) => (
            <option key={s} value={s} className="bg-forge-popover text-forge-body">
              {s}
            </option>
          ))}
        </select>
        <span className="text-forge-faint pointer-events-none absolute inset-y-0 right-2 flex items-center text-[8px]">
          ▾
        </span>
      </div>
      {pending ? <Spinner className="text-forge-faint size-3" /> : null}
      {error ? (
        <span className="text-destructive text-xs" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
