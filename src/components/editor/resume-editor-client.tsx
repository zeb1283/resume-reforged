"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  getRevisionSnapshot,
  restoreResumeDocument,
  saveResumeDocument,
} from "@/app/groups/[group]/editor-actions";
import { formatPath } from "@/components/editor/diagnostics";
import {
  RevisionHistory,
  type SnapshotView,
} from "@/components/editor/revision-history";
import { YamlEditor } from "@/components/editor/yaml-editor";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { resumeSchema } from "@/lib/schema/resume";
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
}: {
  target: DocumentTarget;
  initialText: string;
  revisions: RevisionMeta[];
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

  const dirty = text !== lastSavedText;
  const valid = issues !== null && issues.length === 0;
  const lineCount = text.split("\n").length;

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
              render={<a href={preview.blobUrl} download="resume.pdf" />}
            >
              Download PDF
            </Button>
          ) : null}
        </div>

        {tab === "preview" ? (
          <>
            {preview.exceedsOnePage ? (
              <p className="border-forge-border-orange bg-forge-orange-tint text-forge-warn-text rounded-md border px-3 py-2.5 text-[12.5px]">
                This resume is {preview.pageCount} pages — it must fit on one
                page.
              </p>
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
