import { generateText, jsonSchema, Output, type LanguageModel } from "ai";
import { z } from "zod";
import type { DraftBullet } from "@/lib/schema/source-intake";
import { toWireSchema } from "./pipeline";

/**
 * M16 source intake: free-text "what did you do?" → drafted source bullets.
 * The anti-embellishment rule applies in this direction too — this is a
 * rephraser over the user's own description, not the JD-tailoring pipeline.
 * Drafts are reviewed and edited by the user before anything is saved, and
 * ids are minted at append time (lib/schema/source-intake.ts), never here.
 */
export const INTAKE_SYSTEM_PROMPT = `You turn a candidate's free-text description of something they did into bullets for their resume source material. You are a rephraser, not a writer: the description is the only record of what happened.

Produce one bullet per distinct accomplishment in the description; merge restatements of the same accomplishment into a single bullet.

Hard rules (a violation makes the output worthless):
- Use only facts present in the description. Never invent or embellish outcomes, metrics, technologies, tools, scope, team sizes, or dates. Never add, change, or round a number.
- If the description states no outcome or metric, write the bullet without one — never estimate or imply impact the description does not state.
- The target container (role, project) is context for tense and phrasing only — never copy facts from it into a bullet.
- \`skills\` tags: at most 3 per bullet, and only technologies or skills the description itself names. Correcting capitalization is fine ("kubernetes" → "Kubernetes"); inferring adjacent skills is not.

Bullet wording:
- Start each bullet with a strong action verb — past tense for a past role, present tense for a current one. Never open with "Responsible for", "Helped", "Worked on", or a first-person pronoun.
- Aim for 15-25 words per bullet: action verb + what was done + outcome (only when the description states one).
- Cut filler when rephrasing: adverbs and empty intensifiers ("successfully", "various", "highly") go first; facts never do.
- Keep the candidate's terminology for systems, teams, and technology exactly as written.`;

// Small and fully-required, so it is nowhere near the provider caps that
// constrain the resume generation schema — but it still goes over the wire
// via toWireSchema so no grammar-hostile constraint keywords leak through.
// Plain strings (no .min(1)): a whitespace-only draft or skill from a sloppy
// model is tidied away below rather than failing the whole generation.
export const intakeGenerationSchema = z.strictObject({
  bullets: z.array(
    z.strictObject({
      text: z.string(),
      skills: z.array(z.string()),
    }),
  ),
});
type IntakeGeneration = z.infer<typeof intakeGenerationSchema>;

// Exported for the regression tests (banned constraint keywords).
export const intakeWireSchema = toWireSchema(intakeGenerationSchema);

const intakeOutput = Output.object({
  schema: jsonSchema<IntakeGeneration>(intakeWireSchema, {
    validate: (value) => {
      const result = intakeGenerationSchema.safeParse(value);
      return result.success
        ? { success: true, value: result.data }
        : { success: false, error: result.error };
    },
  }),
});

/** The chosen container, reduced to what the prompt needs (tense + context). */
export interface IntakeContainerContext {
  section: "work" | "projects" | "extras";
  label: string;
  current: boolean;
}

export interface IntakeDraftInput {
  /** AI SDK model instance (from the registry, or a mock in tests). */
  model: LanguageModel;
  /** The user's free-text description of what they did. */
  description: string;
  container: IntakeContainerContext;
}

export function buildIntakePrompt({
  description,
  container,
}: Omit<IntakeDraftInput, "model">): string {
  const kind =
    container.section === "work"
      ? container.current
        ? "current work position"
        : "past work position"
      : container.section === "projects"
        ? "project"
        : "additional entry";
  return [
    `The bullets will be added under this ${kind}: ${container.label}. Use ${container.current ? "present" : "past"}-tense action verbs.`,
    `## Description\n\n${description.trim()}`,
  ].join("\n\n");
}

/**
 * Draft source bullets strictly from the description. Returns tidied drafts
 * for the review step — nothing is saved here.
 */
export async function draftSourceBullets(
  input: IntakeDraftInput,
): Promise<DraftBullet[]> {
  if (input.description.trim() === "") {
    throw new Error("Description is empty.");
  }
  const result = await generateText({
    model: input.model,
    output: intakeOutput,
    system: INTAKE_SYSTEM_PROMPT,
    prompt: buildIntakePrompt(input),
  });
  const drafts = result.output.bullets
    .map((bullet) => ({
      text: bullet.text.trim(),
      skills: bullet.skills.map((s) => s.trim()).filter((s) => s !== ""),
    }))
    .filter((bullet) => bullet.text !== "");
  if (drafts.length === 0) {
    throw new Error("The model returned no usable bullets.");
  }
  return drafts;
}
