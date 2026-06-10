import type { Diagnostic } from "@codemirror/lint";
import type { YamlIssue } from "@/lib/schema/yaml";

/**
 * Map parseYaml issues to CodeMirror diagnostics. Ranges are clamped to the
 * document length: unclosed-collection syntax errors point at end-of-input,
 * where range[0] can equal text.length.
 */
export function issuesToDiagnostics(
  issues: YamlIssue[],
  docLength: number,
): Diagnostic[] {
  return issues.map((issue) => {
    const [start, end] = issue.range ?? [0, 0];
    const from = Math.min(start, docLength);
    const to = Math.min(Math.max(end, from), docLength);
    const message =
      issue.path && issue.path.length > 0
        ? `${formatPath(issue.path)}: ${issue.message}`
        : issue.message;
    return { from, to, severity: "error", message };
  });
}

/** "work[0].bullets[2].id" — matches how users read their YAML. */
export function formatPath(path: (string | number)[]): string {
  return path.reduce<string>(
    (acc, key) =>
      typeof key === "number"
        ? `${acc}[${key}]`
        : acc === ""
          ? key
          : `${acc}.${key}`,
    "",
  );
}
