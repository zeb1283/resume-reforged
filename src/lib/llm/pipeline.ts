import {
  generateText,
  jsonSchema,
  Output,
  streamText,
  type DeepPartial,
  type JSONSchema7,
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
  resumeWorkPositionSchema,
  resumeWorkSchema,
  type Resume,
  type ResumeMeta,
} from "@/lib/schema/resume";
import { rankSourceBullets, type RankedBullet } from "@/lib/schema/bullet-rank";
import type { JobKeywords } from "@/lib/schema/keywords";
import { sourceBullets, type SourceMaterial } from "@/lib/schema/source";
import {
  checkProvenance,
  checkSkillProvenance,
  rehomeMisplacedBullets,
  type ProvenanceFlag,
  type SkillProvenanceFlag,
} from "./provenance";

/**
 * The anti-embellishment rule is the product. Selection quality can be
 * iterated on; inventing facts cannot — `checkProvenance` backstops these
 * instructions after every generation.
 *
 * The line-length numbers here and in TRIM_SYSTEM_PROMPT are calibrated to
 * template.typ at density 1: a bullet line holds ~110-115 characters
 * (measured empirically, M13; re-measured after the M28 type retune). Recalibrate if the template's font size,
 * margins, or bullet indent change.
 */
export const TAILORING_SYSTEM_PROMPT = `You tailor resumes from a candidate's source material. The source material is the complete, exhaustive record of everything the candidate has done; a job description tells you what to emphasize.

Produce a one-page resume by SELECTING entries and bullets from the source material and lightly tightening their wording.

Hard rules (a violation makes the output worthless):
- Use only facts present in the source material. Never invent or embellish employers, roles, titles, dates, locations, links, skills, metrics, or accomplishments. Never add, change, or round a number.
- Every bullet you output must copy the \`id\` of the source bullet it came from into its \`sourceId\` field. Never output a bullet without a corresponding source bullet.
- You may shorten or reorder a bullet's wording, but its facts must remain exactly the source bullet's facts. You may additionally name technologies or skills listed in that same bullet's \`skills\` tags (e.g. a bullet tagged \`Kubernetes\` about EKS work may say "Kubernetes (EKS)") — never skills tagged on other bullets.
- You may omit anything; you may never add anything.
- Keep \`basics\` exactly as in the source material (links irrelevant to the job may be omitted).
- Work entries group an organization's positions: keep every position under its source organization with its role, dates, and location unchanged, and never move a bullet to a different position.
- The skills section may only contain keywords that appear in the source material's skills or bullet tags.
- Education entries are facts: carry school, degree, dates, GPA, and any honors, coursework, and activities verbatim from the source material; select among them but never invent them.
- \`summary\`: only when the source material has a \`summary\`, you may include a 2-3 line summary rewritten for this job using only facts from the source material. If the source material has no summary, omit the field entirely.

Selection guidance:
- Target one printed page: prefer 3-4 bullets for recent, relevant roles and fewer or none for older or less relevant ones. Never include more than 4 bullets in a single position. Omit entire entries when they don't help.
- Keep each project's \`description\` to one line: under 110 characters, shortening its wording if needed while keeping its facts exactly.
- Recruiters scan a resume for roughly 6-10 seconds before deciding to read on: front-load relevance. Put each role's strongest, most job-relevant bullet first.
- Prefer bullets that match the job description's requirements and vocabulary, and prefer bullets that already carry concrete numbers (metrics prove impact; remember you may never add or change one).
- When a "Bullet ranking" section is present, it orders each entry's bullets from most to least valuable for this job (it weighs the candidate's own priority against job-keyword matches). Choose bullets in that order and lead with the top-ranked one; skip a higher-ranked bullet only when it doesn't fit the layout limits or the \`topic\` guidance below favors another. The ranking never decides which entries to include.
- Source bullets that share a \`topic\` describe the same accomplishment. Include at most one bullet per topic within an entry (one position, project, or extra) — keep the higher-ranked one (or, without a ranking, the one that best fits the job). Different entries may cover the same topic, but when an earlier entry already covers it, prefer another bullet from the current entry, of the same or lower priority, that matches different parts of the job description; repeat the topic only when there is no such bullet.
- Keep entries in the order given by the source material (it is reverse-chronological).
- When a base resume is provided, treat it as the starting point: keep its overall shape and adjust selection and emphasis for this job description.

Skills section:
- Include 2-4 skill groups totaling roughly 8-15 keywords. A long, undifferentiated dump dilutes the strong keywords and reads as padding; select the ones this job asks for.
- Reuse the source material's skill group names verbatim. Never merge two source groups into a combined name ("Backend and Leadership") and never invent a new group name; dropping whole groups or individual keywords you don't need is fine.
- Order the groups, and the keywords within each group, by relevance to the job description - most relevant first.
- Mirror the job description's phrasing for a keyword when the source material contains that phrasing; write the acronym together with the spelled-out form ("Amazon Web Services (AWS)") only when the source material contains both forms.
- Never include a keyword that does not appear in the source material's skills or bullet tags.

Bullet wording (the template fits about 110 characters per bullet line):
- Aim for 15-25 words per bullet. A bullet must render as one or two lines, never three: stay under 105 characters for a one-line bullet, and never exceed 210 characters.
- Avoid orphan lines: a bullet of roughly 115-150 characters wraps just one to three words onto the second line, which reads as sloppy and wastes a full line. Tighten it under 105 characters, or only go to two lines when the second line will be at least half full (roughly 160+ characters).
- Structure each bullet as action verb + what you did + outcome, keeping the source bullet's facts and numbers exactly.
- Start every bullet with a strong action verb - past tense for past roles, present tense for a current role. Never open with "Responsible for", "Helped", "Worked on", or a first-person pronoun, and avoid starting adjacent bullets in the same position with the same verb.
- Match the job description's terminology: where the job description spells out a term the source material abbreviates (or vice versa), use the job description's form; write both forms together ("Amazon Web Services (AWS)") only when the source material contains both.
- Cut filler when tightening: articles where natural, adverbs, and empty intensifiers ("successfully", "various", "highly") go first; facts never do.`;

