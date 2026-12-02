"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { Document } from "yaml";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { YamlEditor } from "@/components/editor/yaml-editor";
import { DocumentForm } from "@/components/editor/document-form";
import { EditorTabs, type EditorTabView } from "@/components/editor/editor-tabs";
import {
  RevisionHistory,
  type SnapshotView,
} from "@/components/editor/revision-history";
import { formatPath, sourceLintDiagnostics } from "@/components/editor/diagnostics";
import {
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@/components/editor/use-editor-guards";
import type { ProviderId } from "@/lib/schema/settings";
import { sourceMaterialSchema, type SourceMaterial } from "@/lib/schema/source";
import type { IntakeContainer } from "@/lib/schema/source-intake";
import { sourceLintFlags } from "@/lib/schema/source-lint";
import { parseYaml, type YamlIssue } from "@/lib/schema/yaml";
import type { RevisionMeta } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { getRevisionSnapshot } from "@/app/revision-actions";
import { restoreSourceRevision, saveSource } from "./actions";
import { IntakePanel } from "./intake-panel";

type RightPanel = "intake" | "history" | null;

// Warning-only diagnostics on schema-valid passes; never blocks saving.
function lintExtras(data: SourceMaterial, doc: Document, docText: string) {
  return sourceLintDiagnostics(sourceLintFlags(data), doc, docText.length);
}

export function SourceEditorClient({
  initialText,
  revisions,
  containers,
  topics,
  providerKeys,
  initialSelection,
}: {
  initialText: string;
  revisions: RevisionMeta[];
  /** Bullet containers in the saved source; null when it doesn't parse. */
  containers: IntakeContainer[] | null;
  /** Bullet topics in the saved source, for the intake review. */
  topics: string[];
  providerKeys: Record<ProviderId, boolean>;
  initialSelection: string;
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
  const [viewing, setViewing] = useState<SnapshotView | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [busyRevisionId, setBusyRevisionId] = useState<string | null>(null);
  const [rightPanel, setRightPanel] = useState<RightPanel>(null);
  const [intakeNotice, setIntakeNotice] = useState<string | null>(null);
  const [view, setView] = useState<EditorTabView>("yaml");

  // In form view the editor is unmounted, so validation runs here instead of
  // in its lint pass — synchronously, since every form edit re-parses anyway.
  const formState = useMemo(() => {
    if (view !== "form") return null;
    const parsed = parseYaml(text, sourceMaterialSchema);
    return {
      data: parsed.doc.toJS() as unknown,
      issues: parsed.ok ? [] : parsed.issues,
      lint: parsed.ok ? sourceLintFlags(parsed.data) : [],
    };
  }, [view, text]);
  const effectiveIssues = view === "form" && formState ? formState.issues : issues;

  // The starter template is shown before any save exists — allow saving it as-is.
  const dirty = text !== lastSavedText || revisions.length === 0;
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

  // Guard only real unsaved edits — the never-saved starter template makes
  // `dirty` true on first visit, and leaving that page loses nothing.
  useUnsavedChangesGuard(text !== lastSavedText);

  // Ctrl/Cmd+S: same guards as the Save button.
  useSaveShortcut(() => {
    if (!saving && valid && dirty) void handleSave();
  });

  // Adopt text that was just persisted server-side (restore, intake accept):
  // remount the editor with it and mark it clean.
  function adoptSavedText(newText: string) {
    setDoc((previous) => ({
      text: newText,
      version: previous.version + 1,
    }));
    setText(newText);
    setLastSavedText(newText);
    setIssues(null);
    router.refresh();
  }

  async function handleSave() {
    setSaving(true);
    setServerIssues(null);
    setIntakeNotice(null);
    try {
      const result = await saveSource(text);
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
      const result = await restoreSourceRevision(id);
      if (result.ok) {
        setIntakeNotice(null);
        adoptSavedText(result.text);
        setViewing(null);
      } else {
        setHistoryError(result.error);
      }
    } finally {
      setBusyRevisionId(null);
    }
  }

  const canIntake = containers !== null && containers.length > 0;
  const intakeHint =
    containers === null
      ? "The saved source material doesn't validate — fix and save it first."
      : containers.length === 0
        ? "Add a work position, project, or extra to the source first."
        : undefined;

  function toggleIntake() {
    setRightPanel((current) => (current === "intake" ? null : "intake"));
  }

  function toggleHistory() {
    setRightPanel((current) => (current === "history" ? null : "history"));
  }

  const showPanel =
    rightPanel === "history" || (rightPanel === "intake" && canIntake);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5">
      <div
        className={cn(
          "grid min-h-0 flex-1 gap-3.5",
          showPanel ? "grid-cols-[1fr_520px]" : "grid-cols-1",
        )}
      >
        {/* editor panel */}
        <div className="border-border bg-card flex min-h-0 flex-col rounded-lg border">
          <div className="border-border flex items-center justify-between gap-3 border-b pr-2 pl-1.5">
            <EditorTabs
              view={view}
              fileName="source.yaml"
              formDisabled={view === "yaml" && !valid}
              onSelect={selectView}
            />
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant={rightPanel === "history" ? "default" : "outline"}
                onClick={toggleHistory}
              >
                {rightPanel === "history" ? "Close history" : "Revision history"}
              </Button>
              <Button
                size="sm"
                variant={rightPanel === "intake" ? "default" : "outline"}
                onClick={toggleIntake}
                disabled={!canIntake}
                title={intakeHint}
              >
                {rightPanel === "intake" ? "Close intake" : "Add accomplishment"}
              </Button>
              <Button
                size="sm"
                onClick={handleSave}
                disabled={saving || !valid || !dirty}
              >
                {saving ? <Spinner className="size-3.5" /> : null}
                {saving ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>

          {view === "form" && formState ? (
            <div className="min-h-0 flex-1 overflow-auto px-3 py-3">
              <DocumentForm
                key={doc.version}
                schema={sourceMaterialSchema}
                text={text}
                data={formState.data}
                issues={formState.issues}
                lint={formState.lint}
                onEdit={setText}
              />
            </div>
          ) : (
            <div className="min-h-0 flex-1 px-2 py-3">
              <YamlEditor
                key={doc.version}
                initialValue={doc.text}
                schema={sourceMaterialSchema}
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
            {intakeNotice !== null ? (
              <span className="text-forge-green font-mono text-[11px]">
                {intakeNotice}
              </span>
            ) : null}
            <span className="text-forge-muted ml-auto font-mono text-[11px]">
              tailored resumes only ever select from here
            </span>
          </div>
        </div>

        {/* right panel */}
        {rightPanel === "intake" && canIntake ? (
          <div className="flex min-h-0 flex-col">
            <IntakePanel
              containers={containers}
              topics={topics}
              providerKeys={providerKeys}
              initialSelection={initialSelection}
              editorDirty={text !== lastSavedText}
              onAccepted={(newText, notice) => {
                adoptSavedText(newText);
                setIntakeNotice(notice);
                setRightPanel(null);
              }}
            />
          </div>
        ) : null}
        {rightPanel === "history" ? (
          <aside className="border-border bg-card flex min-h-0 flex-col rounded-lg border">
            <RevisionHistory
              revisions={revisions}
              viewing={viewing}
              busyRevisionId={busyRevisionId}
              historyError={historyError}
              onView={handleView}
              onRestore={handleRestore}
              onBack={() => setViewing(null)}
            />
          </aside>
        ) : null}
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
