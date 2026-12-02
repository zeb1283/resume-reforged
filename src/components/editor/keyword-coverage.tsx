"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { acceptIntakeBullets } from "@/app/source/actions";
import {
  addSourceBulletTagAction,
  addSourceSkillKeywordAction,
} from "@/app/groups/[group]/[app]/enrich-actions";
import { extractJobKeywordsAction } from "@/app/groups/[group]/[app]/keywords-actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { DraftBulletFields } from "@/components/draft-bullet-fields";
import { ModelOptions } from "@/components/model-options";
import {
  hashText,
  matchKeywords,
  resumeTextCorpus,
  sourceTextCorpus,
  type JobKeywords,
  type KeywordCoverage,
} from "@/lib/schema/keywords";
import { parseResume } from "@/lib/schema/resume";
import type { ProviderId } from "@/lib/schema/settings";
import type { SourceMaterial } from "@/lib/schema/source";
import {
  listSkillGroups,
  listSourceBullets,
  type SkillGroupTarget,
  type SourceBulletRef,
} from "@/lib/schema/source-enrich";
import {
  intakeTargetLabel,
  listIntakeContainers,
  listSourceTopics,
  type DraftBullet,
  type IntakeContainer,
} from "@/lib/schema/source-intake";

interface KeywordCoveragePanelProps {
  groupSlug: string;
  appSlug: string;
  /** The live editor text — coverage recomputes against it as you type. */
  resumeText: string;
  /** Extracted keywords (keywords.json), or null if none extracted yet. */
  keywords: JobKeywords | null;
  /** Current job.md — for the extract control and the stale check. */
  jobDescription: string;
  /** Parsed source material — needed to claim missing keywords; null if invalid. */
  source: SourceMaterial | null;
  /** Which providers have an API key configured (booleans only — no keys). */
  providerKeys: Record<ProviderId, boolean>;
  /** Preselected "provider:model", from settings.defaultModel. */
  initialSelection: string;
}

/** Which missing keyword the user is claiming, and from which list. */
interface Claiming {
  keyword: string;
  kind: "hard" | "soft";
}

