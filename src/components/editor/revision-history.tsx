"use client";

import { cn } from "@/lib/utils";
import type { RevisionMeta } from "@/lib/storage";

export interface SnapshotView {
  revision: RevisionMeta;
  text: string;
}

/**
 * Revision list / snapshot viewer shared by the source and resume editors.
 * Revisions arrive newest-first; the newest is labeled rN and tinted as the
 * current one. Callers own the data fetching and supply the handlers.
 */
export function RevisionHistory({
  revisions,
  viewing,
  busyRevisionId,
  historyError,
  onView,
  onRestore,
  onBack,
}: {
  revisions: RevisionMeta[];
  viewing: SnapshotView | null;
  busyRevisionId: string | null;
  historyError: string | null;
  onView: (revision: RevisionMeta) => void;
  onRestore: (id: string) => void;
  onBack: () => void;
}) {
  const linkClass =
    "text-forge-faint hover:text-forge-muted font-mono text-[10px] disabled:opacity-50";

  if (viewing) {
    return (
      <>
        <div className="border-border flex items-center gap-2 border-b px-3 py-2.5">
          <div className="min-w-0 flex-1">
            <p
              className="text-forge-body text-[12px] font-medium"
              suppressHydrationWarning
            >
              {viewing.revision.createdAt.toLocaleString()}
            </p>
            <p className="text-forge-ghost truncate font-mono text-[10px]">
              {viewing.revision.message ?? "Manual save"}
            </p>
          </div>
          <button
            type="button"
            className={linkClass}
            disabled={busyRevisionId !== null}
            onClick={() => onRestore(viewing.revision.id)}
          >
            restore
          </button>
          <button type="button" className={linkClass} onClick={onBack}>
            back
          </button>
        </div>
        <pre className="text-forge-secondary min-h-0 flex-1 overflow-auto px-3 py-2.5 font-mono text-[11px] leading-[1.7]">
          {viewing.text}
        </pre>
      </>
    );
  }

  return (
    <>
      <div className="forge-micro text-forge-ghost border-border border-b px-4 py-3.5">
        Revision history
      </div>
      {historyError ? (
        <p className="text-destructive px-3 py-2 text-sm">{historyError}</p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto p-1.5">
        {revisions.length === 0 ? (
          <p className="text-forge-faint px-2.5 py-2 text-[13px]">
            No revisions yet — every save lands here.
          </p>
        ) : (
          revisions.map((revision, i) => {
            const current = i === 0;
            return (
              <div
                key={revision.id}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-2.5 py-2",
                  current ? "bg-forge-orange-tint" : "hover:bg-forge-hover",
                )}
              >
                <span
                  className={cn(
                    "font-mono text-[11px]",
                    current ? "text-forge-key" : "text-forge-ghost",
                  )}
                >
                  r{revisions.length - i}
                </span>
                <div className="min-w-0 flex-1">
                  <div
                    className={cn(
                      "truncate text-[12px]",
                      current ? "text-forge-heading" : "text-forge-secondary",
                    )}
                  >
                    {revision.message ?? "Manual save"}
                  </div>
                  <div
                    className="text-forge-ghost font-mono text-[10px]"
                    suppressHydrationWarning
                  >
                    {revision.createdAt.toLocaleString()}
                  </div>
                </div>
                <button
                  type="button"
                  className={linkClass}
                  disabled={busyRevisionId !== null}
                  onClick={() => onView(revision)}
                >
                  view
                </button>
                {!current ? (
                  <button
                    type="button"
                    className={linkClass}
                    disabled={busyRevisionId !== null}
                    onClick={() => onRestore(revision.id)}
                  >
                    restore
                  </button>
                ) : null}
              </div>
            );
          })
        )}
      </div>
      <div className="border-border text-forge-ghost border-t px-4 py-2.5 font-mono text-[10px]">
        every save is a revision — restores never destroy
      </div>
    </>
  );
}
