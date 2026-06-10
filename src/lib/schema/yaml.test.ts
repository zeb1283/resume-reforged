import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseYaml, rangeForPath } from "./yaml";
import { parseDocument } from "yaml";

const schema = z.strictObject({
  name: z.string(),
  items: z.array(z.strictObject({ id: z.string() })).default([]),
});

describe("parseYaml", () => {
  it("returns typed data with defaults applied for a valid document", () => {
    const result = parseYaml("name: hello\n", schema);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data).toEqual({ name: "hello", items: [] });
    }
  });

  it("reports syntax errors with a character range", () => {
    const text = "name: [unclosed\n";
    const result = parseYaml(text, schema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.length).toBeGreaterThan(0);
      const [issue] = result.issues;
      expect(issue.path).toBeUndefined();
      expect(issue.range).toBeDefined();
      expect(issue.range![0]).toBeGreaterThanOrEqual(0);
      // Unclosed-collection errors point at end-of-input, so <= length.
      expect(issue.range![0]).toBeLessThanOrEqual(text.length);
    }
  });

  it("maps schema issues to the offending node's range", () => {
    const text = "name: hello\nitems:\n  - id: 42\n";
    const result = parseYaml(text, schema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const [issue] = result.issues;
      expect(issue.path).toEqual(["items", 0, "id"]);
      const [start, end] = issue.range!;
      expect(text.slice(start, end)).toBe("42");
    }
  });

  it("falls back to the parent node's range for missing keys", () => {
    const text = "items: []\n";
    const result = parseYaml(text, schema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      const missingName = result.issues.find(
        (issue) => issue.path?.[0] === "name",
      );
      expect(missingName).toBeDefined();
      // Path doesn't exist in the document, so the range covers the root map.
      expect(missingName!.range).toEqual([0, text.length]);
    }
  });

  it("rejects unknown keys via strict schemas", () => {
    const result = parseYaml("name: hello\nbogus: true\n", schema);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues[0].message).toMatch(/bogus/);
    }
  });

  it("rejects an empty document instead of crashing", () => {
    const result = parseYaml("", schema);
    expect(result.ok).toBe(false);
  });

  it("rejects documents with duplicate keys as a syntax error", () => {
    const result = parseYaml("name: a\nname: b\n", schema);
    expect(result.ok).toBe(false);
  });

  it("preserves comments in the returned document for round-tripping", () => {
    const text = "# keep me\nname: hello\n";
    const result = parseYaml(text, schema);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(String(result.doc)).toContain("# keep me");
    }
  });
});

describe("rangeForPath", () => {
  it("returns undefined for an empty document", () => {
    expect(rangeForPath(parseDocument(""), ["a", "b"])).toBeUndefined();
  });
});
