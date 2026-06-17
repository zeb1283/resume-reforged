"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  getRevisionSnapshot,
  restoreResumeDocument,
  saveResumeDocument,
} from "@/app/groups/[group]/editor-actions";
import { formatPath } from "@/components/editor/diagnostics";
import { YamlEditor } from "@/components/editor/yaml-editor";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { resumeSchema } from "@/lib/schema/resume";
import type { YamlIssue } from "@/lib/schema/yaml";
import type { DocumentTarget, RevisionMeta } from "@/lib/storage";

interface SnapshotView {
  revision: RevisionMeta;
  text: string;
}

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
}: {
  target: DocumentTarget;
  initialText: string;
  revisions: RevisionMeta[];
}) {
  const router = useRouter();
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

  const dirty = text !== lastSavedText;
  const valid = issues !== null && issues.length === 0;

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

  async function handleRestore(id: string) {
    setBusyRevisionId(id);
    setHistoryError(null);
    try {
      const result = await restoreResumeDocument(target, id);
      if (result.ok) {
        setDoc((previous) => ({
          text: result.text,
          version: previous.version + 1,
        }));
        setText(result.text);
        setLastSavedText(result.text);
        setIssues(null);
        setViewing(null);
        router.refresh();
      } else {
        setHistoryError(result.error);
      }
    } finally {
      setBusyRevisionId(null);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="min-h-0 flex-1">
          <YamlEditor
            key={doc.version}
            initialValue={doc.text}
            schema={resumeSchema}
            onChange={setText}
            onValidate={setIssues}
          />
        </div>

        <div className="flex items-center gap-3">
          <Button onClick={handleSave} disabled={saving || !valid || !dirty}>
            {saving ? <Spinner /> : null}
            {saving ? "Saving…" : "Save"}
          </Button>
          {issues === null ? (
            <span className="text-muted-foreground text-sm">Validating…</span>
          ) : issues.length === 0 ? (
            <span className="text-sm text-emerald-700 dark:text-emerald-400">
              ✓ Valid{dirty ? " — unsaved changes" : " — saved"}
            </span>
          ) : (
            <span className="text-destructive text-sm">
              {issues.length} problem{issues.length === 1 ? "" : "s"} — fix
              before saving
            </span>
          )}
        </div>

        {issues !== null && issues.length > 0 ? (
          <IssueList issues={issues} />
        ) : null}
        {serverIssues !== null ? (
          <div className="border-destructive rounded-md border px-3 py-2 text-sm">
            <p className="text-destructive font-medium">
              Save rejected by the server:
            </p>
            <IssueList issues={serverIssues} bare />
          </div>
        ) : null}
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-2">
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
            <span className="text-muted-foreground flex items-center gap-1.5 text-sm">
              <Spinner className="size-3.5" />
              Rendering…
            </span>
          ) : null}
          {tab === "preview" && preview.blobUrl ? (
            <Button
              variant="outline"
              size="sm"
              render={<a href={preview.blobUrl} download="resume.pdf" />}
            >
              Download PDF
            </Button>
          ) : null}
        </div>

        {tab === "preview" ? (
          <>
            {preview.exceedsOnePage ? (
              <p className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200">
                This resume is {preview.pageCount} pages — it must fit on one
                page.
              </p>
            ) : null}
            {preview.warnings.map((warning) => (
              <p
                key={warning}
                className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200"
              >
                Renderer warning: {warning}
              </p>
            ))}
            {issues !== null && issues.length > 0 && preview.blobUrl ? (
              <p className="text-muted-foreground rounded-md border px-3 py-2 text-sm">
                Document has errors — showing the last valid preview.
              </p>
            ) : null}
            {previewError ? (
              <p className="border-destructive text-destructive rounded-md border px-3 py-2 text-sm">
                {previewError}
              </p>
            ) : null}
            <div className="min-h-0 flex-1 overflow-hidden rounded-md border">
              {preview.blobUrl ? (
                <object
                  data={preview.blobUrl}
                  type="application/pdf"
                  className="h-full w-full"
                  aria-label="Resume PDF preview"
                >
                  <p className="p-4 text-sm">
                    Your browser can&apos;t display PDFs inline — use the
                    download button above.
                  </p>
                </object>
              ) : (
                <p className="text-muted-foreground p-4 text-sm">
                  {rendering || issues === null
                    ? "Rendering…"
                    : "No preview yet — fix the document errors to render one."}
                </p>
              )}
            </div>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col rounded-md border">
            {viewing === null ? (
              <>
                <h2 className="border-b px-3 py-2 text-sm font-medium">
                  History
                </h2>
                {historyError ? (
                  <p className="text-destructive px-3 py-2 text-sm">
                    {historyError}
                  </p>
                ) : null}
                {revisions.length === 0 ? (
                  <p className="text-muted-foreground px-3 py-2 text-sm">
                    No revisions yet — every save lands here.
                  </p>
                ) : (
                  <ul className="divide-y overflow-auto">
                    {revisions.map((revision) => (
                      <li
                        key={revision.id}
                        className="flex items-center gap-2 px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm" suppressHydrationWarning>
                            {revision.createdAt.toLocaleString()}
                          </p>
                          <p className="text-muted-foreground truncate text-xs">
                            {revision.message ?? "Manual save"}
                          </p>
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyRevisionId !== null}
                          onClick={() => handleView(revision)}
                        >
                          View
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyRevisionId !== null}
                          onClick={() => handleRestore(revision.id)}
                        >
                          Restore
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <>
                <div className="flex items-center gap-2 border-b px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm font-medium"
                      suppressHydrationWarning
                    >
                      {viewing.revision.createdAt.toLocaleString()}
                    </p>
                    <p className="text-muted-foreground truncate text-xs">
                      {viewing.revision.message ?? "Manual save"}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busyRevisionId !== null}
                    onClick={() => handleRestore(viewing.revision.id)}
                  >
                    Restore
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setViewing(null)}
                  >
                    Back
                  </Button>
                </div>
                <pre className="min-h-0 flex-1 overflow-auto px-3 py-2 font-mono text-xs">
                  {viewing.text}
                </pre>
              </>
            )}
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
        <li key={index} className="font-mono text-xs">
          {issue.path && issue.path.length > 0
            ? `${formatPath(issue.path)}: ${issue.message}`
            : issue.message}
        </li>
      ))}
    </ul>
  );
  if (bare) return list;
  return (
    <div className="border-destructive max-h-40 overflow-auto rounded-md border px-3 py-2 text-sm">
      {list}
    </div>
  );
}
