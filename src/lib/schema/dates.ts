import type { Resume } from "./resume";

// M21: dates on a resume are free-form strings carried verbatim from the
// source material (a hard prompt rule — the template never parses them). ATS
// date parsers trip on inconsistent formats *within a section*, so this module
// only classifies and flags inconsistency; it never rewrites a date.

export type DateFormatClass = "ym" | "year" | "month-name" | "other";

// "Jan 2023" / "January 2023" / "Sept 2023" — month name (full or abbrev,
// optional trailing dot) followed by a four-digit year.
const MONTH_NAME =
  /^(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|jun(e)?|jul(y)?|aug(ust)?|sep(t)?(ember)?|oct(ober)?|nov(ember)?|dec(ember)?)\.?\s+\d{4}$/i;

/** Bucket a free-form date string into one comparable format class. */
export function classifyDateFormat(value: string): DateFormatClass {
  const v = value.trim();
  if (/^\d{4}-\d{1,2}$/.test(v)) return "ym"; // 2023-01
  if (/^\d{4}$/.test(v)) return "year"; // 2023
  if (MONTH_NAME.test(v)) return "month-name"; // Jan 2023 / January 2023
  return "other"; // Summer 2021, Q1 2023, …
}

export interface DateFlag {
  path: (string | number)[];
  message: string;
}

interface DateEntry {
  path: (string | number)[];
  value: string;
  cls: DateFormatClass;
}

const CLASS_LABEL: Record<DateFormatClass, string> = {
  ym: "YYYY-MM (e.g. 2023-01)",
  year: "YYYY (e.g. 2023)",
  "month-name": "Month YYYY (e.g. Jan 2023)",
  other: "an unrecognized format",
};

function collect(
  list: DateEntry[],
  path: (string | number)[],
  value: string | undefined,
): void {
  if (value !== undefined && value.trim() !== "") {
    list.push({ path, value, cls: classifyDateFormat(value) });
  }
}

/**
 * One section's date entries → flags on the minority-format ones. The dominant
 * class is the most common (ties broken by first appearance, so flags land on
 * later entries deterministically). A section with a single class — or fewer
 * than two dates — is never flagged.
 */
function flagSection(entries: DateEntry[]): DateFlag[] {
  if (entries.length < 2) return [];
  const counts = new Map<DateFormatClass, number>();
  const firstSeen = new Map<DateFormatClass, number>();
  entries.forEach((e, i) => {
    counts.set(e.cls, (counts.get(e.cls) ?? 0) + 1);
    if (!firstSeen.has(e.cls)) firstSeen.set(e.cls, i);
  });
  if (counts.size < 2) return []; // all one format — consistent
  let dominant = entries[0].cls;
  for (const cls of counts.keys()) {
    const c = counts.get(cls)!;
    const dc = counts.get(dominant)!;
    if (c > dc || (c === dc && firstSeen.get(cls)! < firstSeen.get(dominant)!)) {
      dominant = cls;
    }
  }
  return entries
    .filter((e) => e.cls !== dominant)
    .map((e) => ({
      path: e.path,
      message: `Date "${e.value}" uses a different format from the rest of this section (mostly ${CLASS_LABEL[dominant]}). Pick one date format per section for reliable ATS parsing.`,
    }));
}

/**
 * Flag dates whose format is inconsistent within their section. Scoping is
 * per-section (work / projects / education / extras) on purpose: a resume may
 * legitimately use YYYY-MM for jobs and YYYY for schooling — that mix is only
 * a problem *within* one section. Warning-only in the UI (never blocks a save).
 */
export function dateConsistencyFlags(resume: Resume): DateFlag[] {
  const work: DateEntry[] = [];
  resume.work.forEach((org, i) =>
    org.positions.forEach((p, j) => {
      collect(work, ["work", i, "positions", j, "start"], p.start);
      collect(work, ["work", i, "positions", j, "end"], p.end);
    }),
  );

  const projects: DateEntry[] = [];
  resume.projects.forEach((p, i) => {
    collect(projects, ["projects", i, "start"], p.start);
    collect(projects, ["projects", i, "end"], p.end);
  });

  const education: DateEntry[] = [];
  resume.education.forEach((e, i) => {
    collect(education, ["education", i, "start"], e.start);
    collect(education, ["education", i, "end"], e.end);
  });

  const extras: DateEntry[] = [];
  resume.extras.forEach((x, i) => collect(extras, ["extras", i, "date"], x.date));

  return [
    ...flagSection(work),
    ...flagSection(projects),
    ...flagSection(education),
    ...flagSection(extras),
  ];
}
