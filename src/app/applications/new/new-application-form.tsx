"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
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
    <form
      onSubmit={handleSubmit}
      className="border-border bg-card flex flex-col gap-[18px] rounded-lg border p-5"
    >
      <div className="flex gap-3.5">
        <div className="flex flex-1 flex-col gap-2">
          <label
            htmlFor="company"
            className="forge-micro text-forge-ghost"
          >
            Company
          </label>
          <Input
            id="company"
            value={company}
            onChange={(event) => setCompany(event.target.value)}
            placeholder="Acme Corp"
          />
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <label htmlFor="title" className="forge-micro text-forge-ghost">
            Job title
          </label>
          <Input
            id="title"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Site Reliability Engineer"
          />
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <label htmlFor="jd" className="forge-micro text-forge-ghost">
          Job description{" "}
          <span className="text-forge-disabled tracking-normal normal-case">
            — optional, becomes job.md
          </span>
        </label>
        <Textarea
          id="jd"
          value={jobDescription}
          onChange={(event) => setJobDescription(event.target.value)}
          placeholder="Paste the full job description here…"
          rows={9}
          className="font-mono text-[12px] leading-[1.7]"
        />
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="forge-micro text-forge-ghost mb-1">Role group</legend>

        <label
          onClick={() => hasGroups && setMode("branch")}
          className={cn(
            "flex cursor-pointer flex-col gap-2.5 rounded-[7px] border p-3.5",
            mode === "branch"
              ? "border-forge-border-orange bg-forge-orange-card"
              : "border-border",
            !hasGroups && "opacity-60",
          )}
        >
          <div className="flex items-center gap-2.5">
            <span className="border-forge-border-hover flex size-3.5 shrink-0 items-center justify-center rounded-full border">
              {mode === "branch" ? (
                <span className="bg-forge-orange-logo block size-[7px] rounded-full" />
              ) : null}
            </span>
            <input
              type="radio"
              name="mode"
              checked={mode === "branch"}
              onChange={() => setMode("branch")}
              disabled={!hasGroups}
              className="sr-only"
            />
            <span className="text-forge-heading text-[13px] font-medium">
              Branch from an existing group&apos;s base resume
              {hasGroups ? "" : " (no groups yet)"}
            </span>
          </div>
          {mode === "branch" && hasGroups ? (
            <select
              aria-label="Group to branch from"
              value={groupSlug}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => setGroupSlug(event.target.value)}
              className="border-input bg-forge-inset text-forge-heading focus-visible:border-ring ml-6 h-9 w-full max-w-[280px] rounded-md border px-3 font-mono text-[11.5px] outline-none"
            >
              {groups.map((group) => (
                <option key={group.slug} value={group.slug}>
                  {group.name}
                </option>
              ))}
            </select>
          ) : null}
        </label>

        <label
          onClick={() => setMode("new-group")}
          className={cn(
            "flex cursor-pointer flex-col gap-2.5 rounded-[7px] border p-3.5",
            mode === "new-group"
              ? "border-forge-border-orange bg-forge-orange-card"
              : "border-border",
          )}
        >
          <div className="flex items-center gap-2.5">
            <span className="border-forge-border-hover flex size-3.5 shrink-0 items-center justify-center rounded-full border">
              {mode === "new-group" ? (
                <span className="bg-forge-orange-logo block size-[7px] rounded-full" />
              ) : null}
            </span>
            <input
              type="radio"
              name="mode"
              checked={mode === "new-group"}
              onChange={() => setMode("new-group")}
              className="sr-only"
            />
            <span className="text-forge-heading text-[13px] font-medium">
              Start a new role group
            </span>
          </div>
          {mode === "new-group" ? (
            <Input
              aria-label="New group name"
              value={groupName}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => setGroupName(event.target.value)}
              placeholder="e.g. Platform Engineer"
              className="ml-6 max-w-[280px]"
            />
          ) : null}
        </label>
      </fieldset>

      <div className="border-border flex items-center gap-3.5 border-t pt-4">
        <Button type="submit" disabled={busy}>
          {busy ? <Spinner /> : null}
          {busy ? "Creating…" : "Create application"}
        </Button>
        <span className="text-forge-ghost font-mono text-[10.5px]">
          branches the group base when it has one
        </span>
        {error ? <p className="text-destructive text-sm">{error}</p> : null}
      </div>
    </form>
  );
}
