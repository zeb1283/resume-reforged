import { describe, expect, it } from "vitest";
import {
  entrySkeleton,
  keysAtPath,
  schemaAtPath,
  type SchemaKeyInfo,
} from "./discovery";
import { resumeSchema } from "./resume";
import { sourceMaterialSchema } from "./source";

const byKey = (infos: SchemaKeyInfo[] | null) =>
  Object.fromEntries((infos ?? []).map((info) => [info.key, info]));

describe("keysAtPath", () => {
  it("lists top-level resume keys with required flags and kinds", () => {
    const keys = byKey(keysAtPath(resumeSchema, []));
    expect(Object.keys(keys)).toEqual([
      "meta",
      "basics",
      "summary",
      "education",
      "work",
      "projects",
      "skills",
      "extras",
    ]);
    expect(keys.basics).toMatchObject({ required: true, kind: "object" });
    expect(keys.summary).toMatchObject({
      required: false,
      kind: "scalar",
      detail: "string",
    });
    expect(keys.work).toMatchObject({
      required: false, // .default([]) counts as not required to type
      kind: "objectList",
      detail: "list",
    });
  });

  it("resolves through arrays (any index) and default wrappers", () => {
    const keys = byKey(keysAtPath(resumeSchema, ["work", 3]));
    expect(keys.org).toMatchObject({ required: true, kind: "scalar" });
    expect(keys.location).toMatchObject({ required: false });
    expect(keys.positions).toMatchObject({ required: true, kind: "objectList" });
  });

  it("resolves nested object paths", () => {
    const keys = byKey(keysAtPath(resumeSchema, ["meta", "style"]));
    expect(Object.keys(keys)).toEqual(["density"]);
    expect(keys.density).toMatchObject({ required: false, detail: "number" });
  });

  it("distinguishes scalar lists from object lists", () => {
    const keys = byKey(keysAtPath(resumeSchema, ["education", 0]));
    expect(keys.honors).toMatchObject({ kind: "scalarList" });
    const skillKeys = byKey(keysAtPath(resumeSchema, ["skills", 0]));
    expect(skillKeys.keywords).toMatchObject({
      kind: "scalarList",
      required: true, // min(1), no default
    });
  });

  it("works on the superRefined source schema", () => {
    const keys = byKey(keysAtPath(sourceMaterialSchema, []));
    expect(Object.keys(keys)).toContain("extras");
    const bulletKeys = byKey(
      keysAtPath(sourceMaterialSchema, ["work", 0, "positions", 0, "bullets", 0]),
    );
    expect(Object.keys(bulletKeys)).toEqual([
      "id",
      "text",
      "skills",
      "priority",
      "topic",
    ]);
    expect(bulletKeys.id.required).toBe(true);
  });

  it("returns null for scalar, array, and unknown paths", () => {
    expect(keysAtPath(resumeSchema, ["summary"])).toBeNull();
    expect(keysAtPath(resumeSchema, ["work"])).toBeNull();
    expect(keysAtPath(resumeSchema, ["nope"])).toBeNull();
    expect(keysAtPath(resumeSchema, ["basics", "name", "deeper"])).toBeNull();
  });
});

describe("schemaAtPath", () => {
  it("returns null when indexing a non-array with a number", () => {
    expect(schemaAtPath(resumeSchema, ["basics", 0])).toBeNull();
  });
});

describe("entrySkeleton", () => {
  it("builds a recursive required-field skeleton for work entries", () => {
    expect(entrySkeleton(resumeSchema, ["work"])).toEqual([
      "org: ${org}",
      "positions:",
      "\t- role: ${role}",
      "\t\tstart: ${start}",
    ]);
  });

  it("includes required scalar lists as one placeholder item", () => {
    expect(entrySkeleton(resumeSchema, ["skills"])).toEqual([
      "name: ${name}",
      "keywords:",
      "\t- ${keywords}",
    ]);
  });

  it("builds bullet skeletons for the source schema", () => {
    expect(
      entrySkeleton(sourceMaterialSchema, ["work", 0, "positions", 0, "bullets"]),
    ).toEqual(["id: ${id}", "text: ${text}"]);
  });

  it("returns null off object lists", () => {
    expect(entrySkeleton(resumeSchema, [])).toBeNull();
    expect(entrySkeleton(resumeSchema, ["summary"])).toBeNull();
    expect(entrySkeleton(resumeSchema, ["education", 0, "honors"])).toBeNull();
  });
});
