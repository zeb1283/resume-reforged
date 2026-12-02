import type { Diagnostic } from "@codemirror/lint";
import type { Document } from "yaml";
import type {
  ProvenanceFlag,
  SkillProvenanceFlag,
} from "@/lib/llm/provenance";
import type { DateFlag } from "@/lib/schema/dates";
import type { LayoutFlag } from "@/lib/schema/layout";
import type { SourceLintFlag } from "@/lib/schema/source-lint";
import type { TopicDuplicateFlag } from "@/lib/schema/topic-dupes";
import { rangeForPath, type YamlIssue } from "@/lib/schema/yaml";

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

/** Human-readable explanations per provenance reason (also shown by the M17 form). */
export const FLAG_MESSAGES: Record<ProvenanceFlag["reason"], string> = {
  "missing-source-id":
    "no sourceId — this bullet cannot be traced to your source material",
  "unknown-source-id": "sourceId not found in your source material",
  misplaced:
    "sourceId belongs to a different position or entry in your source material",
};

/**
 * Map provenance flags to warning diagnostics on the offending bullet nodes
 * (M15 live provenance). Flags come from the same parse as `doc`, so paths
 * resolve exactly; `rangeForPath`'s ancestor fallback only matters in theory.
 */
export function provenanceDiagnostics(
  flags: ProvenanceFlag[],
  doc: Document,
  docLength: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const flag of flags) {
    const path: (string | number)[] =
      flag.section === "work"
        ? ["work", flag.entryIndex, "positions", flag.positionIndex ?? 0]
        : [flag.section, flag.entryIndex];
    path.push("bullets", flag.bulletIndex);
    const range = rangeForPath(doc, path);
    if (!range) continue;
    const from = Math.min(range[0], docLength);
    const to = Math.min(Math.max(range[1], from), docLength);
    const detail = flag.sourceId ? ` (“${flag.sourceId}”)` : "";
    diagnostics.push({
      from,
      to,
      severity: "warning",
      message: `Unsourced bullet: ${FLAG_MESSAGES[flag.reason]}${detail}`,
    });
  }
  return diagnostics;
}

/**
 * Warning diagnostics on skill keywords that don't trace to the source
 * material (M19). Anchored on the keyword node; `severity: "warning"` so
 * lintExtras never blocks a save (M15 rule).
 */
export function skillProvenanceDiagnostics(
  flags: SkillProvenanceFlag[],
  doc: Document,
  docLength: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const flag of flags) {
    const range = rangeForPath(doc, [
      "skills",
      flag.groupIndex,
      "keywords",
      flag.keywordIndex,
    ]);
    if (!range) continue;
    const from = Math.min(range[0], docLength);
    const to = Math.min(Math.max(range[1], from), docLength);
    diagnostics.push({
      from,
      to,
      severity: "warning",
      message: `Unsourced skill keyword “${flag.keyword}” — not found in your source skills or bullet tags`,
    });
  }
  return diagnostics;
}

/**
 * Warning diagnostics on dates whose format is inconsistent within their
 * section (M21). Anchored on the offending date node; `severity: "warning"`
 * so lintExtras never blocks a save (M15 rule).
 */
export function dateDiagnostics(
  flags: DateFlag[],
  doc: Document,
  docLength: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const flag of flags) {
    const range = rangeForPath(doc, flag.path);
    if (!range) continue;
    const from = Math.min(range[0], docLength);
    const to = Math.min(Math.max(range[1], from), docLength);
    diagnostics.push({ from, to, severity: "warning", message: flag.message });
  }
  return diagnostics;
}

/**
 * Warning diagnostics for the one-page layout limits (bullets per position,
 * bullet length, project description length). Anchored on the offending node;
 * warning-only so lintExtras never blocks a save (M15 rule).
 */
export function layoutDiagnostics(
  flags: LayoutFlag[],
  doc: Document,
  docLength: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const flag of flags) {
    const range = rangeForPath(doc, flag.path);
    if (!range) continue;
    const from = Math.min(range[0], docLength);
    const to = Math.min(Math.max(range[1], from), docLength);
    diagnostics.push({ from, to, severity: "warning", message: flag.message });
  }
  return diagnostics;
}

/**
 * Warning diagnostics for the source-material lint (M33: single-use topics).
 * Anchored on the offending node; warning-only so lintExtras never blocks a
 * save (M15 rule).
 */
export function sourceLintDiagnostics(
  flags: SourceLintFlag[],
  doc: Document,
  docLength: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const flag of flags) {
    const range = rangeForPath(doc, flag.path);
    if (!range) continue;
    const from = Math.min(range[0], docLength);
    const to = Math.min(Math.max(range[1], from), docLength);
    diagnostics.push({ from, to, severity: "warning", message: flag.message });
  }
  return diagnostics;
}

/** Explanation of a topic duplicate (also shown by the form). */
export function topicDuplicateMessage(flag: TopicDuplicateFlag): string {
  return `Covers the same topic "${flag.topic}" as bullet "${flag.otherSourceId}" — keep one.`;
}

/**
 * Warning diagnostics on resume bullets that repeat the source `topic` of an
 * earlier bullet in the same entry (M35). Anchored on the bullet node; warning-only so lintExtras never
 * blocks a save (M15 rule).
 */
export function topicDiagnostics(
  flags: TopicDuplicateFlag[],
  doc: Document,
  docLength: number,
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  for (const flag of flags) {
    const range = rangeForPath(doc, flag.path);
    if (!range) continue;
    const from = Math.min(range[0], docLength);
    const to = Math.min(Math.max(range[1], from), docLength);
    diagnostics.push({
      from,
      to,
      severity: "warning",
      message: topicDuplicateMessage(flag),
    });
  }
  return diagnostics;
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
