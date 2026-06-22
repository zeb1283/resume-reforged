"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  deleteApplicationAction,
  deleteGroupAction,
  type DeleteResult,
} from "@/app/groups/actions";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * Two-step inline confirm for a destructive action. The first click arms it
 * (revealing Confirm/Cancel); the second runs `action`. On success it either
 * navigates to `redirectTo` (when the deleted thing was the current page) or
 * refreshes the server components in place.
 */
function ConfirmDelete({
  trigger,
  confirmLabel,
  prompt,
  action,
  redirectTo,
}: {
  trigger: string;
  confirmLabel: string;
  prompt?: string;
  action: () => Promise<DeleteResult>;
  redirectTo?: string;
}) {
  const router = useRouter();
  const [armed, setArmed] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function run() {
    setError(null);
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error);
        return;
      }
      if (redirectTo) router.push(redirectTo);
      else router.refresh();
    });
  }

  if (!armed) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-forge-faint hover:text-destructive"
        onClick={() => setArmed(true)}
      >
        {trigger}
      </Button>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span
        className={error ? "text-destructive text-xs" : "text-forge-faint text-xs"}
        role={error ? "alert" : undefined}
      >
        {error ?? prompt}
      </span>
      <Button
        type="button"
        variant="destructive"
        size="sm"
        onClick={run}
        disabled={pending}
      >
        {pending ? <Spinner /> : null}
        {confirmLabel}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => {
          setArmed(false);
          setError(null);
        }}
        disabled={pending}
      >
        Cancel
      </Button>
    </div>
  );
}

export function DeleteGroupButton({
  slug,
  name,
  redirectTo,
}: {
  slug: string;
  name: string;
  redirectTo?: string;
}) {
  return (
    <ConfirmDelete
      trigger="Delete group"
      confirmLabel="Delete group + applications"
      prompt={`Delete “${name}” and every application in it?`}
      action={() => deleteGroupAction(slug)}
      redirectTo={redirectTo}
    />
  );
}

export function DeleteApplicationButton({
  groupSlug,
  appSlug,
  trigger = "Delete",
  prompt,
  redirectTo,
}: {
  groupSlug: string;
  appSlug: string;
  trigger?: string;
  prompt?: string;
  redirectTo?: string;
}) {
  return (
    <ConfirmDelete
      trigger={trigger}
      confirmLabel="Confirm delete"
      prompt={prompt}
      action={() => deleteApplicationAction(groupSlug, appSlug)}
      redirectTo={redirectTo}
    />
  );
}
