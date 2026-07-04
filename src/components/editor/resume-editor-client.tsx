"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Document } from "yaml";
import {
  autoFitResume,
  getRevisionSnapshot,
  restoreResumeDocument,
  saveResumeDocument,
  trimResumeWithAi,
} from "@/app/groups/[group]/editor-actions";
import {
  formatPath,
  provenanceDiagnostics,
} from "@/components/editor/diagnostics";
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
import { PROVIDER_LIST } from "@/lib/llm/models";
import { checkProvenance } from "@/lib/llm/provenance";
import { resumeSchema, type Resume } from "@/lib/schema/resume";
import type { ProviderId } from "@/lib/schema/settings";
import type { SourceMaterial } from "@/lib/schema/source";
import type { YamlIssue } from "@/lib/schema/yaml";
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
  const [tab, setTab] = useState<"preview" | "history">("preview");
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
  const [provenanceCount, setProvenanceCount] = useState(0);

  const dirty = text !== lastSavedText;
  const valid = issues !== null && issues.length === 0;
  const lineCount = text.split("\n").length;

  useUnsavedChangesGuard(dirty);

  // Warning diagnostics on bullets that don't trace to the source material.
  // Runs only on schema-valid passes, so flags always describe current text.
  const lintExtras = useCallback(
    (data: Resume, doc: Document, docText: string) => {
      if (source === null) return [];
      const flags = checkProvenance(data, source);
      setProvenanceCount(flags.length);
      return provenanceDiagnostics(flags, doc, docText.length);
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
    if (issues === null || issues.length > 0) return;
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
  }, [text, issues]);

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
      setTrimMessage(
        flagged > 0
          ? {
              kind: "warn",
              text: `Trimmed, but ${flagged} bullet${flagged === 1 ? "" : "s"} no longer trace to your source material — review them on the application page.`,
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
          <div className="text-forge-heading border-forge-orange-logo border-b-2 px-3.5 py-3 font-mono text-[11.5px]">
            {fileName}
          </div>
          <Button
            size="sm"
            onClick={handleSave}
            disabled={saving || !valid || !dirty}
          >
            {saving ? <Spinner className="size-3.5" /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
        </div>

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

        {issues !== null && issues.length > 0 ? (
          <IssueList issues={issues} />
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
          {issues === null ? (
            <span className="text-forge-ghost font-mono text-[11px]">
              validating…
            </span>
          ) : valid ? (
            <span className="text-forge-green font-mono text-[11px]">
              ✓ valid{dirty ? " — unsaved changes" : " — saved"}
            </span>
          ) : (
            <span className="text-destructive font-mono text-[11px]">
              {issues.length} problem{issues.length === 1 ? "" : "s"} — fix
              before saving
            </span>
          )}
          <span className="text-forge-ghost font-mono text-[11px]">
            YAML · {lineCount} lines
          </span>
          {valid && source !== null && provenanceCount > 0 ? (
            <span className="text-forge-warn-text ml-auto font-mono text-[11px]">
              ⚠ {provenanceCount} unsourced bullet
              {provenanceCount === 1 ? "" : "s"}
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
