"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { createBaseFromSourceAction } from "@/app/groups/actions";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

/**
 * Manual-path CTA: seed the group's first base resume from source material
 * (no LLM), then open the base editor.
 */
export function CreateBaseButton({ groupSlug }: { groupSlug: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function create() {
    setError(null);
    startTransition(async () => {
      const result = await createBaseFromSourceAction(groupSlug);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(`/groups/${groupSlug}/base`);
    });
  }

  return (
    <div className="flex items-center gap-3">
      <Button onClick={create} disabled={pending}>
        {pending ? <Spinner /> : null}
        Create base from source
      </Button>
      {error ? (
        <span className="text-destructive text-sm" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}
