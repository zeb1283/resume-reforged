import { describe, expect, it } from "vitest";
import { pdfDownloadName } from "./utils";

describe("pdfDownloadName", () => {
  it("joins parts with a dash and appends .pdf", () => {
    expect(pdfDownloadName("Acme Corp", "Platform Engineer")).toBe(
      "Acme Corp-Platform Engineer.pdf",
    );
  });

  it("replaces path separators and forbidden filename characters", () => {
    expect(pdfDownloadName('A/B\\C:D*E?F"G<H>I|J', "x")).toBe(
      "A-B-C-D-E-F-G-H-I-J-x.pdf",
    );
  });
});
