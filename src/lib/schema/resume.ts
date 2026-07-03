import { parseDocument } from "yaml";
import { z } from "zod";
import { basicsSchema, skillGroupSchema } from "./common";
import { parseYaml, type YamlParseResult } from "./yaml";

// Resume bullets may carry a `sourceId` pointing at the source-material
// bullet they came from; bullets without one get flagged for review (M4b).
export const resumeBulletSchema = z.strictObject({
  text: z.string().min(1),
  sourceId: z.string().min(1).optional(),
});

// Mirrors the source schema: education holds string lists, never bullets.
export const resumeEducationSchema = z.strictObject({
  school: z.string().min(1),
  degree: z.string().min(1).optional(),
  location: z.string().min(1).optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  gpa: z.string().min(1).optional(),
  honors: z.array(z.string().min(1)).default([]),
  coursework: z.array(z.string().min(1)).default([]),
  activities: z.array(z.string().min(1)).default([]),
});

// A role held at an org. Orgs hold positions (M11) so multi-role stints —
// promotions, intern-to-hire — render the org once with stacked roles.
export const resumeWorkPositionSchema = z.strictObject({
  role: z.string().min(1),
  start: z.string().min(1),
  end: z.string().min(1).optional(), // omitted = present
  bullets: z.array(resumeBulletSchema).default([]),
});

export const resumeWorkSchema = z.strictObject({
  org: z.string().min(1),
  location: z.string().min(1).optional(),
  positions: z.array(resumeWorkPositionSchema).min(1),
});

export const resumeProjectSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url().optional(),
  description: z.string().min(1).optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  bullets: z.array(resumeBulletSchema).default([]),
});

export const resumeExtraSchema = z.strictObject({
  title: z.string().min(1),
  date: z.string().min(1).optional(),
  bullets: z.array(resumeBulletSchema).default([]),
});

// Smallest and largest density the schema accepts. `density` is a single
// multiplier the renderer applies to body text size and page margins:
// < 1 compresses the resume (the M8 "auto-fit to one page" knob), > 1 loosens
// it. Omitted (or 1) is a no-op — the template renders exactly as it would
// without any style block, which is what keeps the page-count fixtures honest.
export const MIN_DENSITY = 0.8;
export const MAX_DENSITY = 1.2;

// Per-resume styling. v2 introduces one knob; the block is open to more later.
export const resumeStyleSchema = z.strictObject({
  density: z.number().min(MIN_DENSITY).max(MAX_DENSITY).optional(),
});

// Group/role/job linkage. Slugs are wired up in M3a; all fields optional
// so hand-written and base resumes stay valid.
export const resumeMetaSchema = z.strictObject({
  group: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  job: z.string().min(1).optional(),
  style: resumeStyleSchema.optional(),
});

export const resumeSchema = z.strictObject({
  meta: resumeMetaSchema.optional(),
  basics: basicsSchema,
  // Tailored per job by the LLM from the source material's raw summary;
  // prompt-guarded like education (no bullet provenance). 2-3 lines.
  summary: z.string().min(1).optional(),
  education: z.array(resumeEducationSchema).default([]),
  work: z.array(resumeWorkSchema).default([]),
  projects: z.array(resumeProjectSchema).default([]),
  skills: z.array(skillGroupSchema).default([]),
  extras: z.array(resumeExtraSchema).default([]),
});

export type ResumeBullet = z.infer<typeof resumeBulletSchema>;
export type ResumeStyle = z.infer<typeof resumeStyleSchema>;
export type ResumeMeta = z.infer<typeof resumeMetaSchema>;
export type Resume = z.infer<typeof resumeSchema>;

export function parseResume(text: string): YamlParseResult<Resume> {
  return parseYaml(text, resumeSchema);
}

/**
 * Set `meta.style.density` on a resume's raw YAML text, creating the `meta`
 * and `style` maps if absent. Edits the document in place so the user's
 * comments and key ordering survive — the auto-fit pass persists its density
 * choice this way without rewriting the rest of the file.
 */
export function setResumeDensity(text: string, density: number): string {
  const doc = parseDocument(text);
  // Round to kill float noise (e.g. 0.8999999999) before it lands in YAML.
  doc.setIn(["meta", "style", "density"], Math.round(density * 1000) / 1000);
  return String(doc);
}
