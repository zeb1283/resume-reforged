"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { finalizeResumeAction, promoteToBaseAction } from "./finalize-actions";

export interface FinalPdfItem {
  fileName: string;
  /** ISO string — Dates aren't serializable across the action boundary. */
  createdAt: string;
}

interface FinalizePanelProps {
  groupSlug: string;
  appSlug: string;
  finals: FinalPdfItem[];
}

type Notice =
  | { tone: "ok" | "warning"; message: string }
  | { tone: "error"; message: string };

export function FinalizePanel({
  groupSlug,
  appSlug,
  finals,
}: FinalizePanelProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice | null>(null);

  function finalize() {
    setNotice(null);
    startTransition(async () => {
      const result = await finalizeResumeAction(groupSlug, appSlug);
      if (!result.ok) {
        setNotice({ tone: "error", message: result.error });
        return;
      }
      setNotice(
        result.exceedsOnePage
          ? {
              tone: "warning",
              message: `Finalized as ${result.fileName} — but it runs ${result.pageCount} pages. Trim it down and finalize again.`,
            }
          : { tone: "ok", message: `Finalized as ${result.fileName}.` },
      );
      router.refresh();
    });
  }

  function promote() {
    setNotice(null);
    startTransition(async () => {
      const result = await promoteToBaseAction(groupSlug, appSlug);
      setNotice(
        result.ok
          ? {
              tone: "ok",
              message:
                "Group base updated — new applications in this group will branch from this resume. The previous base stays in the base's revision history.",
            }
          : { tone: "error", message: result.error },
      );
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        <Button onClick={finalize} disabled={pending}>
          {pending ? <Spinner /> : null}
          Finalize to PDF
        </Button>
        <Button variant="outline" onClick={promote} disabled={pending}>
          Update group base from this resume
        </Button>
      </div>

      {notice ? (
        <p
          className={
            notice.tone === "error"
              ? "text-destructive text-sm"
              : notice.tone === "warning"
                ? "text-forge-warn-text text-sm"
                : "text-forge-body text-sm"
          }
          role={notice.tone === "error" ? "alert" : "status"}
        >
          {notice.message}
        </p>
      ) : null}

      {finals.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {finals.map((item) => (
            <li
              key={item.fileName}
              className="border-border bg-forge-inset flex items-baseline justify-between gap-2 rounded-md border px-3 py-2.5 text-sm"
            >
              <a
                href={`/api/final/${groupSlug}/${appSlug}/${item.fileName}`}
                target="_blank"
                rel="noreferrer"
                className="text-forge-orange-badge font-mono text-[11px] hover:underline"
              >
                {item.fileName} ↓
              </a>
              <span
                className="text-forge-ghost font-mono text-[10px]"
                suppressHydrationWarning
              >
                {new Date(item.createdAt).toLocaleString()}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-forge-faint text-[13px]">
          No finalized PDFs yet. Finalizing locks the current revision and
          renders it to a print-ready PDF.
        </p>
      )}
    </div>
  );
}