/** One keyword row (hard or soft): count headline + missing-first chip list. */
function CoverageList({
  label,
  kind,
  coverage,
  inSource,
  onClaim,
}: {
  label: string;
  kind: "hard" | "soft";
  coverage: KeywordCoverage;
  /** Missing keywords already in the source — rendered as dashed, no claim. */
  inSource?: Set<string>;
  /** Present ⇒ missing chips are claim buttons; absent ⇒ plain chips. */
  onClaim?: (claiming: Claiming) => void;
}) {
  const total = coverage.matched.length + coverage.missing.length;
  if (total === 0) return null;
  return (
    <div>
      <div className="text-forge-faint font-mono text-[11px]">
        {label}: {coverage.matched.length}/{total} covered
      </div>
      <div className="mt-2 flex flex-wrap gap-1.5">
        {coverage.missing.map((keyword, index) =>
          inSource?.has(keyword) ? (
            <span
              key={`missing-${index}`}
              className="border-forge-border-orange text-forge-warn-text rounded border border-dashed px-2 py-0.5 text-[12px]"
              title="In your source material — add it to the resume."
            >
              {keyword} →
            </span>
          ) : onClaim ? (
            <button
              key={`missing-${index}`}
              type="button"
              onClick={() => onClaim({ keyword, kind })}
              className="border-forge-border-orange text-forge-warn-text hover:bg-forge-orange-tint rounded border px-2 py-0.5 text-[12px]"
              title={`Claim "${keyword}" into your source material`}
            >
              {keyword} +
            </button>
          ) : (
            <span
              key={`missing-${index}`}
              className="border-forge-border-orange text-forge-warn-text rounded border px-2 py-0.5 text-[12px]"
            >
              {keyword}
            </span>
          ),
        )}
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
  source,
  providerKeys,
  initialSelection,
}: KeywordCoveragePanelProps) {
  const router = useRouter();
  const [selection, setSelection] = useState(initialSelection);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [claiming, setClaiming] = useState<Claiming | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  // Which keywords the source already covers (same matcher, source corpus). A
  // missing-from-resume keyword that's in source needs an edit, not a claim.
  // Recomputes after a claim's router.refresh() re-feeds the saved source.
  const sourcePresence = useMemo(() => {
    if (keywords === null || source === null) return null;
    const corpus = sourceTextCorpus(source);
    return {
      hard: new Set(matchKeywords(keywords.hard, corpus).matched),
      soft: new Set(matchKeywords(keywords.soft, corpus).matched),
    };
  }, [keywords, source]);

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

  // A claim added something to the source: re-feed the source prop (so a newly
  // vouched keyword stops skill-flagging and its chip goes dashed) and tell the
  // user to add it to the resume.
  function onClaimed(message: string) {
    setClaiming(null);
    setNotice(message);
    router.refresh();
  }

  function beginClaim(next: Claiming) {
    setNotice(null);
    setClaiming(next);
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
          <ModelOptions providerKeys={providerKeys} />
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

      {notice ? (
        <p className="text-forge-green border-forge-green/40 rounded-md border px-3 py-2 text-[12.5px]">
          {notice}
        </p>
      ) : null}

      {claiming && source !== null ? (
        <ClaimPanel
          key={claiming.keyword}
          claiming={claiming}
          source={source}
          groupSlug={groupSlug}
          appSlug={appSlug}
          provider={provider}
          model={model}
          hasKey={hasKey}
          onClose={() => setClaiming(null)}
          onClaimed={onClaimed}
        />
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
          {source === null ? (
            <p className="text-forge-ghost text-[11.5px]">
              Fix the source material to claim missing keywords into it.
            </p>
          ) : (
            <p className="text-forge-ghost text-[11.5px]">
              Dashed <span className="font-mono">→</span> keywords are already
              in your source — add them to the resume. Click a{" "}
              <span className="font-mono">+</span> keyword to claim it into your
              source material.
            </p>
          )}
          <CoverageList
            label="Hard"
            kind="hard"
            coverage={coverage.hard}
            inSource={sourcePresence?.hard}
            onClaim={source !== null ? beginClaim : undefined}
          />
          <CoverageList
            label="Soft"
            kind="soft"
            coverage={coverage.soft}
            inSource={sourcePresence?.soft}
            onClaim={source !== null ? beginClaim : undefined}
          />
        </div>
      )}
    </div>
  );
}

const claimSelectClass =
  "border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-8 w-full rounded-md border px-2.5 font-mono text-[12px] outline-none disabled:opacity-50";

type ClaimMode = "skill" | "bullet" | "describe";

/** Compact draft row for the describe-it path (a slim intake-panel copy). */
interface DraftRow extends Pick<DraftBullet, "priority" | "topic"> {
  include: boolean;
  text: string;
  skills: string;
}

/**
 * The claim surface for one missing keyword, inline under the chip lists. Three
 * paths: add to a skills group, tag an existing bullet, or "describe it" (the
 * M16 intake pipeline, drafted/reviewed/accepted). Hard keywords default to the
 * skills path, soft keywords to describe-it.
 */
