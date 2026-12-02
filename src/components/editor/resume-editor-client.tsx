"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Document } from "yaml";
import {
  autoFitResume,
  restoreResumeDocument,
  saveResumeDocument,
  trimResumeWithAi,
} from "@/app/groups/[group]/editor-actions";
import { getRevisionSnapshot } from "@/app/revision-actions";
import {
  dateDiagnostics,
  layoutDiagnostics,
  formatPath,
  provenanceDiagnostics,
  skillProvenanceDiagnostics,
  topicDiagnostics,
} from "@/components/editor/diagnostics";
import { DocumentForm } from "@/components/editor/document-form";
import {
  EditorTabs,
  type EditorTabView,
} from "@/components/editor/editor-tabs";
import { KeywordCoveragePanel } from "@/components/editor/keyword-coverage";
import {
  RevisionHistory,
  type SnapshotView,
} from "@/components/editor/revision-history";
import {
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@/components/editor/use-editor-guards";
import { YamlEditor } from "@/components/editor/yaml-editor";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ModelOptions } from "@/components/model-options";
import { checkProvenance, checkSkillProvenance } from "@/lib/llm/provenance";
import { dateConsistencyFlags } from "@/lib/schema/dates";
import type { JobKeywords } from "@/lib/schema/keywords";
import { layoutFlags } from "@/lib/schema/layout";
import { resumeSchema, type Resume } from "@/lib/schema/resume";
import type { ProviderId } from "@/lib/schema/settings";
import type { SourceMaterial } from "@/lib/schema/source";
import { topicDuplicateFlags } from "@/lib/schema/topic-dupes";
import { parseYaml, type YamlIssue } from "@/lib/schema/yaml";
import type { DocumentTarget, RevisionMeta } from "@/lib/storage";

interface PreviewState {
  blobUrl: string | null;
  pageCount: number | null;
  exceedsOnePage: boolean;
  warnings: string[];
}

const EMPTY_PREVIEW: PreviewState = {
  blobUrl: null,
  pageCount: null,
  exceedsOnePage: false,
  warnings: [],
};

// Must exceed the editor's 300ms lint delay so a render is only scheduled
// after the lint pass has judged the text it would render.
const RENDER_DEBOUNCE_MS = 500;

