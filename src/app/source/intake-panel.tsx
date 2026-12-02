"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { DraftBulletFields } from "@/components/draft-bullet-fields";
import { ModelOptions } from "@/components/model-options";
import type { ProviderId } from "@/lib/schema/settings";
import {
  intakeTargetLabel,
  type DraftBullet,
  type IntakeContainer,
} from "@/lib/schema/source-intake";
import { acceptIntakeBullets } from "./actions";

interface IntakePanelProps {
  /** Bullet containers in the saved source (non-empty — the parent gates). */
  containers: IntakeContainer[];
  /** Bullet topics in the saved source. */
  topics: string[];
  /** Which providers have an API key configured (booleans only — no keys). */
  providerKeys: Record<ProviderId, boolean>;
  /** Preselected "provider:model", from settings.defaultModel. */
  initialSelection: string;
  /** Accepting rewrites source.yaml — blocked while the editor has unsaved edits. */
  editorDirty: boolean;
  onAccepted(text: string, notice: string): void;
}

interface DraftRow extends Pick<DraftBullet, "priority" | "topic"> {
  include: boolean;
  text: string;
  /** Comma-separated in the UI; parsed back to a list on accept. */
  skills: string;
}

type Phase = "compose" | "drafting" | "review" | "accepting";

const SECTION_LABELS: Record<IntakeContainer["target"]["section"], string> = {
  work: "Work",
  projects: "Projects",
  extras: "Extras",
};

