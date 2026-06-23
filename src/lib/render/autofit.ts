import {
  MIN_DENSITY,
  parseResume,
  setResumeDensity,
  type Resume,
} from "@/lib/schema/resume";
import {
  getDocument,
  saveDocument,
  type DocumentTarget,
} from "@/lib/storage/documents";
import type { Storage } from "@/lib/storage/types";
import { renderResume } from "./resume";

/**
 * The gentlest the auto-fit will shrink on its own. Below this, body text gets
 * too small to read comfortably; a resume that still overflows here needs the
 * LLM trim pass (which removes content) rather than more compression.
 */
export const AUTOFIT_FLOOR = 0.85;
const STEP = 0.025;

export type AutoFitResult =
  | { ok: true; text: string; density: number; pageCount: number }
  | {
      ok: false;
      /**
       * no-resume   — the document doesn't exist yet
       * invalid     — it doesn't parse / save against the schema
       * already-fits — it's already one page (nothing to do)
       * cannot-fit  — even at the floor it spills onto a second page
       */
      reason: "no-resume" | "invalid" | "already-fits" | "cannot-fit";
    };

// Densities to try, gentlest (largest) first, strictly below `current` and no
// lower than the floor. A looser density can't rescue an overflowing resume,
// so we only ever step down.
function densityCandidates(current: number): number[] {
  const out: number[] = [];
  for (let d = 1; d >= AUTOFIT_FLOOR - 1e-9; d -= STEP) {
    const density = Math.round(d * 1000) / 1000;
    if (density < current - 1e-9 && density >= MIN_DENSITY) out.push(density);
  }
  return out;
}

function renderAt(resume: Resume, density: number) {
  const styled: Resume = {
    ...resume,
    meta: { ...resume.meta, style: { ...resume.meta?.style, density } },
  };
  return renderResume(styled);
}

/**
 * Non-LLM "auto-fit": the cheap first resort when a resume runs over one page.
 * Steps `meta.style.density` down until the resume fits (or hits the floor),
 * applying the gentlest reduction that works and recording it as a revision.
 * No bullets are touched — only spacing and size — so provenance is untouched.
 */
export async function autoFitToOnePage(
  storage: Storage,
  target: DocumentTarget,
): Promise<AutoFitResult> {
  const text = await getDocument(storage, target);
  if (text === null) return { ok: false, reason: "no-resume" };
  const parsed = parseResume(text);
  if (!parsed.ok) return { ok: false, reason: "invalid" };

  const current = parsed.data.meta?.style?.density ?? 1;
  if (!renderAt(parsed.data, current).exceedsOnePage) {
    return { ok: false, reason: "already-fits" };
  }

  for (const density of densityCandidates(current)) {
    const { pageCount, exceedsOnePage } = renderAt(parsed.data, density);
    if (exceedsOnePage) continue;
    // Persist into the user's own YAML so comments and ordering survive.
    const newText = setResumeDensity(text, density);
    const saved = await saveDocument(
      storage,
      target,
      newText,
      `Auto-fit to one page (density ${density})`,
    );
    if (!saved.ok) return { ok: false, reason: "invalid" };
    return { ok: true, text: newText, density, pageCount };
  }
  return { ok: false, reason: "cannot-fit" };
}