export function ResumeEditorClient({
  target,
  initialText,
  revisions,
  providerKeys,
  initialSelection,
  source,
  downloadName,
  coverage,
}: {
  target: DocumentTarget;
  initialText: string;
  revisions: RevisionMeta[];
  /** Which providers have an API key configured (booleans only — no keys). */
  providerKeys: Record<ProviderId, boolean>;
  /** Preselected "provider:model" for the AI trim, from settings.defaultModel. */
  initialSelection: string;
  /** Parsed source material for live provenance flags; null if it doesn't validate. */
  source: SourceMaterial | null;
  /** File name for the preview PDF download, e.g. "Acme-Platform Engineer.pdf". */
  downloadName: string;
  /**
   * JD keyword coverage inputs — only for application resumes (a base resume
   * has no job description). Absent hides the Coverage tab entirely.
   */
  coverage?: { keywords: JobKeywords | null; jobDescription: string };
}) {
  const router = useRouter();
  const fileName = target.kind === "base" ? "base.yaml" : "resume.yaml";
  // version keys the editor so a restore remounts it with the restored text.
  const [doc, setDoc] = useState({ text: initialText, version: 0 });
  const [text, setText] = useState(initialText);
  const [lastSavedText, setLastSavedText] = useState(initialText);
  // null until the first lint pass completes.
  const [issues, setIssues] = useState<YamlIssue[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [serverIssues, setServerIssues] = useState<YamlIssue[] | null>(null);
  const [tab, setTab] = useState<"preview" | "history" | "coverage">("preview");
  const showCoverage = coverage !== undefined && target.kind === "resume";
  const [viewing, setViewing] = useState<SnapshotView | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [busyRevisionId, setBusyRevisionId] = useState<string | null>(null);

  const [preview, setPreview] = useState<PreviewState>(EMPTY_PREVIEW);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const blobUrlRef = useRef<string | null>(null);
  const renderSeqRef = useRef(0);

  // "Trim to fit" controls, shown only when the preview overflows one page.
  const [trimSelection, setTrimSelection] = useState(initialSelection);
  const [trimBusy, setTrimBusy] = useState<null | "autofit" | "ai">(null);
  const [trimMessage, setTrimMessage] = useState<{
    kind: "info" | "warn";
    text: string;
  } | null>(null);
  const [trimProvider] = trimSelection.split(":") as [ProviderId, string];
  const trimHasKey = providerKeys[trimProvider] === true;

  // Live provenance (M15): recomputed by lintExtras on every valid lint pass.
  // Bullet flags and skill-keyword flags (M19) are counted separately.
  const [provenanceCount, setProvenanceCount] = useState(0);
  const [skillFlagCount, setSkillFlagCount] = useState(0);

  const [view, setView] = useState<EditorTabView>("yaml");

  // In form view the editor is unmounted, so validation and provenance run
  // here instead of in its lint pass — synchronously per form edit.
  const formState = useMemo(() => {
    if (view !== "form") return null;
    const parsed = parseYaml(text, resumeSchema);
    return {
      data: parsed.doc.toJS() as unknown,
      issues: parsed.ok ? [] : parsed.issues,
      flags:
        parsed.ok && source !== null ? checkProvenance(parsed.data, source) : [],
      skillFlags:
        parsed.ok && source !== null
          ? checkSkillProvenance(parsed.data, source)
          : [],
      topicDupes:
        parsed.ok && source !== null
          ? topicDuplicateFlags(parsed.data, source)
          : [],
    };
  }, [view, text, source]);
  const effectiveIssues =
    view === "form" && formState ? formState.issues : issues;
  const flaggedCount =
    view === "form" && formState ? formState.flags.length : provenanceCount;
  const skillCount =
    view === "form" && formState ? formState.skillFlags.length : skillFlagCount;

  const dirty = text !== lastSavedText;
  const valid = effectiveIssues !== null && effectiveIssues.length === 0;
  const lineCount = text.split("\n").length;

  // Switching to YAML remounts the editor on the form's current text;
  // switching to Form is blocked (tab disabled) while the YAML is invalid.
  function selectView(next: EditorTabView) {
    if (next === view) return;
    if (next === "form") {
      if (!valid) return;
      setView("form");
      return;
    }
    setDoc((previous) => ({ text, version: previous.version + 1 }));
    setIssues(formState ? formState.issues : null);
    setView("yaml");
  }

  useUnsavedChangesGuard(dirty);

  // Warning diagnostics on bullets that don't trace to the source material.
  // Runs only on schema-valid passes, so flags always describe current text.
  const lintExtras = useCallback(
    (data: Resume, doc: Document, docText: string) => {
      // Layout limits need no source material, so they lint even without one.
      const layout = layoutDiagnostics(layoutFlags(data), doc, docText.length);
      if (source === null) return layout;
      const flags = checkProvenance(data, source);
      const skillFlags = checkSkillProvenance(data, source);
      setProvenanceCount(flags.length);
      setSkillFlagCount(skillFlags.length);
      return [
        ...provenanceDiagnostics(flags, doc, docText.length),
        ...skillProvenanceDiagnostics(skillFlags, doc, docText.length),
        ...dateDiagnostics(dateConsistencyFlags(data), doc, docText.length),
        ...topicDiagnostics(
          topicDuplicateFlags(data, source),
          doc,
          docText.length,
        ),
        ...layout,
      ];
    },
    [source],
  );

  // Ctrl/Cmd+S: same guards as the Save button.
  useSaveShortcut(() => {
    if (!saving && valid && dirty) void handleSave();
  });

  // Debounced live preview: render only documents the lint pass validated.
  // Invalid YAML schedules nothing, so the last good preview stays up.
  useEffect(() => {
    if (effectiveIssues === null || effectiveIssues.length > 0) return;
    const timer = setTimeout(async () => {
      const seq = ++renderSeqRef.current;
      setRendering(true);
      try {
        const response = await fetch("/api/render", {
          method: "POST",
          body: text,
        });
        if (seq !== renderSeqRef.current) return;
        if (!response.ok) {
          const body = await response.json();
          const detail = body.issues
            ? body.issues
                .map((issue: { message: string }) => issue.message)
                .join("; ")
            : body.error;
          setPreviewError(detail ?? "Render failed");
          return;
        }
        const blob = await response.blob();
        if (seq !== renderSeqRef.current) return;
        if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = URL.createObjectURL(blob);
        const warningsHeader = response.headers.get("X-Render-Warnings");
        setPreview({
          blobUrl: blobUrlRef.current,
          pageCount: Number(response.headers.get("X-Page-Count")),
          exceedsOnePage:
            response.headers.get("X-Exceeds-One-Page") === "true",
          warnings: warningsHeader
            ? JSON.parse(decodeURIComponent(warningsHeader))
            : [],
        });
        setPreviewError(null);
      } catch (error) {
        if (seq === renderSeqRef.current) {
          setPreviewError(
            error instanceof Error ? error.message : "Render failed",
          );
        }
      } finally {
        if (seq === renderSeqRef.current) setRendering(false);
      }
    }, RENDER_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text, effectiveIssues]);

  useEffect(
    () => () => {
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
    },
    [],
  );

  async function handleSave() {
    setSaving(true);
    setServerIssues(null);
    try {
      const result = await saveResumeDocument(target, text);
      if (result.ok) {
        setLastSavedText(text);
        router.refresh();
      } else {
        setServerIssues(result.issues);
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleView(revision: RevisionMeta) {
    setBusyRevisionId(revision.id);
    setHistoryError(null);
    try {
      const snapshot = await getRevisionSnapshot(revision.id);
      if (snapshot === null) {
        setHistoryError("Revision not found.");
      } else {
        setViewing({ revision, text: snapshot });
      }
    } finally {
      setBusyRevisionId(null);
    }
  }

  // Swap in server-produced text (restore / auto-fit / AI trim): remount the
  // editor with it and treat it as the saved baseline.
  function applyServerText(newText: string) {
    setDoc((previous) => ({ text: newText, version: previous.version + 1 }));
    setText(newText);
    setLastSavedText(newText);
    setIssues(null);
    router.refresh();
  }

  async function handleRestore(id: string) {
    setBusyRevisionId(id);
    setHistoryError(null);
    try {
      const result = await restoreResumeDocument(target, id);
      if (result.ok) {
        applyServerText(result.text);
        setViewing(null);
      } else {
        setHistoryError(result.error);
      }
    } finally {
      setBusyRevisionId(null);
    }
  }

  async function handleAutoFit() {
    setTrimBusy("autofit");
    setTrimMessage(null);
    try {
      const result = await autoFitResume(target);
      if (result.ok) {
        applyServerText(result.text);
        setTrimMessage({ kind: "info", text: "Tightened spacing to fit one page." });
      } else {
        setTrimMessage({ kind: "warn", text: result.error });
      }
    } finally {
      setTrimBusy(null);
    }
  }

  async function handleAiTrim() {
    const [provider, model] = trimSelection.split(":") as [ProviderId, string];
    setTrimBusy("ai");
    setTrimMessage(null);
    try {
      const result = await trimResumeWithAi(target, provider, model);
      if (!result.ok) {
        setTrimMessage({ kind: "warn", text: result.error });
        return;
      }
      applyServerText(result.text);
      const flagged = result.provenance.length;
      const skillFlagged = result.skillFlags.length;
      setTrimMessage(
        flagged > 0 || skillFlagged > 0
          ? {
              kind: "warn",
              text: `Trimmed, but ${formatFlagBadge(flagged, skillFlagged)} no longer trace to your source material — review on the application page.`,
            }
          : { kind: "info", text: "Trimmed to fit one page." },
      );
    } finally {
      setTrimBusy(null);
    }
  }

  return (
    <div className="grid min-h-0 flex-1 grid-cols-[1.25fr_0.75fr] gap-3.5">
      {/* editor panel */}
      <div className="border-border bg-card flex min-h-0 flex-col rounded-lg border">
        <div className="border-border flex items-center justify-between gap-3 border-b pr-2 pl-1.5">
          <EditorTabs
            view={view}
            fileName={fileName}
            formDisabled={view === "yaml" && !valid}
            onSelect={selectView}
          />
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving || !valid || !dirty}
          >
            {saving ? <Spinner className="size-3.5" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>

        {view === "form" && formState ? (
          <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
            <DocumentForm
              key={doc.version}
              schema={resumeSchema}
              text={text}
              data={formState.data}
              issues={formState.issues}
              provenance={formState.flags}
              topicDupes={formState.topicDupes}
              onEdit={setText}
            />
          </div>
        ) : (
          <div className="min-h-0 flex-1 px-2 py-3">
            <YamlEditor
              key={doc.version}
              initialValue={doc.text}
              schema={resumeSchema}
              onChange={setText}
              onValidate={setIssues}
              lintExtras={lintExtras}
            />
          </div>
        )}

        {effectiveIssues !== null && effectiveIssues.length > 0 ? (
          <IssueList issues={effectiveIssues} />
        ) : null}
        {serverIssues !== null ? (
          <div className="border-border border-t px-4 py-2.5">
            <p className="text-destructive font-mono text-[11px]">
              Save rejected by the server:
            </p>
            <IssueList issues={serverIssues} bare />
          </div>
        ) : null}

        <div className="border-border flex items-center gap-4 border-t px-4 py-2.5">
          {effectiveIssues === null ? (
            <span className="text-forge-ghost font-mono text-[11px]">
              validating…
            </span>
          ) : valid ? (
            <span className="text-forge-green font-mono text-[11px]">
              ✓ valid{dirty ? " — unsaved changes" : " — saved"}
            </span>
          ) : (
            <span className="text-destructive font-mono text-[11px]">
              {effectiveIssues.length} problem
              {effectiveIssues.length === 1 ? "" : "s"} — fix before saving
            </span>
          )}
          <span className="text-forge-ghost font-mono text-[11px]">
            {view === "form" ? "Form" : "YAML"} · {lineCount} lines
          </span>
          {valid && source !== null && (flaggedCount > 0 || skillCount > 0) ? (
            <span className="text-forge-warn-text ml-auto font-mono text-[11px]">
              ⚠ {formatFlagBadge(flaggedCount, skillCount)}
            </span>
          ) : null}
        </div>
      </div>

      {/* right column: preview / history */}
      <div className="flex min-h-0 flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <Button
            variant={tab === "preview" ? "default" : "outline"}
            size="sm"
            onClick={() => setTab("preview")}
          >
            Preview
          </Button>
          <Button
            variant={tab === "history" ? "default" : "outline"}
            size="sm"
            onClick={() => setTab("history")}
          >
            History
          </Button>
          {showCoverage ? (
            <Button
              variant={tab === "coverage" ? "default" : "outline"}
              size="sm"
              onClick={() => setTab("coverage")}
            >
              Coverage
            </Button>
          ) : null}
          <div className="flex-1" />
          {tab === "preview" && rendering ? (
            <span className="text-forge-faint flex items-center gap-1.5 font-mono text-[11px]">
              <Spinner className="size-3.5" />
              rendering…
            </span>
          ) : null}
          {tab === "preview" && preview.blobUrl ? (
            <Button
              variant="outline"
              size="sm"
              render={<a href={preview.blobUrl} download={downloadName} />}
            >
              Download PDF
            </Button>
          ) : null}
        </div>

        {tab === "preview" ? (
          <>
            {preview.exceedsOnePage ? (
              <div className="border-forge-border-orange bg-forge-orange-tint flex flex-col gap-2.5 rounded-md border px-3 py-2.5">
                <p className="text-forge-warn-text text-[12.5px]">
                  This resume is {preview.pageCount} pages — it must fit on one
                  page. Tighten spacing, or let AI trim the content.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleAutoFit}
                    disabled={trimBusy !== null}
                  >
                    {trimBusy === "autofit" ? (
                      <Spinner className="size-3.5" />
                    ) : null}
                    Auto-fit spacing
                  </Button>
                  <span className="text-forge-ghost font-mono text-[11px]">
                    or
                  </span>
                  <select
                    value={trimSelection}
                    onChange={(event) => setTrimSelection(event.target.value)}
                    disabled={trimBusy !== null}
                    className="border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-8 rounded-md border px-2 font-mono text-[11px] outline-none disabled:opacity-50"
                  >
                    <ModelOptions providerKeys={providerKeys} />
                  </select>
                  <Button
                    size="sm"
                    onClick={handleAiTrim}
                    disabled={trimBusy !== null || !trimHasKey}
                  >
                    {trimBusy === "ai" ? <Spinner className="size-3.5" /> : null}
                    Trim with AI
                  </Button>
                </div>
                {!trimHasKey ? (
                  <p className="text-forge-faint text-[11.5px]">
                    No API key for this provider — add one in Settings to trim
                    with AI.
                  </p>
                ) : null}
                {trimMessage ? (
                  <p
                    className={`text-[11.5px] ${trimMessage.kind === "warn" ? "text-forge-warn-text" : "text-forge-green"}`}
                  >
                    {trimMessage.text}
                  </p>
                ) : null}
              </div>
            ) : null}
            {preview.warnings.map((warning) => (
              <p
                key={warning}
                className="border-forge-border-orange bg-forge-orange-tint text-forge-warn-text rounded-md border px-3 py-2.5 text-[12.5px]"
              >
                Renderer warning: {warning}
              </p>
            ))}
            {issues !== null && issues.length > 0 && preview.blobUrl ? (
              <p className="border-border text-forge-faint rounded-md border px-3 py-2.5 text-[12.5px]">
                Document has errors — showing the last valid preview.
              </p>
            ) : null}
            {previewError ? (
              <p className="border-destructive text-destructive rounded-md border px-3 py-2.5 text-[12.5px]">
                {previewError}
              </p>
            ) : null}
            <div className="border-border min-h-0 flex-1 overflow-hidden rounded-lg border bg-[#100f12]">
              {preview.blobUrl ? (
                <object
                  data={preview.blobUrl}
                  type="application/pdf"
                  className="h-full w-full"
                  aria-label="Resume PDF preview"
                >
                  <p className="text-forge-faint p-4 text-sm">
                    Your browser can&apos;t display PDFs inline — use the
                    download button above.
                  </p>
                </object>
              ) : (
                <p className="text-forge-faint p-4 text-sm">
                  {rendering || issues === null
                    ? "Rendering…"
                    : "No preview yet — fix the document errors to render one."}
                </p>
              )}
            </div>
          </>
        ) : tab === "coverage" && coverage && target.kind === "resume" ? (
          <KeywordCoveragePanel
            groupSlug={target.group}
            appSlug={target.app}
            resumeText={text}
            keywords={coverage.keywords}
            jobDescription={coverage.jobDescription}
            source={source}
            providerKeys={providerKeys}
            initialSelection={initialSelection}
          />
        ) : (
          <div className="border-border bg-card flex min-h-0 flex-1 flex-col rounded-lg border">
            <RevisionHistory
              revisions={revisions}
              viewing={viewing}
              busyRevisionId={busyRevisionId}
              historyError={historyError}
              onView={handleView}
              onRestore={handleRestore}
              onBack={() => setViewing(null)}
            />
          </div>
        )}
      </div>
    </div>
  );
}

/** "2 unsourced bullets · 1 skill" — omits whichever count is zero. */
function formatFlagBadge(bullets: number, skills: number): string {
  const parts: string[] = [];
  if (bullets > 0) {
    parts.push(`${bullets} unsourced bullet${bullets === 1 ? "" : "s"}`);
  }
  if (skills > 0) {
    const noun = bullets > 0 ? "skill" : "unsourced skill";
    parts.push(`${skills} ${noun}${skills === 1 ? "" : "s"}`);
  }
  return parts.join(" · ");
}

function IssueList({ issues, bare }: { issues: YamlIssue[]; bare?: boolean }) {
  const list = (
    <ul className="text-destructive/90 list-inside list-disc">
      {issues.map((issue, index) => (
        <li key={index} className="font-mono text-[11px]">
          {issue.path && issue.path.length > 0
            ? `${formatPath(issue.path)}: ${issue.message}`
            : issue.message}
        </li>
      ))}
    </ul>
  );
  if (bare) return list;
  return (
    <div className="border-border max-h-40 overflow-auto border-t px-4 py-2.5">
      {list}
    </div>
  );
}
