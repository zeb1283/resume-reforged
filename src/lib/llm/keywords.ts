import { generateText, jsonSchema, Output, type LanguageModel } from "ai";
import { z } from "zod";
import type { KeywordEntry } from "@/lib/schema/keywords";
import { toWireSchema } from "./pipeline";

/**
 * M20 JD keyword extraction: one structured-output call pulls the job
 * description's own hard/soft keywords so the coverage report can show which the
 * resume matches. Matching the JD's vocabulary is the whole point of an ATS
 * report, so keywords are extracted **verbatim from the JD** — no inventions,
 * no expansions. Extraction is the only LLM step; matching is deterministic and
 * local (lib/schema/keywords.ts).
 */
export const KEYWORD_SYSTEM_PROMPT = `You extract the keywords a resume must match from a job description, for an ATS coverage report. You are an extractor, not an author.

Return two lists:
- hard: concrete, checkable requirements — technologies, tools, languages, platforms, frameworks, certifications, methodologies, and domain nouns the job description names.
- soft: behavioral and interpersonal competencies (e.g. "collaboration", "mentorship", "communication").

Each keyword is an object: { "keyword": <display form>, "variants": [<alternate forms>] }.

Hard rules for the keyword field:
- Extract the job description's own wording verbatim — matching its vocabulary is the entire point. Never invent, expand, or substitute a synonym (do not turn "K8s" into "Kubernetes", or add "Docker" because "containers" appears).
- Only include a keyword if the job description actually names it. Never infer requirements that are merely implied.
- Deduplicate case-insensitively; keep each keyword to its shortest self-contained phrase.
- Aim for at most 20 hard and at most 10 soft keywords, ordered by prominence in the job description.

Rules for the variants field (0–4 per keyword; [] when none apply):
- Variants are alternate forms of the SAME thing a resume would plausibly use: morphological forms (mentorship → mentored, mentoring), acronym ↔ spelled-out (GCP ↔ Google Cloud Platform, Google Cloud), or common renamings.
- Degree and credential requirements: when the job description names a degree ("bachelor's degree in computer science"), emit the short forms a resume would actually print as variants — e.g. "BS", "BSc", "Bachelor of Science" (and "MS"/"MSc"/"Master of Science" for master's). Keep the keyword itself verbatim from the job description.
- Never emit a related-but-different technology (Java ↛ JVM; Kubernetes ↛ EKS — EKS is a product running Kubernetes, and claiming one from the other is exactly the inference to avoid). Never emit a broader or looser synonym (communication ↛ teamwork). When unsure, emit no variant.
- Do not emit punctuation-only variants (Node.js / NodeJS) — those are already matched automatically; keep the list short.`;

// Small and fully-required, so nowhere near the provider caps that constrain
// the resume generation schema — but it still goes over the wire via
// toWireSchema so no grammar-hostile constraint keywords leak through. Plain
// strings (no .min(1)): a whitespace-only keyword or variant from a sloppy model
// is tidied away below rather than failing the whole generation (intake gotcha).
const keywordEntryGenerationSchema = z.strictObject({
  keyword: z.string(),
  variants: z.array(z.string()),
});
export const keywordGenerationSchema = z.strictObject({
  hard: z.array(keywordEntryGenerationSchema),
  soft: z.array(keywordEntryGenerationSchema),
});
type KeywordGeneration = z.infer<typeof keywordGenerationSchema>;

// Exported for the regression tests (banned constraint keywords).
export const keywordWireSchema = toWireSchema(keywordGenerationSchema);

const keywordOutput = Output.object({
  schema: jsonSchema<KeywordGeneration>(keywordWireSchema, {
    validate: (value) => {
      const result = keywordGenerationSchema.safeParse(value);
      return result.success
        ? { success: true, value: result.data }
        : { success: false, error: result.error };
    },
  }),
});

export function buildKeywordPrompt(jobDescription: string): string {
  return `## Job description\n\n${jobDescription.trim()}`;
}

// Trim, drop empties, case-insensitive dedupe — exactly like draftSourceBullets.
// Per entry: trim the keyword + variants, drop empty variants, drop entries with
// an empty keyword, and dedupe variants case-insensitively against the keyword
// and each other.
function tidy(entries: KeywordEntry[]): KeywordEntry[] {
  const seenKeywords = new Set<string>();
  const result: KeywordEntry[] = [];
  for (const raw of entries) {
    const keyword = raw.keyword.trim();
    if (keyword === "") continue;
    const keywordKey = keyword.toLowerCase();
    if (seenKeywords.has(keywordKey)) continue;
    seenKeywords.add(keywordKey);

    const seenVariants = new Set<string>([keywordKey]);
    const variants: string[] = [];
    for (const rawVariant of raw.variants) {
      const variant = rawVariant.trim();
      if (variant === "") continue;
      const variantKey = variant.toLowerCase();
      if (seenVariants.has(variantKey)) continue;
      seenVariants.add(variantKey);
      variants.push(variant);
    }
    result.push({ keyword, variants });
  }
  return result;
}

/**
 * Extract hard/soft keyword entries verbatim from the job description. Returns
 * tidied lists; nothing is saved here (the server action persists keywords.json).
 */
export async function extractJobKeywords(input: {
  model: LanguageModel;
  jobDescription: string;
}): Promise<{ hard: KeywordEntry[]; soft: KeywordEntry[] }> {
  if (input.jobDescription.trim() === "") {
    throw new Error("Job description is empty.");
  }
  const result = await generateText({
    model: input.model,
    output: keywordOutput,
    system: KEYWORD_SYSTEM_PROMPT,
    prompt: buildKeywordPrompt(input.jobDescription),
  });
  const hard = tidy(result.output.hard);
  const soft = tidy(result.output.soft);
  if (hard.length === 0 && soft.length === 0) {
    throw new Error("The model returned no keywords.");
  }
  return { hard, soft };
}