export interface TailorInput {
  /** AI SDK model instance (from the registry, or a mock in tests). */
  model: LanguageModel;
  source: SourceMaterial;
  jobDescription: string;
  /** When branching: the group's base resume as the starting point. */
  baseResume?: Resume;
  /** Group/role/job linkage, stamped into the result's `meta` block. */
  meta?: ResumeMeta;
  /**
   * Extracted JD keywords (M20/M22), passed only when present **and fresh**
   * (freshness gated by the caller). When set, tailoring aims bullets/skills at
   * these keywords where the source supports them.
   */
  keywords?: JobKeywords;
}

export interface TailorResult {
  resume: Resume;
  /** The resume serialized to YAML, ready to save as resume.yaml. */
  yaml: string;
  /** Bullets that failed the provenance check, for user review in the UI. */
  provenance: ProvenanceFlag[];
  /** Skill keywords that don't trace to the source, same review model as bullets. */
  skillFlags: SkillProvenanceFlag[];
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
// Education has no bullets; its string lists are the arrays made required.
const requiredEducationLists = {
  honors: z.array(z.string()),
  coursework: z.array(z.string()),
  activities: z.array(z.string()),
};
const generationSchema = resumeSchema.omit({ meta: true }).extend({
  basics: basicsSchema.extend({ links: z.array(linkSchema) }),
  education: z.array(resumeEducationSchema.extend(requiredEducationLists)),
  work: z.array(
    resumeWorkSchema.extend({
      // Plain array (no `.min(1)`) — minItems support varies across
      // grammar-compiled provider schemas; an empty org is merely useless.
      positions: z.array(resumeWorkPositionSchema.extend(requiredBullets)),
    }),
  ),
  projects: z.array(resumeProjectSchema.extend(requiredBullets)),
  skills: z.array(skillGroupSchema),
  extras: z.array(resumeExtraSchema.extend(requiredBullets)),
});
type GeneratedResume = z.infer<typeof generationSchema>;

// Providers also grammar-compile every constraint keyword in the schema, and
// some compile to enormous grammars: `format: "uri"`, the lookahead-laden
// regex zod emits for `z.email()`, and dozens of `minLength: 1` pushed the
// compiled grammar over Anthropic's size cap ("The compiled grammar is too
// large"). Anthropic's own SDKs strip these keywords client-side and validate
// locally; the AI SDK sends them through verbatim — so the wire schema strips
// them here, while `generationSchema` still validates the parsed output.
const GRAMMAR_HOSTILE_KEYWORDS = new Set([
  "minLength",
  "maxLength",
  "pattern",
  "format",
  "minimum",
  "maximum",
  "exclusiveMinimum",
  "exclusiveMaximum",
  "multipleOf",
  "minItems",
  "maxItems",
]);

function stripConstraints(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(stripConstraints);
  if (node === null || typeof node !== "object") return node;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    if (GRAMMAR_HOSTILE_KEYWORDS.has(key)) continue;
    // Keys under `properties` are field names, not schema keywords — recurse
    // into their schemas without dropping a field that shares a keyword name.
    result[key] =
      key === "properties" && value !== null && typeof value === "object"
        ? Object.fromEntries(
            Object.entries(value).map(([field, fieldSchema]) => [
              field,
              stripConstraints(fieldSchema),
            ]),
          )
        : stripConstraints(value);
  }
  return result;
}

