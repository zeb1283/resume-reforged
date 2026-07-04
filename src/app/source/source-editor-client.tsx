"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { YamlEditor } from "@/components/editor/yaml-editor";
import {
  RevisionHistory,
  type SnapshotView,
} from "@/components/editor/revision-history";
import { formatPath } from "@/components/editor/diagnostics";
import {
  useSaveShortcut,
  useUnsavedChangesGuard,
} from "@/components/editor/use-editor-guards";
import type { ProviderId } from "@/lib/schema/settings";
import { sourceMaterialSchema } from "@/lib/schema/source";
import type { IntakeContainer } from "@/lib/schema/source-intake";
import type { YamlIssue } from "@/lib/schema/yaml";
import type { RevisionMeta } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { getRevisionSnapshot, restoreSourceRevision, saveSource } from "./actions";
import { IntakePanel } from "./intake-panel";

type RightPanel = "intake" | "history" | null;

export function SourceEditorClient({
  initialText,
  revisions,
  containers,
  providerKeys,
  initialSelection,
}: {
  initialText: string;
  revisions: RevisionMeta[];
  /** Bullet containers in the saved source; null when it doesn't parse. */
  containers: IntakeContainer[] | null;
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

  // The starter template is shown before any save exists — allow saving it as-is.
  const dirty = text !== lastSavedText || revisions.length === 0;
  const valid = issues !== null && issues.length === 0;
  const lineCount = text.split("\n").length;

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
            <div className="flex items-center">
              <div className="text-forge-heading border-forge-orange-logo border-b-2 px-3.5 py-3 font-mono text-[11.5px]">
                source.yaml
              </div>
            </div>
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

          <div className="min-h-0 flex-1 px-2 py-3">
            <YamlEditor
              key={doc.version}
              initialValue={doc.text}
              schema={sourceMaterialSchema}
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
