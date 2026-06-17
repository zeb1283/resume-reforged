import { z } from "zod";
import { basicsSchema, skillGroupSchema } from "./common";
import { parseYaml, type YamlParseResult } from "./yaml";

// Resume bullets may carry a `sourceId` pointing at the source-material
// bullet they came from; bullets without one get flagged for review (M4b).
export const resumeBulletSchema = z.strictObject({
  text: z.string().min(1),
  sourceId: z.string().min(1).optional(),
});

export const resumeEducationSchema = z.strictObject({
  school: z.string().min(1),
  degree: z.string().min(1).optional(),
  location: z.string().min(1).optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  bullets: z.array(resumeBulletSchema).default([]),
});

export const resumeWorkSchema = z.strictObject({
  org: z.string().min(1),
  role: z.string().min(1),
  location: z.string().min(1).optional(),
  start: z.string().min(1),
  end: z.string().min(1).optional(), // omitted = present
  bullets: z.array(resumeBulletSchema).default([]),
});

export const resumeProjectSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url().optional(),
  description: z.string().min(1).optional(),
  bullets: z.array(resumeBulletSchema).default([]),
});

export const resumeExtraSchema = z.strictObject({
  title: z.string().min(1),
  date: z.string().min(1).optional(),
  bullets: z.array(resumeBulletSchema).default([]),
});

// Group/role/job linkage. Slugs are wired up in M3a; all fields optional
// so hand-written and base resumes stay valid.
export const resumeMetaSchema = z.strictObject({
  group: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  job: z.string().min(1).optional(),
});

export const resumeSchema = z.strictObject({
  meta: resumeMetaSchema.optional(),
  basics: basicsSchema,
  education: z.array(resumeEducationSchema).default([]),
  work: z.array(resumeWorkSchema).default([]),
  projects: z.array(resumeProjectSchema).default([]),
  skills: z.array(skillGroupSchema).default([]),
  extras: z.array(resumeExtraSchema).default([]),
});

export type ResumeBullet = z.infer<typeof resumeBulletSchema>;
export type ResumeMeta = z.infer<typeof resumeMetaSchema>;
export type Resume = z.infer<typeof resumeSchema>;

export function parseResume(text: string): YamlParseResult<Resume> {
  return parseYaml(text, resumeSchema);
}