function ClaimPanel({
  claiming,
  source,
  groupSlug,
  appSlug,
  provider,
  model,
  hasKey,
  onClose,
  onClaimed,
}: {
  claiming: Claiming;
  source: SourceMaterial;
  groupSlug: string;
  appSlug: string;
  provider: ProviderId;
  model: string;
  hasKey: boolean;
  onClose: () => void;
  onClaimed: (message: string) => void;
}) {
  const { keyword, kind } = claiming;
  const skillGroups = useMemo(() => listSkillGroups(source), [source]);
  const bullets = useMemo(() => listSourceBullets(source), [source]);
  const containers = useMemo(() => listIntakeContainers(source), [source]);
  const topics = useMemo(
    () => listSourceTopics(source).map(({ topic }) => topic),
    [source],
  );

  const [mode, setMode] = useState<ClaimMode>(
    kind === "soft" ? "describe" : "skill",
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [skillGroupIndex, setSkillGroupIndex] = useState(0);
  const [bulletIndex, setBulletIndex] = useState(0);

  // describe-it state
  const [containerIndex, setContainerIndex] = useState(0);
  const [description, setDescription] = useState("");
  const [drafts, setDrafts] = useState<DraftRow[] | null>(null);

  async function addSkill() {
    const target: SkillGroupTarget | undefined = skillGroups[skillGroupIndex];
    if (!target) return;
    setBusy(true);
    setError(null);
    const result = await addSourceSkillKeywordAction(
      groupSlug,
      appSlug,
      target,
      keyword,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClaimed(
      result.added
        ? `Added "${keyword}" to source — the chip goes dashed; now add it to the resume.`
        : `"${keyword}" is already in "${target.name}".`,
    );
  }

  async function addBulletTag() {
    const bullet: SourceBulletRef | undefined = bullets[bulletIndex];
    if (!bullet) return;
    setBusy(true);
    setError(null);
    const result = await addSourceBulletTagAction(
      groupSlug,
      appSlug,
      bullet.id,
      keyword,
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onClaimed(
      result.added
        ? `Tagged a source bullet with "${keyword}" — the chip goes dashed; now add it to the resume.`
        : `That bullet already carries "${keyword}".`,
    );
  }

  const container: IntakeContainer | undefined =
    containers[containerIndex] ?? containers[0];

  async function draft() {
    if (!container) return;
    setBusy(true);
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
            label: intakeTargetLabel(container.target),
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
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  async function acceptDrafts() {
    if (!container || drafts === null) return;
    const selected = drafts.filter(
      (row) => row.include && row.text.trim() !== "",
    );
    if (selected.length === 0) return;
    setBusy(true);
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
      if (!result.ok) {
        setError(result.error);
        return;
      }
      onClaimed(
        `Added ${selected.length} bullet${selected.length === 1 ? "" : "s"} to ${intakeTargetLabel(
          container.target,
        )} — now add "${keyword}" to the resume.`,
      );
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setBusy(false);
    }
  }

  function updateDraft(index: number, patch: Partial<DraftRow>) {
    setDrafts((rows) =>
      rows === null
        ? rows
        : rows.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    );
  }

  const modes: { id: ClaimMode; label: string }[] = [
    { id: "skill", label: "Skills group" },
    { id: "bullet", label: "Tag a bullet" },
    { id: "describe", label: "Describe it" },
  ];

  return (
    <div className="border-border bg-forge-inset flex flex-col gap-3 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-forge-heading text-[12.5px]">
          Claim <span className="font-mono">{keyword}</span> into source
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-forge-ghost hover:text-forge-muted font-mono text-[11px]"
        >
          close ✕
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {modes.map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => {
              setMode(entry.id);
              setError(null);
            }}
            disabled={busy}
            className={`rounded border px-2 py-0.5 text-[11.5px] disabled:opacity-50 ${
              mode === entry.id
                ? "border-forge-border-orange text-forge-heading"
                : "border-border text-forge-faint"
            }`}
          >
            {entry.label}
          </button>
        ))}
      </div>

      {mode === "skill" ? (
        skillGroups.length === 0 ? (
          <p className="text-forge-faint text-[12px]">
            No skills groups in your source yet — add one in the source editor.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <select
              value={skillGroupIndex}
              onChange={(event) => setSkillGroupIndex(Number(event.target.value))}
              disabled={busy}
              className={claimSelectClass}
            >
              {skillGroups.map((group) => (
                <option key={group.index} value={group.index}>
                  {group.name}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={addSkill} disabled={busy}>
              {busy ? <Spinner className="size-3.5" /> : null}
              Add to group
            </Button>
          </div>
        )
      ) : null}

      {mode === "bullet" ? (
        bullets.length === 0 ? (
          <p className="text-forge-faint text-[12px]">
            No source bullets to tag yet.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            <select
              value={bulletIndex}
              onChange={(event) => setBulletIndex(Number(event.target.value))}
              disabled={busy}
              className={claimSelectClass}
            >
              {bullets.map((bullet, index) => (
                <option key={bullet.id} value={index}>
                  {bullet.container}: {bullet.text.slice(0, 60)}
                  {bullet.text.length > 60 ? "…" : ""}
                </option>
              ))}
            </select>
            <Button size="sm" onClick={addBulletTag} disabled={busy}>
              {busy ? <Spinner className="size-3.5" /> : null}
              Tag bullet
            </Button>
          </div>
        )
      ) : null}

      {mode === "describe" ? (
        <div className="flex flex-col gap-2">
          {drafts === null ? (
            <>
              <select
                value={containerIndex}
                onChange={(event) =>
                  setContainerIndex(Number(event.target.value))
                }
                disabled={busy}
                className={claimSelectClass}
              >
                {containers.map((entry, index) => (
                  <option key={index} value={index}>
                    {intakeTargetLabel(entry.target)}
                    {entry.current ? " (current)" : ""}
                  </option>
                ))}
              </select>
              <Textarea
                rows={3}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                disabled={busy}
                placeholder={`What did you do that demonstrates "${keyword}"? Include numbers and tech.`}
              />
              <Button
                size="sm"
                onClick={draft}
                disabled={busy || !hasKey || description.trim() === ""}
              >
                {busy ? <Spinner className="size-3.5" /> : null}
                Draft bullets
              </Button>
              {!hasKey ? (
                <p className="text-forge-faint text-[11.5px]">
                  No API key for this provider — add one in Settings.
                </p>
              ) : null}
            </>
          ) : (
            <>
              <p className="text-forge-faint text-[12px]">
                {drafts.length} draft{drafts.length === 1 ? "" : "s"} — edit
                freely; only checked bullets are added.
              </p>
              <ul className="flex flex-col gap-2">
                {drafts.map((row, index) => (
                  <li
                    key={index}
                    className="border-border bg-card flex items-start gap-2 rounded-md border p-2"
                  >
                    <input
                      type="checkbox"
                      checked={row.include}
                      onChange={(event) =>
                        updateDraft(index, { include: event.target.checked })
                      }
                      disabled={busy}
                      className="mt-1.5"
                      aria-label={`Include bullet ${index + 1}`}
                    />
                    <div className="flex flex-1 flex-col gap-1.5">
                      <Textarea
                        rows={2}
                        value={row.text}
                        onChange={(event) =>
                          updateDraft(index, { text: event.target.value })
                        }
                        disabled={!row.include || busy}
                      />
                      <Input
                        value={row.skills}
                        onChange={(event) =>
                          updateDraft(index, { skills: event.target.value })
                        }
                        disabled={!row.include || busy}
                        placeholder="skills, comma-separated"
                        className="h-7 font-mono text-[12px]"
                      />
                      <DraftBulletFields
                        priority={row.priority}
                        topic={row.topic}
                        topics={topics}
                        disabled={!row.include || busy}
                        onChange={(patch) => updateDraft(index, patch)}
                      />
                    </div>
                  </li>
                ))}
              </ul>
              <div className="flex items-center gap-2">
                <Button size="sm" onClick={acceptDrafts} disabled={busy}>
                  {busy ? <Spinner className="size-3.5" /> : null}
                  Accept
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => setDrafts(null)}
                  disabled={busy}
                >
                  Back
                </Button>
              </div>
            </>
          )}
        </div>
      ) : null}

      {error ? (
        <p className="text-destructive text-[12px]" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
