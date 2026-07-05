import { describe, expect, it } from "vitest";
import { parseDocument } from "yaml";
import { emptyEntry } from "./discovery";
import { resumeSchema } from "./resume";
import { sourceMaterialSchema } from "./source";
import { applyFormEdit } from "./form-edit";

// A hand-authored document with comments and deliberate key ordering — every
// edit must leave the untouched parts byte-recognizable (comments intact).
const SAMPLE = `# my source material
basics:
  name: Ada Lovelace # the analyst
  links: []
work:
  - org: Acme
    positions:
      - role: Engineer
        start: "2020"
        bullets:
          - id: built-a-thing
            text: Built a thing
            skills: [Go, SQL]
          - id: shipped-it
            text: Shipped it
`;

describe("applyFormEdit", () => {
  it("sets a scalar and preserves comments elsewhere", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "set",
      path: ["basics", "name"],
      value: "Grace Hopper",
    });
    expect(out).toContain("# my source material");
    expect(out).toContain("Grace Hopper");
    expect(out).not.toContain("Ada Lovelace");
  });

  it("quotes numeric-looking strings so they stay strings", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "set",
      path: ["work", 0, "positions", 0, "end"],
      value: "2023",
    });
    const end = parseDocument(out).getIn([
      "work",
      0,
      "positions",
      0,
      "end",
    ]);
    expect(end).toBe("2023");
    expect(typeof end).toBe("string");
  });

  it("creates intermediate maps on set", () => {
    const out = applyFormEdit("basics:\n  name: A\n", {
      op: "set",
      path: ["meta", "style", "density"],
      value: 0.9,
    });
    expect(parseDocument(out).getIn(["meta", "style", "density"])).toBe(0.9);
  });

  it("unsets an optional key and tolerates absent keys", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "unset",
      path: ["work", 0, "positions", 0, "start"],
    });
    expect(out).not.toContain("2020");
    // unset of a key that isn't there is a no-op, not a crash
    expect(applyFormEdit(out, { op: "unset", path: ["summary"] })).toBe(out);
  });

  it("appends to an existing list", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "insert",
      path: ["work", 0, "positions", 0, "bullets"],
      value: { id: "new-bullet", text: "" },
    });
    const bullets = parseDocument(out).getIn(
      ["work", 0, "positions", 0, "bullets"],
      true,
    );
    expect(String(out)).toContain("new-bullet");
    expect((bullets as { items: unknown[] }).items).toHaveLength(3);
  });

  it("materializes a missing list before appending", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "insert",
      path: ["projects"],
      value: { name: "Engine" },
    });
    const doc = parseDocument(out);
    expect(doc.getIn(["projects", 0, "name"])).toBe("Engine");
    // the rest of the document is untouched
    expect(out).toContain("# my source material");
  });

  it("removes a list item", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "remove",
      path: ["work", 0, "positions", 0, "bullets", 0],
    });
    expect(out).not.toContain("built-a-thing");
    expect(out).toContain("shipped-it");
  });

  it("moves a list item and keeps its content intact", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "move",
      path: ["work", 0, "positions", 0, "bullets"],
      from: 1,
      to: 0,
    });
    const doc = parseDocument(out);
    expect(doc.getIn(["work", 0, "positions", 0, "bullets", 0, "id"])).toBe(
      "shipped-it",
    );
    expect(doc.getIn(["work", 0, "positions", 0, "bullets", 1, "id"])).toBe(
      "built-a-thing",
    );
    // flow style on the moved sibling's skills survives
    expect(out).toMatch(/skills: \[\s*Go, SQL\s*\]/);
  });

  it("ignores out-of-range moves", () => {
    const out = applyFormEdit(SAMPLE, {
      op: "move",
      path: ["work", 0, "positions", 0, "bullets"],
      from: 1,
      to: 5,
    });
    expect(parseDocument(out).getIn(["work", 0, "positions", 0, "bullets", 1, "id"])).toBe(
      "shipped-it",
    );
  });
});

describe("emptyEntry", () => {
  it("builds a work entry with one nested blank position", () => {
    expect(emptyEntry(sourceMaterialSchema, ["work"])).toEqual({
      org: "",
      positions: [{ role: "", start: "" }],
    });
  });

  it("builds scalar-list and link skeletons", () => {
    expect(emptyEntry(sourceMaterialSchema, ["skills"])).toEqual({
      name: "",
      keywords: [""],
    });
    expect(emptyEntry(sourceMaterialSchema, ["basics", "links"])).toEqual({
      label: "",
      url: "",
    });
    expect(emptyEntry(sourceMaterialSchema, ["education"])).toEqual({
      school: "",
    });
  });

  it("distinguishes source bullets (id) from resume bullets (no id)", () => {
    expect(
      emptyEntry(sourceMaterialSchema, ["work", 0, "positions", 0, "bullets"]),
    ).toEqual({ id: "", text: "" });
    expect(
      emptyEntry(resumeSchema, ["work", 0, "positions", 0, "bullets"]),
    ).toEqual({ text: "" });
  });

  it("returns null off object lists", () => {
    expect(emptyEntry(sourceMaterialSchema, ["basics"])).toBeNull();
    expect(emptyEntry(sourceMaterialSchema, ["summary"])).toBeNull();
    expect(emptyEntry(sourceMaterialSchema, ["nope"])).toBeNull();
  });
});
