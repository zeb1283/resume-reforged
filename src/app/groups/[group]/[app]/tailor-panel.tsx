"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { PROVIDER_LIST } from "@/lib/llm/models";
import type { ProviderId } from "@/lib/schema/settings";
import { copyBaseToResumeAction } from "./finalize-actions";

interface TailorPanelProps {
  groupSlug: string;
  appSlug: string;
  hasResume: boolean;
  /** Whether job.md has content — tailoring needs one. */
  hasJobDescription: boolean;
  /** Whether the group has a base resume to branch from manually. */
  hasBase: boolean;
  /** Which providers have an API key configured (booleans only — no keys). */
  providerKeys: Record<ProviderId, boolean>;
  /** Preselected "provider:model", from settings.defaultModel. */
  initialSelection: string;
}

type PanelState =
  | { phase: "idle" }
  | { phase: "streaming"; bullets: number; entries: number }
  | { phase: "done"; flagged: number; skillFlagged: number }
  | { phase: "error"; message: string };

interface PartialEntry {
  bullets?: unknown[];
}
interface PartialWorkEntry {
  positions?: PartialEntry[];
}
interface PartialResume {
  work?: PartialWorkEntry[];
  projects?: PartialEntry[];
  extras?: PartialEntry[];
}

function countProgress(object: PartialResume): {
  bullets: number;
  entries: number;
} {
  let bullets = 0;
  let entries = 0;
  const workPositions = Array.isArray(object.work)
    ? object.work.flatMap((entry) =>
        Array.isArray(entry?.positions) ? entry.positions : [],
      )
    : [];
  for (const section of [workPositions, object.projects, object.extras]) {
    if (!Array.isArray(section)) continue;
    entries += section.length;
    for (const entry of section) {
      if (Array.isArray(entry?.bullets)) bullets += entry.bullets.length;
    }
  }
  return { bullets, entries };
}

/** "2 bullets and 1 skill", omitting whichever count is zero. */
function flaggedSummary(bullets: number, skills: number): string {
  const parts: string[] = [];
  if (bullets > 0) parts.push(`${bullets} bullet${bullets === 1 ? "" : "s"}`);
  if (skills > 0) parts.push(`${skills} skill${skills === 1 ? "" : "s"}`);
  return parts.join(" and ");
}

export function TailorPanel({
  groupSlug,
  appSlug,
  hasResume,
  hasJobDescription,
  hasBase,
  providerKeys,
  initialSelection,
}: TailorPanelProps) {
  const router = useRouter();
  const [selection, setSelection] = useState(initialSelection);
  const [state, setState] = useState<PanelState>({ phase: "idle" });
  const [copying, startCopy] = useTransition();
  const [copyError, setCopyError] = useState<string | null>(null);

  const [provider, model] = selection.split(":") as [ProviderId, string];
  const hasKey = providerKeys[provider] === true;
  const streaming = state.phase === "streaming";

  function startFromBase() {
    setCopyError(null);
    startCopy(async () => {
      const result = await copyBaseToResumeAction(groupSlug, appSlug);
      if (!result.ok) {
        setCopyError(result.error);
        return;
      }
      router.refresh();
    });
  }

  async function generate() {
    setState({ phase: "streaming", bullets: 0, entries: 0 });
    try {
      const response = await fetch("/api/tailor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ group: groupSlug, app: appSlug, provider, model }),
      });
      if (!response.ok || response.body === null) {
        const payload = (await response.json().catch(() => null)) as {
          error?: string;
        } | null;
        setState({
          phase: "error",
          message: payload?.error ?? `Request failed (${response.status}).`,
        });
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const lineText of lines) {
          if (lineText.trim() === "") continue;
          const event = JSON.parse(lineText) as
            | { type: "partial"; object: PartialResume }
            | { type: "done"; provenance: unknown[]; skillFlags: unknown[] }
            | { type: "error"; message: string };
          if (event.type === "partial") {
            setState({ phase: "streaming", ...countProgress(event.object) });
          } else if (event.type === "done") {
            finished = true;
            setState({
              phase: "done",
              flagged: event.provenance.length,
              skillFlagged: event.skillFlags.length,
            });
            router.refresh();
          } else {
            finished = true;
            setState({ phase: "error", message: event.message });
          }
        }
      }
      if (!finished) {
        setState({
          phase: "error",
          message: "The generation stream ended unexpectedly.",
        });
      }
    } catch (error) {
      setState({
        phase: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <select
          value={selection}
          onChange={(event) => setSelection(event.target.value)}
          disabled={streaming}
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
                  {providerKeys[providerInfo.id] ? "" : " — no API key"}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <Button
          onClick={generate}
          disabled={streaming || !hasKey || !hasJobDescription}
        >
          {streaming ? <Spinner /> : null}
          {streaming
            ? "Generating…"
            : hasResume
              ? "Regenerate resume"
              : "Generate resume"}
        </Button>
      </div>

      {!hasJobDescription ? (
        <p className="text-muted-foreground text-sm">
          No job description yet — add one below to tailor with AI, or edit the
          resume manually.
        </p>
      ) : !hasKey ? (
        <p className="text-muted-foreground text-sm">
          No API key for this provider — add one in Settings.
        </p>
      ) : null}

      {!hasResume && hasBase ? (
        <div className="flex items-center gap-3">
          <Button
            variant="outline"
            onClick={startFromBase}
            disabled={copying}
          >
            {copying ? <Spinner /> : null}
            Start from group base
          </Button>
          <span className="text-forge-faint text-[13px]">
            Branch the group&apos;s base resume to edit by hand — no LLM.
          </span>
          {copyError ? (
            <span className="text-destructive text-sm" role="alert">
              {copyError}
            </span>
          ) : null}
        </div>
      ) : null}

      {state.phase === "streaming" ? (
        <p className="text-muted-foreground text-sm" role="status">
          Generating… {state.bullets} bullet{state.bullets === 1 ? "" : "s"}{" "}
          across {state.entries} entr{state.entries === 1 ? "y" : "ies"} so
          far.
        </p>
      ) : null}
      {state.phase === "done" ? (
        <p className="text-sm" role="status">
          Saved as a new revision.{" "}
          {state.flagged > 0 || state.skillFlagged > 0
            ? `${flaggedSummary(state.flagged, state.skillFlagged)} flagged for review below.`
            : "Every bullet and skill keyword traces to your source material."}
        </p>
      ) : null}
      {state.phase === "error" ? (
        <p className="text-destructive text-sm" role="alert">
          {state.message}
        </p>
      ) : null}
    </div>
  );
}
