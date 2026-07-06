"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { extractJobKeywordsAction } from "@/app/groups/[group]/[app]/keywords-actions";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PROVIDER_LIST } from "@/lib/llm/models";
import {
  hashText,
  matchKeywords,
  resumeTextCorpus,
  type JobKeywords,
  type KeywordCoverage,
} from "@/lib/schema/keywords";
import { parseResume } from "@/lib/schema/resume";
import type { ProviderId } from "@/lib/schema/settings";

interface KeywordCoveragePanelProps {
  groupSlug: string;
  appSlug: string;
  /** The live editor text — coverage recomputes against it as you type. */
  resumeText: string;
  /** Extracted keywords (keywords.json), or null if none extracted yet. */
  keywords: JobKeywords | null;
  /** Current job.md — for the extract control and the stale check. */
  jobDescription: string;
  /** Which providers have an API key configured (booleans only — no keys). */
  providerKeys: Record<ProviderId, boolean>;
  /** Preselected "provider:model", from settings.defaultModel. */
  initialSelection: string;
}

/** One keyword row (hard or soft): count headline + missing-first chip list. */
function CoverageList({
  label,
  coverage,
}: {
  label: string;
  coverage: KeywordCoverage;
}) {
  const total = coverage.matched.length + coverage.missing.length;
  if (total === 0) return null;
  return (
    <div>
      <div className="text-forge-faint font-mono text-[11px]">
        {label}: {coverage.matched.length}/{total} covered
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {coverage.missing.map((keyword, index) => (
          <span
            key={`missing-${index}`}
            className="border-forge-border-orange text-forge-warn-text rounded border px-2 py-0.5 text-[12px]"
          >
            {keyword}
          </span>
        ))}
        {coverage.matched.map((keyword, index) => (
          <span
            key={`matched-${index}`}
            className="border-border text-forge-faint rounded border px-2 py-0.5 text-[12px]"
          >
            {keyword}
          </span>
        ))}
      </div>
    </div>
  );
}

export function KeywordCoveragePanel({
  groupSlug,
  appSlug,
  resumeText,
  keywords,
  jobDescription,
  providerKeys,
  initialSelection,
}: KeywordCoveragePanelProps) {
  const router = useRouter();
  const [selection, setSelection] = useState(initialSelection);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const [provider, model] = selection.split(":") as [ProviderId, string];
  const hasKey = providerKeys[provider] === true;
  const hasJobDescription = jobDescription.trim() !== "";
  const stale =
    keywords !== null && keywords.jobHash !== hashText(jobDescription);

  // Matched vs. missing is recomputed from the live editor text, so the counts
  // move as you edit — no re-extraction needed. Extraction (the LLM call) is
  // the only server round-trip.
  const coverage = useMemo(() => {
    if (keywords === null) return null;
    const parsed = parseResume(resumeText);
    if (!parsed.ok) return null;
    const corpus = resumeTextCorpus(parsed.data);
    return {
      hard: matchKeywords(keywords.hard, corpus),
      soft: matchKeywords(keywords.soft, corpus),
    };
  }, [keywords, resumeText]);

  function extract() {
    setError(null);
    startTransition(async () => {
      const result = await extractJobKeywordsAction(
        groupSlug,
        appSlug,
        provider,
        model,
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="border-border bg-card flex min-h-0 flex-1 flex-col gap-4 overflow-auto rounded-lg border p-4">
      <div>
        <div className="forge-micro text-forge-ghost">JD keyword coverage</div>
        <p className="text-forge-faint mt-1.5 text-[12.5px] leading-[1.5]">
          Which keywords this posting screens for appear in your resume.
          Recomputed as you edit.
        </p>
      </div>

      <div className="flex gap-2">
        <select
          value={selection}
          onChange={(event) => setSelection(event.target.value)}
          disabled={pending}
          className="border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-9 flex-1 rounded-md border px-3 font-mono text-[12px] outline-none disabled:opacity-50"
        >
          {PROVIDER_LIST.map((providerInfo) => (
            <optgroup key={providerInfo.id} label={providerInfo.label}>
              {providerInfo.models.map((modelOption) => (
                <option
                  key={modelOption.id}
                  value={`${providerInfo.id}:${modelOption.id}`}
                >
                  {modelOption.label}
                  {providerKeys[providerInfo.id] ? "" : " — no key"}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <Button
          size="sm"
          onClick={extract}
          disabled={pending || !hasKey || !hasJobDescription}
        >
          {pending ? <Spinner className="size-3.5" /> : null}
          {pending
            ? "Extracting…"
            : keywords !== null
              ? "Re-extract"
              : "Extract keywords"}
        </Button>
      </div>

      {!hasJobDescription ? (
        <p className="text-muted-foreground text-[12.5px]">
          No job description yet — add one on the application page to extract
          keywords.
        </p>
      ) : !hasKey ? (
        <p className="text-muted-foreground text-[12.5px]">
          No API key for this provider — add one in Settings.
        </p>
      ) : null}

      {error ? (
        <p className="text-destructive text-[12.5px]" role="alert">
          {error}
        </p>
      ) : null}

      {stale ? (
        <p className="text-forge-warn-text bg-forge-inset border-forge-border-orange rounded-md border px-3 py-2 text-[12.5px]">
          job.md changed since these keywords were extracted — re-extract to
          refresh.
        </p>
      ) : null}

      {keywords === null ? (
        <p className="text-forge-faint text-[12.5px]">
          No keywords extracted yet.
        </p>
      ) : coverage === null ? (
        <p className="text-forge-faint text-[12.5px]">
          The resume doesn&apos;t validate — coverage updates once it&apos;s
          valid.
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="text-forge-heading text-[13px]">
            {coverage.hard.matched.length}/
            {coverage.hard.matched.length + coverage.hard.missing.length} hard
            {" · "}
            {coverage.soft.matched.length}/
            {coverage.soft.matched.length + coverage.soft.missing.length} soft
            keywords covered
          </div>
          <CoverageList label="Hard" coverage={coverage.hard} />
          <CoverageList label="Soft" coverage={coverage.soft} />
        </div>
      )}
    </div>
  );
}
