"use client";

import { useEffect, useRef } from "react";
import { indentWithTab } from "@codemirror/commands";
import { yaml } from "@codemirror/lang-yaml";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { linter, lintGutter, type Diagnostic } from "@codemirror/lint";
import { EditorView, keymap } from "@codemirror/view";
import { tags } from "@lezer/highlight";
import { basicSetup } from "codemirror";
import type { Document } from "yaml";
import type { z } from "zod";
import { parseYaml, type YamlIssue } from "@/lib/schema/yaml";
import { yamlSchemaCompletion } from "./completion";
import { issuesToDiagnostics } from "./diagnostics";

export interface YamlEditorProps<S extends z.ZodType = z.ZodType> {
  /** Document text at mount; later prop changes are ignored (the view owns the doc). */
  initialValue: string;
  /** Zod schema the document is validated against while typing. */
  schema: S;
  onChange?: (text: string) => void;
  /** Fires after each lint pass with the current issues (empty = valid). */
  onValidate?: (issues: YamlIssue[]) => void;
  /**
   * Extra diagnostics for lint passes where the document is schema-valid
   * (M15 live provenance). These never reach `onValidate`, so they cannot
   * block saving — keep them warnings, not errors.
   */
  lintExtras?: (data: z.output<S>, doc: Document, text: string) => Diagnostic[];
}

const LINT_DELAY_MS = 300;

// "Forge v2" YAML token colors. Keys are orange, scalar/quoted values warm,
// comments muted — the grammar can't tell id/date/sourceId apart from other
// scalars, so all values share the warm tone (per handoff fidelity notes).
const forgeHighlight = HighlightStyle.define([
  { tag: tags.definition(tags.propertyName), color: "var(--forge-key)" },
  { tag: tags.propertyName, color: "var(--forge-key)" },
  { tag: tags.content, color: "var(--forge-string)" },
  { tag: tags.string, color: "var(--forge-string)" },
  { tag: tags.lineComment, color: "var(--forge-ghost)", fontStyle: "italic" },
  { tag: tags.separator, color: "var(--forge-faint)" },
  { tag: tags.punctuation, color: "var(--forge-faint)" },
  { tag: tags.squareBracket, color: "var(--forge-faint)" },
  { tag: tags.brace, color: "var(--forge-faint)" },
  { tag: tags.keyword, color: "var(--forge-orange-badge)" },
  { tag: tags.labelName, color: "var(--forge-blue)" },
  { tag: tags.typeName, color: "var(--forge-date)" },
  { tag: tags.meta, color: "var(--forge-faint)" },
]);

