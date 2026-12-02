import { z } from "zod";
import { basicsSchema, educationSchema, skillGroupSchema } from "./common";
import { parseYaml, type YamlParseResult } from "./yaml";

/** What an unset bullet `priority` counts as. 1 = flagship, 2 = solid, 3 = filler. */
export const DEFAULT_BULLET_PRIORITY = 2;

export const bulletPrioritySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

export const bulletTopicSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9-]*$/,
    "topic must be a lowercase slug (letters, digits, hyphens)",
  );

// Every source bullet has a stable id so tailored resumes can reference
// provenance via `sourceId`.
const sourceBulletSchema = z.strictObject({
  id: z
    .string()
    .regex(
      /^[a-z0-9][a-z0-9-]*$/,
      "bullet id must be a lowercase slug (letters, digits, hyphens)",
    ),
  text: z.string().min(1),
  skills: z.array(z.string().min(1)).default([]),
  // No zod default: parsing must not inject `priority` into re-stringified
  // source. Read it through bulletPriority().
  priority: bulletPrioritySchema.optional(),
  // Which accomplishment this bullet covers; bullets sharing a topic are
  // alternative tellings of the same thing.
  topic: bulletTopicSchema.optional(),
});

const sourceEducationSchema = educationSchema;

// A role held at an org. Orgs hold positions (M11) so multi-role stints —
// promotions, intern-to-hire — render the org once with stacked roles.
const sourcePositionSchema = z.strictObject({
  role: z.string().min(1),
  start: z.string().min(1),
  end: z.string().min(1).optional(), // omitted = present
  bullets: z.array(sourceBulletSchema).default([]),
});

const sourceWorkSchema = z.strictObject({
  org: z.string().min(1),
  location: z.string().min(1).optional(),
  positions: z.array(sourcePositionSchema).min(1),
});

const sourceProjectSchema = z.strictObject({
  name: z.string().min(1),
  url: z.url().optional(),
  description: z.string().min(1).optional(),
  start: z.string().min(1).optional(),
  end: z.string().min(1).optional(),
  bullets: z.array(sourceBulletSchema).default([]),
});

const sourceExtraSchema = z.strictObject({
  title: z.string().min(1),
  date: z.string().min(1).optional(),
  bullets: z.array(sourceBulletSchema).default([]),
});

export const sourceMaterialSchema = z
  .strictObject({
    basics: basicsSchema,
    // Raw material for the tailored resume summary — the LLM rewrites it per
    // job, prompt-guarded like education (no bullet provenance).
    summary: z.string().min(1).optional(),
    education: z.array(sourceEducationSchema).default([]),
    work: z.array(sourceWorkSchema).default([]),
    projects: z.array(sourceProjectSchema).default([]),
    skills: z.array(skillGroupSchema).default([]),
    extras: z.array(sourceExtraSchema).default([]),
  })
  .superRefine((source, ctx) => {
    const seen = new Map<string, string>();
    const check = (bullet: SourceBullet, path: (string | number)[]) => {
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
    };
    for (const { bullet, path } of sourceBullets(source)) {
      check(bullet, [...path, "id"]);
    }
  });

export type SourceBullet = z.infer<typeof sourceBulletSchema>;
export type SourceMaterial = z.infer<typeof sourceMaterialSchema>;

/** Effective priority: unset counts as DEFAULT_BULLET_PRIORITY. */
export function bulletPriority(bullet: SourceBullet): 1 | 2 | 3 {
  return bullet.priority ?? DEFAULT_BULLET_PRIORITY;
}

export interface SourceBulletVisit {
  bullet: SourceBullet;
  section: "work" | "projects" | "extras";
  /** Document path to the bullet, e.g. ["work", 0, "positions", 1, "bullets", 2]. */
  path: (string | number)[];
  /** Heading facts of the container (org+role / name / title). */
  container:
    | { section: "work"; org: string; role: string }
    | { section: "projects"; name: string }
    | { section: "extras"; title: string };
  /** Display label: "Org — Role" / project name / extra title. */
  label: string;
}

/**
 * Every bullet in work positions, projects, and extras — in document order
 * (work → projects → extras). Callers rely on that order for picker lists and
 * "first match wins" lookups.
 */
export function sourceBullets(source: SourceMaterial): SourceBulletVisit[] {
  const visits: SourceBulletVisit[] = [];
  source.work.forEach((entry, w) => {
    entry.positions.forEach((position, p) => {
      position.bullets.forEach((bullet, b) => {
        visits.push({
          bullet,
          section: "work",
          path: ["work", w, "positions", p, "bullets", b],
          container: { section: "work", org: entry.org, role: position.role },
          label: `${entry.org} — ${position.role}`,
        });
      });
    });
  });
  source.projects.forEach((project, i) => {
    project.bullets.forEach((bullet, b) => {
      visits.push({
        bullet,
        section: "projects",
        path: ["projects", i, "bullets", b],
        container: { section: "projects", name: project.name },
        label: project.name,
      });
    });
  });
  source.extras.forEach((extra, i) => {
    extra.bullets.forEach((bullet, b) => {
      visits.push({
        bullet,
        section: "extras",
        path: ["extras", i, "bullets", b],
        container: { section: "extras", title: extra.title },
        label: extra.title,
      });
    });
  });
  return visits;
}

export function parseSourceMaterial(
  text: string,
): YamlParseResult<SourceMaterial> {
  return parseYaml(text, sourceMaterialSchema);
}
