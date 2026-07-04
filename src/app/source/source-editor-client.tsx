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
import { sourceMaterialSchema } from "@/lib/schema/source";
import type { YamlIssue } from "@/lib/schema/yaml";
import type { RevisionMeta } from "@/lib/storage";
import { getRevisionSnapshot, restoreSourceRevision, saveSource } from "./actions";

export function SourceEditorClient({
  initialText,
  revisions,
}: {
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
  const [viewing, setViewing] = useState<SnapshotView | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [busyRevisionId, setBusyRevisionId] = useState<string | null>(null);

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

  async function handleSave() {
    setSaving(true);
    setServerIssues(null);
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
    <div className="grid min-h-0 flex-1 grid-cols-[1fr_320px] gap-3.5">
      {/* editor panel */}
      <div className="border-border bg-card flex min-h-0 flex-col rounded-lg border">
        <div className="border-border flex items-center justify-between gap-3 border-b pr-2 pl-1.5">
          <div className="flex items-center">
            <div className="text-forge-heading border-forge-orange-logo border-b-2 px-3.5 py-3 font-mono text-[11.5px]">
              source.yaml
            </div>
            <div className="text-forge-ghost px-1.5 font-mono text-[11.5px]">
              — everything you have ever done
            </div>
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
          <span className="text-forge-muted ml-auto font-mono text-[11px]">
            tailored resumes only ever select from here
          </span>
        </div>
      </div>

      {/* history rail */}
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
