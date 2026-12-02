import type { Resume, ResumeBullet } from "./resume";

// Layout limits (owner rule, post-M28): at most 4 bullets per work position,
// no bullet past two rendered lines, and a project description on one line.
// The character caps are calibrated to template.typ at density 1 with the same
// safety margin as the prompt numbers (M28 measurement: the shortest bullet
// that wraps to 3 lines is 226 chars; the shortest project description that
// wraps to 2 lines is 119 chars). Keep these in lockstep with the tailoring
// and trim prompts in lib/llm/pipeline.ts. Warning-only in the UI.

export const MAX_BULLETS_PER_POSITION = 4;
export const MAX_BULLET_CHARS = 210;
export const MAX_PROJECT_DESCRIPTION_CHARS = 110;

export interface LayoutFlag {
  path: (string | number)[];
  message: string;
}

function bulletLengthFlags(
  bullets: ResumeBullet[],
  basePath: (string | number)[],
): LayoutFlag[] {
  const flags: LayoutFlag[] = [];
  bullets.forEach((b, k) => {
    if (b.text.length > MAX_BULLET_CHARS) {
      flags.push({
        path: [...basePath, "bullets", k, "text"],
        message: `Bullet is ${b.text.length} characters and will likely wrap to three lines. Keep bullets to at most two lines (${MAX_BULLET_CHARS} characters).`,
      });
    }
  });
  return flags;
}

/** Flag content that breaks the one-page layout limits above. */
export function layoutFlags(resume: Resume): LayoutFlag[] {
  const flags: LayoutFlag[] = [];

  resume.work.forEach((org, i) =>
    org.positions.forEach((p, j) => {
      const base = ["work", i, "positions", j];
      p.bullets.forEach((_, k) => {
        if (k >= MAX_BULLETS_PER_POSITION) {
          flags.push({
            path: [...base, "bullets", k],
            message: `This position has ${p.bullets.length} bullets. Keep at most ${MAX_BULLETS_PER_POSITION} bullets per job.`,
          });
        }
      });
      flags.push(...bulletLengthFlags(p.bullets, base));
    }),
  );

  resume.projects.forEach((p, i) => {
    const description = p.description;
    if (
      description !== undefined &&
      description.length > MAX_PROJECT_DESCRIPTION_CHARS
    ) {
      flags.push({
        path: ["projects", i, "description"],
        message: `Project description is ${description.length} characters and will likely wrap. Keep it to one line (${MAX_PROJECT_DESCRIPTION_CHARS} characters).`,
      });
    }
    flags.push(...bulletLengthFlags(p.bullets, ["projects", i]));
  });

  resume.extras.forEach((x, i) =>
    flags.push(...bulletLengthFlags(x.bullets, ["extras", i])),
  );

  return flags;
}
