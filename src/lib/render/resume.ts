import { readFileSync } from "node:fs";
import path from "node:path";

import type { Resume } from "@/lib/schema/resume";
import { compileTypst } from "./typst";

const TEMPLATE_PATH = path.join(
  process.cwd(),
  "src",
  "lib",
  "render",
  "template.typ",
);

export interface ResumeRenderResult {
  pdf: Buffer;
  pageCount: number;
  /** Structured one-page warning: the product requires a one-page resume. */
  exceedsOnePage: boolean;
  /** Non-fatal compiler diagnostics — surface these in the UI. */
  warnings: string[];
}

/**
 * Renders a validated resume to PDF. The resume is serialized to JSON and
 * injected via `sys.inputs` — user text never becomes Typst source.
 */
export function renderResume(resume: Resume): ResumeRenderResult {
  const template = readFileSync(TEMPLATE_PATH, "utf8");
  const { pdf, pageCount, warnings } = compileTypst(template, {
    inputs: { resume: JSON.stringify(resume) },
  });
  return { pdf, pageCount, warnings, exceedsOnePage: pageCount > 1 };
}