const forgeTheme = EditorView.theme(
  {
    "&": {
      height: "100%",
      fontSize: "13px",
      backgroundColor: "transparent",
      color: "var(--forge-secondary)",
    },
    ".cm-scroller": {
      overflow: "auto",
      fontFamily: "var(--font-jetbrains), monospace",
      lineHeight: "1.8",
    },
    ".cm-gutters": {
      backgroundColor: "transparent",
      color: "var(--forge-line)",
      border: "none",
    },
    ".cm-lineNumbers .cm-gutterElement": { color: "var(--forge-line)" },
    ".cm-activeLine": { backgroundColor: "rgba(255,255,255,0.025)" },
    ".cm-activeLineGutter": {
      backgroundColor: "transparent",
      color: "var(--forge-faint)",
    },
    "&.cm-focused .cm-cursor": { borderLeftColor: "var(--forge-key)" },
    "&.cm-focused .cm-selectionBackground, .cm-selectionBackground": {
      backgroundColor: "rgba(234,106,34,0.18)",
    },
    ".cm-foldPlaceholder": {
      backgroundColor: "var(--forge-inset)",
      borderColor: "var(--forge-border-strong)",
      color: "var(--forge-faint)",
    },
    // Autocomplete tooltip (M12) + snippet fields.
    ".cm-tooltip": {
      backgroundColor: "var(--forge-popover)",
      border: "1px solid var(--forge-border-strong)",
      color: "var(--forge-secondary)",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul": {
      fontFamily: "var(--font-jetbrains), monospace",
      fontSize: "12px",
    },
    ".cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]": {
      backgroundColor: "rgba(234,106,34,0.18)",
      color: "var(--forge-heading)",
    },
    ".cm-completionDetail": {
      color: "var(--forge-faint)",
      fontStyle: "normal",
      marginLeft: "0.75em",
    },
    ".cm-completionMatchedText": {
      textDecoration: "none",
      color: "var(--forge-key)",
    },
    ".cm-snippetField": { backgroundColor: "rgba(234,106,34,0.12)" },
    // Search panel (Ctrl/Cmd+F) in forge colors.
    ".cm-panels": {
      backgroundColor: "var(--forge-inset)",
      color: "var(--forge-secondary)",
    },
    ".cm-panels.cm-panels-top": {
      borderBottom: "1px solid var(--forge-border-strong)",
    },
    ".cm-panels.cm-panels-bottom": {
      borderTop: "1px solid var(--forge-border-strong)",
    },
    ".cm-panel.cm-search": { fontFamily: "var(--font-jetbrains), monospace" },
    ".cm-panel.cm-search input, .cm-panel.cm-search button": {
      backgroundColor: "var(--forge-popover)",
      border: "1px solid var(--forge-border-strong)",
      borderRadius: "4px",
      color: "var(--forge-secondary)",
      backgroundImage: "none",
    },
    ".cm-panel.cm-search input:focus-visible": {
      outline: "1px solid var(--forge-key)",
    },
    ".cm-panel.cm-search label": { color: "var(--forge-faint)" },
    ".cm-panel.cm-search button[name=close]": {
      color: "var(--forge-faint)",
      backgroundColor: "transparent",
      border: "none",
    },
    ".cm-searchMatch": { backgroundColor: "rgba(96,165,250,0.20)" },
    ".cm-searchMatch-selected": { backgroundColor: "rgba(234,106,34,0.35)" },
    ".cm-selectionMatch": { backgroundColor: "rgba(255,255,255,0.08)" },
  },
  { dark: true },
);

export function YamlEditor<S extends z.ZodType>({
  initialValue,
  schema,
  onChange,
  onValidate,
  lintExtras,
}: YamlEditorProps<S>) {
  const containerRef = useRef<HTMLDivElement>(null);
  // Latest props live in a ref so the EditorView is created exactly once.
  const propsRef = useRef({ schema, onChange, onValidate, lintExtras });
  useEffect(() => {
    propsRef.current = { schema, onChange, onValidate, lintExtras };
  });

  useEffect(() => {
    const language = yaml();
    const view = new EditorView({
      doc: initialValue,
      parent: containerRef.current!,
      extensions: [
        basicSetup,
        language,
        // Schema-derived key/snippet completion (M12); basicSetup's
        // autocompletion picks sources up from language data.
        language.language.data.of({
          autocomplete: yamlSchemaCompletion(() => propsRef.current.schema),
        }),
        // Tab indents (snippet-field Tab still wins — it's Prec.highest).
        keymap.of([indentWithTab]),
        lintGutter(),
        linter(
          (view) => {
            const text = view.state.doc.toString();
            const result = parseYaml(text, propsRef.current.schema);
            const issues = result.ok ? [] : result.issues;
            propsRef.current.onValidate?.(issues);
            const diagnostics = issuesToDiagnostics(issues, text.length);
            if (result.ok && propsRef.current.lintExtras) {
              diagnostics.push(
                ...propsRef.current.lintExtras(result.data, result.doc, text),
              );
            }
            return diagnostics;
          },
          { delay: LINT_DELAY_MS },
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            propsRef.current.onChange?.(update.state.doc.toString());
          }
        }),
        syntaxHighlighting(forgeHighlight),
        forgeTheme,
      ],
    });
    return () => view.destroy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={containerRef}
      className="h-full min-h-0 overflow-hidden text-left"
    />
  );
}