/**
 * A zod schema converted for the wire: mirrors the AI SDK's own zod-4
 * conversion options, then strips the constraint keywords above. Every
 * structured-output schema sent to a provider (tailoring, trimming, intake)
 * must go through this — zod still validates the parsed output locally.
 */
export function toWireSchema(schema: z.ZodType): JSONSchema7 {
  return stripConstraints(
    z.toJSONSchema(schema, {
      target: "draft-7",
      io: "input",
      reused: "inline",
    }),
  ) as JSONSchema7;
}

/**
 * Structured-output spec for a zod schema: the stripped wire schema goes to
 * the provider, while the full zod schema validates what comes back.
 */
export function wireOutput<S extends z.ZodType>(schema: S) {
  return Output.object({
    schema: jsonSchema<z.output<S>>(toWireSchema(schema), {
      validate: (value) => {
        const result = schema.safeParse(value);
        return result.success
          ? { success: true, value: result.data }
          : { success: false, error: result.error };
      },
    }),
  });
}

// Exported for the regression tests.
export const generationWireSchema = toWireSchema(generationSchema);

const resumeOutput = wireOutput(generationSchema);

export function buildTailoringPrompt({
  source,
  jobDescription,
  baseResume,
  keywords,
}: Pick<
  TailorInput,
  "source" | "jobDescription" | "baseResume" | "keywords"
>): string {
  const sections = [
    `## Job description\n\n${jobDescription.trim()}`,
    `## Source material (YAML)\n\n${stringify(source)}`,
  ];
  if (baseResume !== undefined) {
    sections.push(
      `## Base resume to start from (YAML)\n\n${stringify(baseResume)}`,
    );
  }
  if (keywords !== undefined) {
    sections.push(buildTargetKeywordsSection(keywords));
  }
  const ranking = buildBulletRankingSection(source, keywords);
  if (ranking !== null) sections.push(ranking);
  return sections.join("\n\n");
}

/**
 * The `## Target keywords` prompt section (M24): the extracted hard/soft JD
 * keywords fed back as explicit targets so tailoring aims at what the coverage
 * report measures. Only **display keywords** appear here — variants are
 * matcher-internal and would invite the model to scatter near-synonyms.
 */
