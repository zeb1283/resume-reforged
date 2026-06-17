import {
  generateText,
  Output,
  streamText,
  type DeepPartial,
  type LanguageModel,
} from "ai";
import { stringify } from "yaml";
import { z } from "zod";
import {
  basicsSchema,
  linkSchema,
  skillGroupSchema,
} from "@/lib/schema/common";
import {
  resumeBulletSchema,
  resumeEducationSchema,
  resumeExtraSchema,
  resumeProjectSchema,
  resumeSchema,
  resumeWorkSchema,
  type Resume,
  type ResumeMeta,
} from "@/lib/schema/resume";
import type { SourceMaterial } from "@/lib/schema/source";
import { checkProvenance, type ProvenanceFlag } from "./provenance";

/**
 * The anti-embellishment rule is the product. Selection quality can be
 * iterated on; inventing facts cannot — `checkProvenance` backstops these
 * instructions after every generation.
 */
export const TAILORING_SYSTEM_PROMPT = `You tailor resumes from a candidate's source material. The source material is the complete, exhaustive record of everything the candidate has done; a job description tells you what to emphasize.

Produce a one-page resume by SELECTING entries and bullets from the source material and lightly tightening their wording.

Hard rules (a violation makes the output worthless):
- Use only facts present in the source material. Never invent or embellish employers, roles, titles, dates, locations, links, skills, metrics, or accomplishments. Never add, change, or round a number.
- Every bullet you output must copy the \`id\` of the source bullet it came from into its \`sourceId\` field. Never output a bullet without a corresponding source bullet.
- You may shorten or reorder a bullet's wording, but its facts must remain exactly the source bullet's facts.
- You may omit anything; you may never add anything.
- Keep \`basics\` exactly as in the source material (links irrelevant to the job may be omitted).
- The skills section may only contain keywords that appear in the source material's skills or bullet tags.

Selection guidance:
- Target one printed page: prefer 3-5 bullets for recent, relevant roles and fewer or none for older or less relevant ones. Omit entire entries when they don't help.
- Prefer bullets that match the job description's requirements and vocabulary.
- Keep entries in the order given by the source material (it is reverse-chronological).
- When a base resume is provided, treat it as the starting point: keep its overall shape and adjust selection and emphasis for this job description.`;

export interface TailorInput {
  /** AI SDK model instance (from the registry, or a mock in tests). */
  model: LanguageModel;
  source: SourceMaterial;
  jobDescription: string;
  /** When branching: the group's base resume as the starting point. */
  baseResume?: Resume;
  /** Group/role/job linkage, stamped into the result's `meta` block. */
  meta?: ResumeMeta;
}

export interface TailorResult {
  resume: Resume;
  /** The resume serialized to YAML, ready to save as resume.yaml. */
  yaml: string;
  /** Bullets that failed the provenance check, for user review in the UI. */
  provenance: ProvenanceFlag[];
}

// The model never emits `meta` — linkage is the pipeline's job, and a strict
// schema would reject a model that invented one anyway.
//
// Providers grammar-compile the output schema and cap how many optional
// parameters it may contain (observed limit: 24; the parse schema compiles to
// 27). Defaulted arrays count as optional, so the generation schema requires
// every array — the model emits `[]` instead of omitting the key. Exported
// for the regression test that pins the optional-parameter count.
const requiredBullets = { bullets: z.array(resumeBulletSchema) };
export const generationSchema = resumeSchema.omit({ meta: true }).extend({
  basics: basicsSchema.extend({ links: z.array(linkSchema) }),
  education: z.array(resumeEducationSchema.extend(requiredBullets)),
  work: z.array(resumeWorkSchema.extend(requiredBullets)),
  projects: z.array(resumeProjectSchema.extend(requiredBullets)),
  skills: z.array(skillGroupSchema),
  extras: z.array(resumeExtraSchema.extend(requiredBullets)),
});
type GeneratedResume = z.infer<typeof generationSchema>;

const resumeOutput = Output.object({ schema: generationSchema });

export function buildTailoringPrompt({
  source,
  jobDescription,
  baseResume,
}: Pick<TailorInput, "source" | "jobDescription" | "baseResume">): string {
  const sections = [
    `## Job description\n\n${jobDescription.trim()}`,
    `## Source material (YAML)\n\n${stringify(source)}`,
  ];
  if (baseResume !== undefined) {
    sections.push(
      `## Base resume to start from (YAML)\n\n${stringify(baseResume)}`,
    );
  }
  return sections.join("\n\n");
}

function assertJobDescription(input: TailorInput): void {
  if (input.jobDescription.trim() === "") {
    throw new Error("Job description is empty.");
  }
}

function finalize(object: GeneratedResume, input: TailorInput): TailorResult {
  const resume: Resume =
    input.meta === undefined ? object : { ...object, meta: input.meta };
  return {
    resume,
    yaml: stringify(resume),
    provenance: checkProvenance(resume, input.source),
  };
}

/**
 * Source material + job description (+ base resume when branching) → tailored
 * resume. Structured output against the resume schema, then a programmatic
 * provenance check — flagged bullets are returned, not silently dropped, so
 * the user decides.
 */
export async function tailorResume(input: TailorInput): Promise<TailorResult> {
  assertJobDescription(input);
  const result = await generateText({
    model: input.model,
    output: resumeOutput,
    system: TAILORING_SYSTEM_PROMPT,
    prompt: buildTailoringPrompt(input),
  });
  return finalize(result.output, input);
}

export interface TailorStreamHandle {
  /** Growing partial resume objects, for progress UI. Must be drained. */
  partials: AsyncIterable<DeepPartial<GeneratedResume>>;
  /** Resolves once the stream completes and the output validates. */
  result: Promise<TailorResult>;
}

/**
 * Streaming variant of `tailorResume` for progress UI. The caller must
 * consume `partials` to completion before awaiting `result`.
 */
export function streamTailoredResume(input: TailorInput): TailorStreamHandle {
  assertJobDescription(input);
  // Stream errors (auth failures, rate limits) don't propagate through
  // partialOutputStream — awaiting `output` then throws an opaque
  // NoOutputGeneratedError. Capture the real error and surface it instead.
  let streamError: unknown;
  const stream = streamText({
    model: input.model,
    output: resumeOutput,
    system: TAILORING_SYSTEM_PROMPT,
    prompt: buildTailoringPrompt(input),
    // Typed as (error: unknown) but the runtime passes a {error} wrapper.
    onError: (event) => {
      const captured =
        event !== null && typeof event === "object" && "error" in event
          ? (event as { error: unknown }).error
          : event;
      streamError ??= captured;
    },
  });
  return {
    partials: stream.partialOutputStream,
    result: Promise.resolve(stream.output).then(
      (object) => finalize(object, input),
      (error) => {
        throw streamError instanceof Error ? streamError : error;
      },
    ),
  };
}
