"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  renameGroupAction,
  updateApplicationDetailsAction,
  updateJobDescriptionAction,
} from "@/app/groups/actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";

/**
 * Dashboard group name: a link in view mode, an inline rename form when the
 * pencil is clicked. Only the display name changes — slugs are immutable.
 */
export function RenameGroupControl({
  slug,
  name,
}: {
  slug: string;
  name: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await renameGroupAction(slug, value);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  function cancel() {
    setEditing(false);
    setError(null);
  }

  if (!editing) {
    return (
      <span className="flex min-w-0 items-center gap-1.5">
        <Link
          href={`/groups/${slug}`}
          className="text-forge-heading truncate text-sm font-semibold hover:underline"
        >
          {name}
        </Link>
        <button
          type="button"
          aria-label={`Rename “${name}”`}
          className="text-forge-faint hover:text-forge-muted font-mono text-[10px]"
          onClick={() => {
            setValue(name);
            setEditing(true);
          }}
        >
          rename
        </button>
      </span>
    );
  }

  return (
    <span className="flex items-center gap-2">
      <Input
        aria-label="Group name"
        autoFocus
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") cancel();
        }}
        disabled={pending}
        className="h-7 w-[220px] text-[13px]"
      />
      <Button type="button" size="sm" onClick={save} disabled={pending}>
        {pending ? <Spinner /> : null}
        Save
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={cancel}
        disabled={pending}
      >
        Cancel
      </Button>
      {error ? (
        <span className="text-destructive text-xs" role="alert">
          {error}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Application page heading: “Company — Title” with an inline edit form to fix
 * either. The application slug is immutable and stays as created.
 */
export function ApplicationTitleEditor({
  groupSlug,
  appSlug,
  company,
  title,
}: {
  groupSlug: string;
  appSlug: string;
  company: string;
  title: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [companyValue, setCompanyValue] = useState(company);
  const [titleValue, setTitleValue] = useState(title);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateApplicationDetailsAction(
        groupSlug,
        appSlug,
        companyValue,
        titleValue,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  function cancel() {
    setEditing(false);
    setError(null);
  }

  if (!editing) {
    return (
      <div className="flex min-w-0 items-center gap-2">
        <h1 className="text-forge-heading truncate text-xl font-semibold tracking-[-0.01em]">
          {company} — {title}
        </h1>
        <button
          type="button"
          aria-label="Edit company and title"
          className="text-forge-faint hover:text-forge-muted shrink-0 font-mono text-[10px]"
          onClick={() => {
            setCompanyValue(company);
            setTitleValue(title);
            setEditing(true);
          }}
        >
          edit
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label="Company"
        autoFocus
        value={companyValue}
        onChange={(event) => setCompanyValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") cancel();
        }}
        disabled={pending}
        placeholder="Company"
        className="h-8 w-[180px]"
      />
      <Input
        aria-label="Job title"
        value={titleValue}
        onChange={(event) => setTitleValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") save();
          if (event.key === "Escape") cancel();
        }}
        disabled={pending}
        placeholder="Job title"
        className="h-8 w-[240px]"
      />
      <Button type="button" size="sm" onClick={save} disabled={pending}>
        {pending ? <Spinner /> : null}
        Save
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={cancel}
        disabled={pending}
      >
        Cancel
      </Button>
      {error ? (
        <span className="text-destructive text-xs" role="alert">
          {error}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Job description card body: read-only job.md with an edit mode that rewrites
 * the file verbatim. No revision snapshots — job.md is not a YAML document.
 */
export function JobDescriptionEditor({
  groupSlug,
  appSlug,
  jobDescription,
}: {
  groupSlug: string;
  appSlug: string;
  jobDescription: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(jobDescription);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    startTransition(async () => {
      const result = await updateJobDescriptionAction(groupSlug, appSlug, text);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setEditing(false);
      router.refresh();
    });
  }

  if (!editing) {
    return (
      <>
        <pre className="border-border text-forge-body max-h-96 overflow-auto rounded-md border px-3 py-2.5 text-sm whitespace-pre-wrap">
          {jobDescription}
        </pre>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start"
          onClick={() => {
            setText(jobDescription);
            setEditing(true);
          }}
        >
          Edit job description
        </Button>
      </>
    );
  }

  return (
    <>
      <Textarea
        aria-label="Job description"
        autoFocus
        value={text}
        onChange={(event) => setText(event.target.value)}
        disabled={pending}
        rows={14}
        className="font-mono text-[12px] leading-[1.7]"
      />
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" onClick={save} disabled={pending}>
          {pending ? <Spinner /> : null}
          Save
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setEditing(false);
            setError(null);
          }}
          disabled={pending}
        >
          Cancel
        </Button>
        {error ? (
          <span className="text-destructive text-xs" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </>
  );
}
