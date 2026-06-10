import { NodeCompiler } from "@myriaddreamin/typst-ts-node-compiler";

import { FONT_DIR } from "./fonts";

export interface CompileResult {
  pdf: Buffer;
  pageCount: number;
  /** Non-fatal compiler diagnostics, e.g. "unknown font family: arial". */
  warnings: string[];
}

export class TypstCompileError extends Error {
  constructor(
    message: string,
    public readonly diagnostics: unknown[],
  ) {
    super(message);
    this.name = "TypstCompileError";
  }
}

// Cached on globalThis so Next dev hot reloads reuse the native compiler.
const globalCache = globalThis as unknown as {
  __resumeReforgedTypst?: NodeCompiler;
};

function getCompiler(): NodeCompiler {
  globalCache.__resumeReforgedTypst ??= NodeCompiler.create({
    fontArgs: [{ fontPaths: [FONT_DIR] }],
  });
  return globalCache.__resumeReforgedTypst;
}

export interface CompileOptions {
  /** String key-value pairs exposed to the document via `sys.inputs`. */
  inputs?: Record<string, string>;
}

/** Compiles Typst source to a PDF using only the bundled fonts. */
export function compileTypst(
  source: string,
  options: CompileOptions = {},
): CompileResult {
  const compiler = getCompiler();
  try {
    const compiled = compiler.compile({
      mainFileContent: source,
      inputs: options.inputs,
    });
    const doc = compiled.result;
    if (doc === null) {
      const diagnostics = compiled.takeDiagnostics()?.shortDiagnostics ?? [];
      const summary = diagnostics
        .map((d) => (d as { message?: string }).message)
        .filter(Boolean)
        .join("; ");
      throw new TypstCompileError(
        `Typst compilation failed${summary ? `: ${summary}` : ""}`,
        diagnostics,
      );
    }
    const warnings = (compiled.takeWarnings()?.shortDiagnostics ?? [])
      .map((d) => (d as { message?: string }).message)
      .filter((m): m is string => Boolean(m));
    return { pdf: compiler.pdf(doc), pageCount: doc.numOfPages, warnings };
  } finally {
    // Recommended for non-watch use: drop memoized results so repeated
    // compiles of differing documents don't grow memory unboundedly.
    compiler.evictCache(10);
  }
}
