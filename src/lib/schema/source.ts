import { z } from "zod";
import { basicsSchema, skillGroupSchema } from "./common";
import { parseYaml, type YamlParseResult } from "./yaml";

// Every source bullet has a stable id so tailored resumes can reference
// provenance via `sourceId`.
export const sourceBulletSchema = z.strictObject({
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9-]*$/,
      "bullet id must be a lowercase slug (letters, digits, hyphens)",
    ),
  text: z.string().min(1),
  skills: z.array(z.string().min(1)).default([]),
});

// Education is a record of facts, not tailorable accomplishments: it carries
// string lists (no bullets, no ids) guarded only by the system prompt.
export const sourceEducationSchema = z.strictObject({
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

export const sourceWorkSchema = z.strictObject({
  org: z.string().min(1),
  role: z.string().min(1),
  location: z.string().min(1).optional(),
  start: z.string().min(1),
  end: z.string().min(1).optional(), // omitted = present
  bullets: z.array(sourceBulletSchema).default([]),
});

export const sourceProjectSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url().optional(),
  description: z.string().min(1).optional(),
  bullets: z.array(sourceBulletSchema).default([]),
});

export const sourceExtraSchema = z.strictObject({
  title: z.string().min(1),
  date: z.string().min(1).optional(),
  bullets: z.array(sourceBulletSchema).default([]),
});

const BULLET_SECTIONS = ["work", "projects", "extras"] as const;

export const sourceMaterialSchema = z
  .strictObject({
    basics: basicsSchema,
    education: z.array(sourceEducationSchema).default([]),
    work: z.array(sourceWorkSchema).default([]),
    projects: z.array(sourceProjectSchema).default([]),
    skills: z.array(skillGroupSchema).default([]),
    extras: z.array(sourceExtraSchema).default([]),
  })
  .superRefine((source, ctx) => {
    const seen = new Map<string, string>();
    for (const section of BULLET_SECTIONS) {
      source[section].forEach((entry, entryIndex) => {
        entry.bullets.forEach((bullet, bulletIndex) => {
          const path = [section, entryIndex, "bullets", bulletIndex, "id"];
          const firstUse = seen.get(bullet.id);
          if (firstUse !== undefined) {
            ctx.addIssue({
              code: "custom",
              message: `duplicate bullet id "${bullet.id}" (first used at ${firstUse})`,
              path,
            });
          } else {
            seen.set(bullet.id, path.join("."));
          }
        });
      });
    }
  });

export type SourceBullet = z.infer<typeof sourceBulletSchema>;
export type SourceMaterial = z.infer<typeof sourceMaterialSchema>;

export function parseSourceMaterial(
  text: string,
): YamlParseResult<SourceMaterial> {
  return parseYaml(text, sourceMaterialSchema);
}
