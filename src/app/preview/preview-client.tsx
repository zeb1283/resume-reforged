"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

interface RenderState {
  blobUrl: string | null;
  pageCount: number | null;
  exceedsOnePage: boolean;
  warnings: string[];
  error: string | null;
  loading: boolean;
}

const INITIAL_STATE: RenderState = {
  blobUrl: null,
  pageCount: null,
  exceedsOnePage: false,
  warnings: [],
  error: null,
  loading: true,
};

export function PreviewClient({
  fixtures,
}: {
  fixtures: Record<string, string>;
}) {
  const names = Object.keys(fixtures);
  const [selected, setSelected] = useState(names[0]);
  const [state, setState] = useState<RenderState>(INITIAL_STATE);
  const blobUrlRef = useRef<string | null>(null);

  const render = useCallback(async (yaml: string) => {
    setState((previous) => ({ ...previous, loading: true, error: null }));
    try {
      const response = await fetch("/api/render", {
        method: "POST",
        body: yaml,
      });
      if (!response.ok) {
        const body = await response.json();
        const detail = body.issues
          ? body.issues
              .map((issue: { message: string }) => issue.message)
              .join("; ")
          : body.error;
        setState((previous) => ({
          ...previous,
          loading: false,
          error: detail ?? "Render failed",
        }));
        return;
      }
      const blob = await response.blob();
      if (blobUrlRef.current) URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = URL.createObjectURL(blob);
      const warningsHeader = response.headers.get("X-Render-Warnings");
      setState({
        blobUrl: blobUrlRef.current,
        pageCount: Number(response.headers.get("X-Page-Count")),
        exceedsOnePage:
          response.headers.get("X-Exceeds-One-Page") === "true",
        warnings: warningsHeader
          ? JSON.parse(decodeURIComponent(warningsHeader))
          : [],
        error: null,
        loading: false,
      });
    } catch (error) {
      setState((previous) => ({
        ...previous,
        loading: false,
        error: error instanceof Error ? error.message : "Render failed",
      }));
    }
  }, []);

  useEffect(() => {
    void render(fixtures[selected]);
  }, [fixtures, selected, render]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        {names.map((name) => (
          <Button
            key={name}
            variant={name === selected ? "default" : "outline"}
            size="sm"
            onClick={() => setSelected(name)}
          >
            {name}
          </Button>
        ))}
        <div className="flex-1" />
        {state.blobUrl ? (
          <Button
            variant="outline"
            size="sm"
            render={<a href={state.blobUrl} download="resume.pdf" />}
          >
            Download PDF
          </Button>
        ) : null}
      </div>

      {state.exceedsOnePage ? (
        <p className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200">
          This resume is {state.pageCount} pages — it must fit on one page.
        </p>
      ) : null}

      {state.warnings.map((warning) => (
        <p
          key={warning}
          className="rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200"
        >
          Renderer warning: {warning}
        </p>
      ))}

      {state.error ? (
        <p className="border-destructive text-destructive rounded-md border px-3 py-2 text-sm">
          {state.error}
        </p>
      ) : null}

      <div className="h-[75vh] overflow-hidden rounded-md border">
        {state.blobUrl ? (
          <object
            data={state.blobUrl}
            type="application/pdf"
            className="h-full w-full"
            aria-label="Resume PDF preview"
          >
            <p className="p-4 text-sm">
              Your browser can&apos;t display PDFs inline — use the download
              button above.
            </p>
          </object>
        ) : (
          <p className="text-muted-foreground p-4 text-sm">
            {state.loading ? "Rendering…" : "No preview available."}
          </p>
        )}
      </div>
    </div>
  );
}
