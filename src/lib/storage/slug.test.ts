import { describe, expect, it } from "vitest";
import { slugify, uniqueSlug } from "./slug";

describe("slugify", () => {
  it("lowercases and hyphenates", () => {
    expect(slugify("Platform Engineer")).toBe("platform-engineer");
    expect(slugify("Acme Corp SRE")).toBe("acme-corp-sre");
  });

  it("collapses runs of separators and trims edge hyphens", () => {
    expect(slugify("  Acme -- Corp! (SRE)  ")).toBe("acme-corp-sre");
  });

  it("strips accents to their base letters", () => {
    expect(slugify("Café Müller")).toBe("cafe-muller");
  });

  it("returns empty for names with no letters or numbers", () => {
    expect(slugify("???")).toBe("");
  });
});

describe("uniqueSlug", () => {
  it("returns the base when free", () => {
    expect(uniqueSlug("acme", new Set())).toBe("acme");
  });

  it("suffixes -2, -3, … on collisions", () => {
    expect(uniqueSlug("acme", new Set(["acme"]))).toBe("acme-2");
    expect(uniqueSlug("acme", new Set(["acme", "acme-2"]))).toBe("acme-3");
  });
});