export function IntakePanel({
  containers,
  topics,
  providerKeys,
  initialSelection,
  editorDirty,
  onAccepted,
}: IntakePanelProps) {
  const [containerIndex, setContainerIndex] = useState(0);
  const [description, setDescription] = useState("");
  const [selection, setSelection] = useState(initialSelection);
  const [phase, setPhase] = useState<Phase>("compose");
  const [drafts, setDrafts] = useState<DraftRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  const container = containers[containerIndex] ?? containers[0];
  const label = intakeTargetLabel(container.target);
  const [provider, model] = selection.split(":") as [ProviderId, string];
  const hasKey = providerKeys[provider] === true;
  const busy = phase === "drafting" || phase === "accepting";

  const sections = (["work", "projects", "extras"] as const)
    .map((section) => ({
      section,
      items: containers
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry }) => entry.target.section === section),
    }))
    .filter(({ items }) => items.length > 0);

  async function draft() {
    setPhase("drafting");
    setError(null);
    try {
      const response = await fetch("/api/intake", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          model,
          description,
          container: {
            section: container.target.section,
            label,
            current: container.current,
          },
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        bullets?: DraftBullet[];
        error?: string;
      } | null;
      if (!response.ok || !payload?.bullets) {
        setError(payload?.error ?? `Request failed (${response.status}).`);
        setPhase("compose");
        return;
      }
      setDrafts(
        payload.bullets.map((bullet) => ({
          include: true,
          text: bullet.text,
          skills: bullet.skills.join(", "),
          priority: bullet.priority,
          topic: bullet.topic,
        })),
      );
      setPhase("review");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setPhase("compose");
    }
  }

  const selected = drafts.filter(
    (row) => row.include && row.text.trim() !== "",
  );

  async function accept() {
    setPhase("accepting");
    setError(null);
    try {
      const result = await acceptIntakeBullets(
        container.target,
        selected.map((row) => ({
          text: row.text.trim(),
          skills: row.skills
            .split(",")
            .map((s) => s.trim())
            .filter((s) => s !== ""),
          priority: row.priority,
          topic: row.topic,
        })),
      );
      if (result.ok) {
        onAccepted(
          result.text,
          `Added ${selected.length} bullet${selected.length === 1 ? "" : "s"} to ${label} — saved as a new revision.`,
        );
      } else {
        setError(result.error);
        setPhase("review");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
      setPhase("review");
    }
  }

  function updateDraft(index: number, patch: Partial<DraftRow>) {
    setDrafts((rows) =>
      rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  const selectClass =
    "border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-8 w-full rounded-md border px-2.5 font-mono text-[12px] outline-none disabled:opacity-50";

  return (
    <section className="border-border bg-card flex h-full min-h-0 flex-1 flex-col rounded-lg border">
      <div className="forge-micro text-forge-ghost border-border border-b px-4 py-3.5">
        Add accomplishment
      </div>

      {phase === "compose" || phase === "drafting" ? (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3.5">
          <div className="flex flex-col gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="forge-micro text-forge-muted">Add to</span>
              <select
                value={containerIndex}
                onChange={(event) =>
                  setContainerIndex(Number(event.target.value))
                }
                disabled={busy}
                className={selectClass}
              >
                {sections.map(({ section, items }) => (
                  <optgroup key={section} label={SECTION_LABELS[section]}>
                    {items.map(({ entry, index }) => (
                      <option key={index} value={index}>
                        {intakeTargetLabel(entry.target)}
                        {entry.current ? " (current)" : ""}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="forge-micro text-forge-muted">Model</span>
              <select
                value={selection}
                onChange={(event) => setSelection(event.target.value)}
                disabled={busy}
                className={selectClass}
              >
                <ModelOptions providerKeys={providerKeys} />
              </select>
            </label>
          </div>

          <Textarea
            rows={4}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            disabled={busy}
            placeholder="What did you do? Include the numbers and tech you want reflected in the bullets."
          />

          <div className="flex items-center gap-3">
            <Button
              size="sm"
              onClick={draft}
              disabled={busy || !hasKey || description.trim() === ""}
            >
              {phase === "drafting" ? <Spinner className="size-3.5" /> : null}
              {phase === "drafting" ? "Drafting…" : "Draft bullets"}
            </Button>
            {!hasKey ? (
              <p className="text-muted-foreground text-sm">
                No API key for this provider — add one in Settings.
              </p>
            ) : null}
            {error !== null ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3.5">
          <p className="text-muted-foreground text-sm">
            {drafts.length} draft{drafts.length === 1 ? "" : "s"} for{" "}
            <span className="text-forge-heading">{label}</span> — edit freely;
            only checked bullets are added.
          </p>

          <ul className="flex flex-col gap-2">
            {drafts.map((row, index) => (
              <li
                key={index}
                className="border-border bg-forge-inset flex items-start gap-3 rounded-md border p-3"
              >
                <input
                  type="checkbox"
                  checked={row.include}
                  onChange={(event) =>
                    updateDraft(index, { include: event.target.checked })
                  }
                  disabled={phase === "accepting"}
                  className="mt-2"
                  aria-label={`Include bullet ${index + 1}`}
                />
                <div className="flex flex-1 flex-col gap-2">
                  <Textarea
                    rows={2}
                    value={row.text}
                    onChange={(event) =>
                      updateDraft(index, { text: event.target.value })
                    }
                    disabled={!row.include || phase === "accepting"}
                  />
                  <label className="flex items-center gap-2">
                    <span className="forge-micro text-forge-muted">
                      skills
                    </span>
                    <Input
                      value={row.skills}
                      onChange={(event) =>
                        updateDraft(index, { skills: event.target.value })
                      }
                      disabled={!row.include || phase === "accepting"}
                      placeholder="comma-separated, optional"
                      className="h-7 font-mono text-[12px]"
                    />
                  </label>
                  <DraftBulletFields
                    priority={row.priority}
                    topic={row.topic}
                    topics={topics}
                    disabled={!row.include || phase === "accepting"}
                    onChange={(patch) => updateDraft(index, patch)}
                  />
                </div>
              </li>
            ))}
          </ul>

          {editorDirty ? (
            <p className="text-forge-warn-text text-sm">
              The editor has unsaved changes — save or revert them before
              accepting (accepting rewrites source.yaml).
            </p>
          ) : null}

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              onClick={accept}
              disabled={
                phase === "accepting" || selected.length === 0 || editorDirty
              }
            >
              {phase === "accepting" ? <Spinner className="size-3.5" /> : null}
              {phase === "accepting"
                ? "Adding…"
                : `Accept ${selected.length} bullet${selected.length === 1 ? "" : "s"}`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPhase("compose")}
              disabled={phase === "accepting"}
            >
              Back
            </Button>
            {error !== null ? (
              <p className="text-destructive text-sm" role="alert">
                {error}
              </p>
            ) : null}
          </div>
        </div>
      )}

      <div className="border-border text-forge-ghost border-t px-4 py-2.5 font-mono text-[10px]">
        drafted strictly from what you write — nothing invented
      </div>
    </section>
  );
}
