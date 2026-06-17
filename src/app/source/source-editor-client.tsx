"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { YamlEditor } from "@/components/editor/yaml-editor";
import { formatPath } from "@/components/editor/diagnostics";
import { sourceMaterialSchema } from "@/lib/schema/source";
import type { YamlIssue } from "@/lib/schema/yaml";
import type { RevisionMeta } from "@/lib/storage";
import { getRevisionSnapshot, restoreSourceRevision, saveSource } from "./actions";

interface SnapshotView {
  revision: RevisionMeta;
  text: string;
}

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
    <div className="flex min-h-0 flex-1 gap-4">
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <div className="min-h-0 flex-1">
          <YamlEditor
            key={doc.version}
            initialValue={doc.text}
            schema={sourceMaterialSchema}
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

      <aside className="flex min-h-0 w-96 flex-col rounded-md border">
        {viewing === null ? (
          <>
            <h2 className="border-b px-3 py-2 text-sm font-medium">History</h2>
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
                <p className="text-sm font-medium" suppressHydrationWarning>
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
      </aside>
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