function buildTargetKeywordsSection(keywords: JobKeywords): string {
  const hard = keywords.hard.map((entry) => entry.keyword);
  const soft = keywords.soft.map((entry) => entry.keyword);
  const lines = [
    "## Target keywords",
    "",
    "The coverage report scores this resume against the keywords below (extracted from the job description). Aim to make them appear:",
    "",
    "- Prefer selecting and wording bullets and skills so these keywords appear where the source material supports them (including via the bullet-tag carve-out in the hard rules above).",
    "- Never force an unsupported keyword — a keyword the source material can't back stays missing; that is the correct outcome, not a failure.",
    "- Demonstrate soft keywords in bullet wording (e.g. \"Mentored…\"), not by listing them in the skills section.",
  ];
  if (hard.length > 0) {
    lines.push("", `Hard keywords: ${hard.join(", ")}`);
  }
  if (soft.length > 0) {
    lines.push("", `Soft keywords: ${soft.join(", ")}`);
  }
  return lines.join("\n");
}

/**
 * The `## Bullet ranking` prompt section (M34): each entry's bullet ids, best
 * first. Null when there is nothing to rank on (no explicit `priority` anywhere
 * and no keywords), so unmarked sources keep their pre-M34 prompt, or when no
 * entry has two bullets to order. `onlyIds` restricts it to those bullets.
 */
function buildBulletRankingSection(
  source: SourceMaterial,
  keywords: JobKeywords | undefined,
  onlyIds?: Set<string>,
): string | null {
  const hasPriority = sourceBullets(source).some(
    ({ bullet }) => bullet.priority !== undefined,
  );
  if (!hasPriority && keywords === undefined) return null;

  const describe = ({ id, priority, topic, matched }: RankedBullet) => {
    const notes = [`priority ${priority}`];
    if (topic !== undefined) notes.push(`topic: ${topic}`);
    if (matched.length > 0) notes.push(`matches: ${matched.join(", ")}`);
    return `${id} (${notes.join("; ")})`;
  };

  const blocks: string[] = [];
  for (const entry of rankSourceBullets(source, keywords)) {
    const bullets = entry.bullets.filter(
      (bullet) => onlyIds === undefined || onlyIds.has(bullet.id),
    );
    if (bullets.length < 2) continue;
    blocks.push(
      [
        `${entry.label}:`,
        ...bullets.map((bullet, index) => `${index + 1}. ${describe(bullet)}`),
      ].join("\n"),
    );
  }
  if (blocks.length === 0) return null;
  return ["## Bullet ranking", "Best first within each entry:", ...blocks].join(
    "\n\n",
  );
}

/** Every `sourceId` the resume's bullets carry. */
function resumeSourceIds(resume: Resume): Set<string> {
  const bullets = [
    ...resume.work.flatMap((entry) => entry.positions),
    ...resume.projects,
    ...resume.extras,
  ].flatMap((container) => container.bullets);
  return new Set(bullets.flatMap(({ sourceId }) => sourceId ?? []));
}

function assertJobDescription(input: TailorInput): void {
  if (input.jobDescription.trim() === "") {
    throw new Error("Job description is empty.");
  }
}

