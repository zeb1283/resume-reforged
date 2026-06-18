"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { createGroupAction } from "./groups/actions";

export function NewGroupForm() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await createGroupAction(name);
      if (result.ok) {
        setName("");
        router.refresh();
      } else {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="border-forge-border-strong hover:border-forge-border-hover flex flex-col gap-2.5 rounded-lg border border-dashed p-3.5"
    >
      <Label
        htmlFor="group-name"
        className="text-forge-ghost font-mono text-[11.5px]"
      >
        + new role group
      </Label>
      <div className="flex gap-2">
        <Input
          id="group-name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="e.g. Platform Engineer"
          className="max-w-xs"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={busy || name.trim() === ""}
        >
          {busy ? <Spinner /> : null}
          {busy ? "Creating…" : "Create group"}
        </Button>
      </div>
      {error ? <p className="text-destructive text-sm">{error}</p> : null}
    </form>
  );
}
