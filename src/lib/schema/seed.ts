import { stringify } from "yaml";
import type { Resume } from "./resume";
import type { SourceMaterial } from "./source";

// M18 manual path: seed a group's base resume from source material with no LLM.
// Pure (zod-shaped objects + yaml only), so it is client-safe like
// `lib/schema/resume.ts` and reusable across the action boundary.

export interface SeedMeta {
  /** Group slug — stamped as `meta.group` (matches what /api/tailor writes). */
  group: string;
  /** Group display name — stamped as `meta.role`. */
  role: string;
}

/**
 * Seed base resume object: the factual sections (basics, education, skills)
 * are copied verbatim from the source — they share schemas with the resume —
 * while the accomplishment sections (work, projects, extras) start empty for
 * the user to fill in the editor. No `summary`: the source summary is raw
 * material meant to be rewritten per job, not carried into a base.
 */
export function seedBaseResume(source: SourceMaterial, meta: SeedMeta): Resume {
  return {
    meta: { group: meta.group, role: meta.role },
    basics: source.basics,
    education: source.education,
    work: [],
    projects: [],
    skills: source.skills,
    extras: [],
  };
}

/** Drop keys whose value is an empty array (zod-default noise like `honors: []`). */
function pruneEmptyArrays<T extends Record<string, unknown>>(
  object: T,
): Partial<T> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(object)) {
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out as Partial<T>;
}

/**
 * YAML for a seeded base resume. Built in schema section order so `stringify`
 * output reads naturally, with empty defaulted arrays pruned out of the copied
 * basics/education so the file the user opens is clean rather than noisy. The
 * empty top-level work/projects/extras sections stay as visible placeholders.
 * Round-trips: `parseResume(seedBaseResumeYaml(...)).ok === true`.
 */
export function seedBaseResumeYaml(
  source: SourceMaterial,
  meta: SeedMeta,
): string {
  const resume = seedBaseResume(source, meta);
  return stringify({
    meta: resume.meta,
    basics: pruneEmptyArrays(resume.basics),
    education: resume.education.map((entry) => pruneEmptyArrays(entry)),
    work: resume.work,
    projects: resume.projects,
    skills: resume.skills,
    extras: resume.extras,
  });
}