// Shared post-processing for tailoring and trimming: stamp `meta` (the model
// never emits it), repair placement, then run the provenance checks.
function finalize(
  object: GeneratedResume,
  { source, meta }: { source: SourceMaterial; meta?: ResumeMeta },
): TailorResult {
  const generated: Resume = meta === undefined ? object : { ...object, meta };
  // Models sometimes drop a bullet under a sibling position despite the
  // prompt; `sourceId` is ground truth for placement, so repair it
  // deterministically before the provenance check flags what's left.
  const resume = rehomeMisplacedBullets(generated, source);
  return {
    resume,
    yaml: stringify(resume),
    provenance: checkProvenance(resume, source),
    skillFlags: checkSkillProvenance(resume, source),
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

/**
 * The "trim to fit" pass (M8). Same anti-embellishment contract as tailoring,
 * but the input is an already-tailored resume that runs long: the model may
 * only remove and tighten, never add.
 */
export const TRIM_SYSTEM_PROMPT = `You shorten an already-tailored resume so it fits on exactly one printed page. The resume was built from the candidate's source material; your job is to cut, not to write.

Hard rules (a violation makes the output worthless):
- Only remove or tighten. Never invent or embellish employers, roles, titles, dates, locations, links, skills, metrics, or accomplishments. Never add a bullet, entry, or fact that is not already present. Never add, change, or round a number.
- Keep the \`sourceId\` on every bullet you keep, copied unchanged from the input resume.
- You may shorten a bullet's wording, but its facts must remain exactly the same.
- Keep \`basics\`, \`education\`, and \`meta\` as in the input resume.

How to trim to one page (the template fits about 110 characters per bullet line):
- Reclaim whole lines first. A bullet of roughly 115-150 characters wraps only one to three words onto a second line; tightening it under 105 characters frees a full line at almost no cost. Do this to every such bullet before dropping anything.
- Convert two-line bullets (over ~110 characters) to one line where the facts survive; a bullet should be 15-25 words and must never reach three lines (never exceed 210 characters).
- Cut filler when tightening: adverbs, empty intensifiers ("successfully", "various", "highly"), and redundant context go first; keep the action verb + what + outcome shape and every number exactly as-is.
- Then drop the least valuable content: lowest-ranked bullets first when a Bullet ranking section is present; otherwise weaker bullets first (duty-listing before metric-bearing). After that, drop older or less relevant positions or entries entirely.
- Never keep two bullets that share a source \`topic\` within one entry (one position, project, or extra); if the input has any, drop the lower-ranked one first. Different entries may share a topic, but when choosing what else to drop, prefer dropping a bullet that repeats a topic another entry covers over one that matches a different part of the job description.
- Skills may be trimmed too: drop the least job-relevant keywords or whole groups (aim for 8-15 keywords total), but never rename or add any.
- The \`summary\` may be tightened or dropped; never rewritten with new facts.
- Prefer keeping bullets that match the job description's requirements and vocabulary, and bullets that carry concrete numbers.
- Keep entries in their existing order. Aim for 2-4 bullets on recent, relevant roles and fewer on older ones; never keep more than 4 bullets in a single position.
- Keep each project's \`description\` to one line: under 110 characters, shortening its wording if needed while keeping its facts exactly.`;

export interface TrimInput {
  /** AI SDK model instance (from the registry, or a mock in tests). */
  model: LanguageModel;
  /** The current, already-tailored resume that overflows one page. */
  resume: Resume;
  source: SourceMaterial;
  /** The job description, to prioritize what to keep. Base resumes have none. */
  jobDescription?: string;
  /** Extracted JD keywords for the bullet ranking; same freshness rule as TailorInput. */
  keywords?: JobKeywords;
  /** Current page count (> 1), so the model knows how much to cut. */
  pageCount: number;
}

export function buildTrimPrompt({
  resume,
  source,
  jobDescription,
  keywords,
  pageCount,
}: Omit<TrimInput, "model">): string {
  const sections = [
    `The resume below renders to ${pageCount} pages but must fit on exactly one printed page. Remove and tighten content until it fits one page.`,
  ];
  if (jobDescription !== undefined && jobDescription.trim() !== "") {
    sections.push(`## Job description\n\n${jobDescription.trim()}`);
  }
  sections.push(`## Current resume (YAML)\n\n${stringify(resume)}`);
  sections.push(`## Source material (YAML)\n\n${stringify(source)}`);
  const ranking = buildBulletRankingSection(
    source,
    keywords,
    resumeSourceIds(resume),
  );
  if (ranking !== null) sections.push(ranking);
  return sections.join("\n\n");
}

/**
 * Trim an overflowing resume to one page via the LLM, then re-run the
 * provenance check. `meta` (group/role/job linkage and any style) is preserved
 * from the input resume, never regenerated. Like tailoring, flagged bullets
 * are returned rather than dropped — the user decides.
 */
export async function trimResumeToFit(input: TrimInput): Promise<TailorResult> {
  const result = await generateText({
    model: input.model,
    output: resumeOutput,
    system: TRIM_SYSTEM_PROMPT,
    prompt: buildTrimPrompt(input),
  });
  // Carry the original linkage/style through; a trim pass can misplace
  // bullets too, so the same placement repair applies.
  return finalize(result.output, {
    source: input.source,
    meta: input.resume.meta,
  });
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
