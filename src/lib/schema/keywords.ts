import { z } from "zod";
import { normalizeSkillToken } from "@/lib/llm/provenance";
import type { Resume } from "./resume";

// The extracted keyword lists for one application, stored as keywords.json
// next to job.md. Only the *extracted* lists live here — matched/missing are
// always recomputed against the current resume, never persisted.
export const jobKeywordsSchema = z.strictObject({
  jobHash: z.string(), // hash of job.md at extraction time (staleness check)
  extractedAt: z.string(), // ISO timestamp
  provider: z.string(),
  model: z.string(),
  hard: z.array(z.string()),
  soft: z.array(z.string()),
});
export type JobKeywords = z.infer<typeof jobKeywordsSchema>;

/**
 * FNV-1a 32-bit over the trimmed text, as an 8-char hex string. Used only to
 * detect that job.md changed since keywords were extracted (the stale banner) —
 * not a cryptographic hash. Pure JS so it runs identically on server and client.
 */
export function hashText(text: string): string {
  let hash = 0x811c9dc5;
  const trimmed = text.trim();
  for (let i = 0; i < trimmed.length; i++) {
    hash ^= trimmed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * The human-visible text of a resume, joined into one string for keyword
 * matching: basics.label + summary, work org/role/location + bullet texts,
 * project names/descriptions + bullet texts, education facts, skill group
 * names + keywords, and extras titles + bullet texts. Deliberately EXCLUDES
 * `sourceId`s, `meta`, and URLs — an id like "nw-k8s-migration" must not fake a
 * keyword match.
 */
export function resumeTextCorpus(resume: Resume): string {
  const parts: string[] = [];
  const add = (value: string | undefined) => {
    if (value !== undefined && value !== "") parts.push(value);
  };

  add(resume.basics.label);
  add(resume.summary);

  for (const entry of resume.work) {
    add(entry.org);
    add(entry.location);
    for (const position of entry.positions) {
      add(position.role);
      for (const bullet of position.bullets) add(bullet.text);
    }
  }

  for (const entry of resume.projects) {
    add(entry.name);
    add(entry.description);
    for (const bullet of entry.bullets) add(bullet.text);
  }

  for (const entry of resume.education) {
    add(entry.school);
    add(entry.degree);
    add(entry.location);
    for (const value of entry.honors) add(value);
    for (const value of entry.coursework) add(value);
    for (const value of entry.activities) add(value);
  }

  for (const group of resume.skills) {
    add(group.name);
    for (const keyword of group.keywords) add(keyword);
  }

  for (const entry of resume.extras) {
    add(entry.title);
    for (const bullet of entry.bullets) add(bullet.text);
  }

  return parts.join("\n");
}

export interface KeywordCoverage {
  matched: string[];
  missing: string[];
}

// Regex-escape a keyword for literal inclusion in a match pattern.
function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Partition `keywords` into those present in `corpus` and those missing, by two
 * deterministic steps (no stemming, no synonyms):
 *   1. Case-insensitive word-boundary match: the keyword is regex-escaped and
 *      wrapped in `(?<![a-z0-9])…(?![a-z0-9])` against the lowercased corpus, so
 *      "Java" ≠ "JavaScript" while multi-word phrases and "CI/CD" match literally.
 *   2. Punctuation-variant fallback: `normalizeSkillToken` folds the keyword and
 *      each whitespace-separated corpus token to a comparison token (dropping
 *      punctuation, keeping +/#), so "Node.js" ↔ "NodeJS" match.
 */
export function matchKeywords(
  keywords: string[],
  corpus: string,
): KeywordCoverage {
  const corpusLower = corpus.toLowerCase();
  const corpusTokens = new Set<string>();
  for (const raw of corpus.split(/\s+/)) {
    const token = normalizeSkillToken(raw);
    if (token !== "") corpusTokens.add(token);
  }

  const matched: string[] = [];
  const missing: string[] = [];
  for (const keyword of keywords) {
    if (keyword.trim() === "") {
      missing.push(keyword);
      continue;
    }
    const boundary = new RegExp(
      `(?<![a-z0-9])${escapeRegExp(keyword.toLowerCase())}(?![a-z0-9])`,
    );
    const token = normalizeSkillToken(keyword);
    const present =
      boundary.test(corpusLower) ||
      (token !== "" && corpusTokens.has(token));
    (present ? matched : missing).push(keyword);
  }
  return { matched, missing };
}
