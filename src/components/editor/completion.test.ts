import {
  CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { resumeSchema } from "@/lib/schema/resume";
import { sourceMaterialSchema } from "@/lib/schema/source";
import { yamlSchemaCompletion } from "./completion";

/** Run the completion source on `doc`, with the cursor at the `|` marker. */
function complete(
  doc: string,
  opts: { schema?: z.ZodType; explicit?: boolean } = {},
): CompletionResult | null {
  const pos = doc.indexOf("|");
  if (pos < 0) throw new Error("doc needs a | cursor marker");
  const text = doc.slice(0, pos) + doc.slice(pos + 1);
  const state = EditorState.create({ doc: text });
  const context = new CompletionContext(state, pos, opts.explicit ?? true);
  const source = yamlSchemaCompletion(() => opts.schema ?? resumeSchema);
  return source(context) as CompletionResult | null;
}

const labels = (result: CompletionResult | null) =>
  (result?.options ?? []).map((option) => option.label);

describe("yamlSchemaCompletion", () => {
  it("suggests top-level keys in an empty document", () => {
    const result = complete("|");
    expect(labels(result)).toContain("basics");
    expect(labels(result)).toContain("work");
  });

  it("suggests source-schema keys when given the source schema", () => {
    const result = complete("|", { schema: sourceMaterialSchema });
    expect(labels(result)).toContain("extras");
    expect(labels(result)).not.toContain("meta");
  });

  it("offers priority and topic on a source bullet", () => {
    const result = complete(
      "projects:\n  - name: S\n    bullets:\n      - id: p-1\n        text: Built\n        |",
      { schema: sourceMaterialSchema },
    );
    expect(labels(result)).toEqual(
      expect.arrayContaining(["priority", "topic"]),
    );
  });

  it("completes a half-typed nested key and excludes present siblings", () => {
    const result = complete("basics:\n  name: Zeb\n  e|");
    expect(labels(result)).toContain("email");
    expect(labels(result)).not.toContain("name");
    expect(result?.from).toBe("basics:\n  name: Zeb\n  ".length);
  });

  it("excludes existing top-level keys", () => {
    const result = complete("basics:\n  name: Zeb\nwork: []\n|");
    expect(labels(result)).toContain("education");
    expect(labels(result)).not.toContain("basics");
    expect(labels(result)).not.toContain("work");
  });

  it("suggests keys on a fresh indented line under an empty key", () => {
    const result = complete("meta:\n  style:\n    |");
    expect(labels(result)).toEqual(["density"]);
  });

  it("offers element keys and an entry snippet after '- '", () => {
    const result = complete("work:\n  - |");
    expect(labels(result)).toEqual(
      expect.arrayContaining(["org", "location", "positions", "entry"]),
    );
  });

  it("offers a '- entry' snippet on a fresh line under a list key", () => {
    const result = complete("work:\n  |");
    expect(labels(result)).toEqual(["- entry"]);
  });

  it("offers the '- entry' snippet when a lone dash is typed", () => {
    const result = complete("work:\n  -|", { explicit: false });
    expect(labels(result)).toEqual(["- entry"]);
    // Applying replaces the typed dash: completion starts at the dash.
    expect(result?.from).toBe("work:\n  ".length);
  });

  it("completes keys of deeply nested sequence items", () => {
    const result = complete(
      "work:\n  - org: Acme\n    positions:\n      - role: Dev\n        |",
    );
    expect(labels(result)).toEqual(
      expect.arrayContaining(["start", "end", "bullets"]),
    );
    expect(labels(result)).not.toContain("role");
    expect(labels(result)).not.toContain("org");
  });

  it("stays silent in value positions on the key's own line", () => {
    expect(complete("basics:\n  name: |")).toBeNull();
  });

  it("stays silent under a filled scalar (plain-scalar continuation)", () => {
    expect(complete("summary: seasoned engineer\n  |")).toBeNull();
  });

  it("stays silent in comments and flow collections", () => {
    expect(complete("# a co|mment")).toBeNull();
    expect(complete("basics:\n  links: [|]")).toBeNull();
  });

  it("stays silent for implicit completion with nothing typed", () => {
    expect(complete("meta:\n  |", { explicit: false })).toBeNull();
  });

  it("marks required keys and boosts them above optional ones", () => {
    const result = complete("work:\n  - o|");
    const org = result?.options.find((option) => option.label === "org");
    const location = result?.options.find(
      (option) => option.label === "location",
    );
    expect(org?.detail).toBe("string");
    expect(location?.detail).toBe("string?");
    expect(org?.boost ?? 0).toBeGreaterThan(location?.boost ?? 0);
  });
});
