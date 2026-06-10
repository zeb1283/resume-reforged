import { describe, expect, it } from "vitest";

import { BUNDLED_FONTS } from "./fonts";
import { compileTypst, TypstCompileError } from "./typst";

const ONE_PAGE = `
#set text(font: "${BUNDLED_FONTS.sans}")
= Hello
World, in a bundled font.
`;

const THREE_PAGES = `
#set text(font: "${BUNDLED_FONTS.serif}")
Page one
#pagebreak()
Page two
#pagebreak()
Page three
`;

describe("compileTypst", () => {
  it("compiles a trivial document to a valid PDF", () => {
    const { pdf, pageCount } = compileTypst(ONE_PAGE);
    expect(pdf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pageCount).toBe(1);
  });

  it("reports the page count of multi-page documents", () => {
    const { pageCount } = compileTypst(THREE_PAGES);
    expect(pageCount).toBe(3);
  });

  it("embeds the bundled fonts in the PDF", () => {
    const { pdf } = compileTypst(`
#set text(font: "${BUNDLED_FONTS.sans}")
Sans body.
#text(font: "${BUNDLED_FONTS.serif}")[Serif span.]
`);
    // PDF font descriptors name embedded fonts in PostScript form.
    const bytes = pdf.toString("latin1");
    expect(bytes).toContain("SourceSans3");
    expect(bytes).toContain("SourceSerif4");
  });

  it("throws a structured error with diagnostics on bad source", () => {
    let caught: unknown;
    try {
      compileTypst("#set text(font: )");
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(TypstCompileError);
    const err = caught as TypstCompileError;
    expect(err.message).toMatch(/Typst compilation failed/);
    expect(err.diagnostics.length).toBeGreaterThan(0);
  });

  it("does not resolve system fonts, only bundled ones", () => {
    // Unknown fonts are a compile *warning*, not an error. A font that
    // exists only outside the bundled dir must stay unresolved.
    const { pdf, warnings } = compileTypst(`
#set text(font: "Arial", fallback: false)
Should not resolve.
`);
    expect(warnings).toContain("unknown font family: arial");
    expect(pdf.toString("latin1")).not.toContain("Arial");
  });
});
