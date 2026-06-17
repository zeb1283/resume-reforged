"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { createApplicationAction } from "./actions";

interface GroupOption {
  slug: string;
  name: string;
}

export function NewApplicationForm({
  groups,
  initialGroup,
}: {
  groups: GroupOption[];
  initialGroup: string | null;
}) {
  const router = useRouter();
  const hasGroups = groups.length > 0;
  const validInitial =
    initialGroup !== null && groups.some((g) => g.slug === initialGroup);

  const [mode, setMode] = useState<"branch" | "new-group">(
    hasGroups ? "branch" : "new-group",
  );
  const [groupSlug, setGroupSlug] = useState(
    validInitial ? initialGroup : (groups[0]?.slug ?? ""),
  );
  const [groupName, setGroupName] = useState("");
  const [company, setCompany] = useState("");
  const [title, setTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result = await createApplicationAction({
        mode,
        groupSlug,
        groupName,
        company,
        title,
        jobDescription,
      });
      if (result.ok) {
        router.push(`/groups/${result.groupSlug}/${result.appSlug}`);
      } else {
        setError(result.error);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-5">
      <div className="flex gap-2">
        <div className="flex flex-1 flex-col gap-2">
          <Label htmlFor="company">Company</Label>
          <Input
            id="company"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            placeholder="Acme Corp"
          />
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <Label htmlFor="title">Job title</Label>
          <Input
            id="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Site Reliability Engineer"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <Label htmlFor="jd">Job description</Label>
        <Textarea
          id="jd"
          value={jobDescription}
          onChange={(event) => setJobDescription(event.target.value)}
          placeholder="Paste the full job description here…"
          rows={10}
          className="font-mono text-sm"
        />
      </div>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-1.5 text-sm font-medium">Role group</legend>
        <label
          className={cn(
            "flex items-start gap-2 text-sm",
            !hasGroups && "text-muted-foreground",
          )}
        >
          <input
            type="radio"
            name="mode"
            checked={mode === "branch"}
            onChange={() => setMode("branch")}
            disabled={!hasGroups}
            className="mt-0.5"
          />
          <span>
            Branch from an existing group&apos;s base resume
            {hasGroups ? "" : " (no groups yet)"}
          </span>
        </label>
        {mode === "branch" ? (
          <select
            aria-label="Group to branch from"
            value={groupSlug}
            onChange={(event) => setGroupSlug(event.target.value)}
            className="border-input h-8 w-full max-w-xs rounded-lg border bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          >
            {groups.map((group) => (
              <option key={group.slug} value={group.slug}>
                {group.name}
              </option>
            ))}
          </select>
        ) : null}
        <label className="flex items-start gap-2 text-sm">
          <input
            type="radio"
            name="mode"
            checked={mode === "new-group"}
            onChange={() => setMode("new-group")}
            className="mt-0.5"
          />
          <span>Start a new role group</span>
        </label>
        {mode === "new-group" ? (
          <Input
            aria-label="New group name"
            value={groupName}
            onChange={(event) => setGroupName(event.target.value)}
            placeholder="e.g. Platform Engineer"
            className="max-w-xs"
          />
        ) : null}
      </fieldset>

      <div className="flex items-center gap-3">
        <Button type="submit" disabled={busy}>
          {busy ? <Spinner /> : null}
          {busy ? "Creating…" : "Create application"}
        </Button>
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
      </div>
    </form>
  );
}
