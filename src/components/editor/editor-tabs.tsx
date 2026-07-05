"use client";

import { cn } from "@/lib/utils";

export type EditorTabView = "yaml" | "form";

/**
 * Form / YAML toggle in the editor panel header (M17). The Form tab is
 * disabled while the YAML doesn't validate — the form only ever renders a
 * parseable document, so there's no stale state to show.
 */
export function EditorTabs({
  view,
  fileName,
  formDisabled,
  onSelect,
}: {
  view: EditorTabView;
  /** Label of the YAML tab, e.g. "source.yaml". */
  fileName: string;
  formDisabled: boolean;
  onSelect: (view: EditorTabView) => void;
}) {
  return (
    <div className="flex items-center">
      <Tab active={view === "yaml"} onClick={() => onSelect("yaml")}>
        {fileName}
      </Tab>
      <Tab
        active={view === "form"}
        disabled={formDisabled}
        title={
          formDisabled
            ? "Fix the document problems to edit as a form"
            : undefined
        }
        onClick={() => onSelect("form")}
      >
        Form
      </Tab>
    </div>
  );
}

function Tab({
  active,
  disabled,
  title,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  title?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={cn(
        "border-b-2 px-3.5 py-3 font-mono text-[11.5px] transition-colors",
        active
          ? "text-forge-heading border-forge-orange-logo"
          : "text-forge-faint hover:text-forge-heading border-transparent",
        disabled && "hover:text-forge-faint cursor-not-allowed opacity-50",
      )}
    >
      {children}
    </button>
  );
}
