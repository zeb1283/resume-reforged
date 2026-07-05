import type { z } from "zod";

// Zod-schema introspection for editor autocomplete (M12) and the structured
// form editor (M17). Everything here is derived from the same schemas that
// drive validation, so suggestions can never drift from what parseYaml
// accepts. Pure and client-safe.

/** Shape category of a key's value, used to pick an insertion template. */
export type SchemaKeyKind = "scalar" | "object" | "objectList" | "scalarList";

export interface SchemaKeyInfo {
  key: string;
  /** False when the schema marks the key optional or gives it a default. */
  required: boolean;
  kind: SchemaKeyKind;
  /** Short type hint for the completion list, e.g. "string", "list". */
  detail: string;
}

// Minimal structural view of Zod 4's `def`. Only the wrapper/container types
// our schemas use are modeled; anything unrecognized is treated as a scalar.
interface AnyDef {
  type: string;
  shape?: Record<string, z.ZodType>;
  element?: z.ZodType;
  innerType?: z.ZodType;
}

function defOf(schema: z.ZodType): AnyDef {
  return (schema as unknown as { def: AnyDef }).def;
}

const WRAPPERS = new Set(["optional", "default", "prefault", "nullable", "readonly"]);
// Wrappers that make a key not required to type: optional, or filled in by Zod.
const OPTIONAL_WRAPPERS = new Set(["optional", "default", "prefault"]);

/** Strip optional/default/nullable/readonly wrappers down to the base type. */
function unwrap(schema: z.ZodType): z.ZodType {
  let current = schema;
  for (let i = 0; i < 10; i++) {
    const def = defOf(current);
    if (!WRAPPERS.has(def.type) || !def.innerType) return current;
    current = def.innerType;
  }
  return current;
}

function isRequired(schema: z.ZodType): boolean {
  let current = schema;
  for (let i = 0; i < 10; i++) {
    const def = defOf(current);
    if (OPTIONAL_WRAPPERS.has(def.type)) return false;
    if (!WRAPPERS.has(def.type) || !def.innerType) return true;
    current = def.innerType;
  }
  return true;
}

/**
 * Schema of the node at `path` (unwrapped), where string segments index into
 * object shapes and numeric segments into array elements. Null when the path
 * doesn't exist in the schema.
 */
export function schemaAtPath(
  root: z.ZodType,
  path: (string | number)[],
): z.ZodType | null {
  let current = unwrap(root);
  for (const segment of path) {
    const def = defOf(current);
    let next: z.ZodType | undefined;
    if (typeof segment === "number") {
      if (def.type !== "array") return null;
      next = def.element;
    } else {
      if (def.type !== "object") return null;
      next = def.shape?.[segment];
    }
    if (!next) return null;
    current = unwrap(next);
  }
  return current;
}

function kindOf(schema: z.ZodType): SchemaKeyKind {
  const def = defOf(schema);
  if (def.type === "object") return "object";
  if (def.type === "array" && def.element) {
    return defOf(unwrap(def.element)).type === "object" ? "objectList" : "scalarList";
  }
  return "scalar";
}

function detailOf(kind: SchemaKeyKind, unwrapped: z.ZodType): string {
  switch (kind) {
    case "object":
      return "object";
    case "objectList":
    case "scalarList":
      return "list";
    default:
      return defOf(unwrapped).type;
  }
}

/**
 * Keys valid on the object at `path`, or null when the path doesn't resolve
 * to an object (scalar/array position — nothing to suggest).
 */
export function keysAtPath(
  root: z.ZodType,
  path: (string | number)[],
): SchemaKeyInfo[] | null {
  const target = schemaAtPath(root, path);
  if (!target) return null;
  const shape = defOf(target).shape;
  if (!shape) return null;
  return Object.entries(shape).map(([key, value]) => {
    const unwrapped = unwrap(value);
    const kind = kindOf(unwrapped);
    return { key, required: isRequired(value), kind, detail: detailOf(kind, unwrapped) };
  });
}

const MAX_SKELETON_DEPTH = 4;

/**
 * Snippet lines for one new entry of the object list at `path`: the element's
 * required keys, recursively, with `${field}` placeholders. Indentation is
 * one leading tab per level — the CodeMirror snippet inserter turns each
 * leading tab into an indent unit relative to the insertion line. The first
 * line carries no `- ` marker; the caller decides whether one is needed.
 * Null when `path` isn't a list of objects.
 */
export function entrySkeleton(
  root: z.ZodType,
  path: (string | number)[],
): string[] | null {
  const target = schemaAtPath(root, path);
  if (!target || kindOf(target) !== "objectList") return null;
  const lines = requiredLines(unwrap(defOf(target).element!), 0);
  return lines.length > 0 ? lines : null;
}

/**
 * A blank JS value for one new entry of the object list at `path`: required
 * keys only, recursively, with "" for strings (0 for numbers), [""] for
 * required scalar lists, and one nested blank entry for required object
 * lists. The form editor inserts this and lets validation prompt the user to
 * fill it in. Null when `path` isn't a list of objects.
 */
export function emptyEntry(
  root: z.ZodType,
  path: (string | number)[],
): Record<string, unknown> | null {
  const target = schemaAtPath(root, path);
  if (!target || kindOf(target) !== "objectList") return null;
  return emptyObject(unwrap(defOf(target).element!), 0);
}

function emptyObject(
  objectSchema: z.ZodType,
  depth: number,
): Record<string, unknown> {
  const value: Record<string, unknown> = {};
  if (depth >= MAX_SKELETON_DEPTH) return value;
  const shape = defOf(objectSchema).shape;
  if (!shape) return value;
  for (const [key, field] of Object.entries(shape)) {
    if (!isRequired(field)) continue;
    const unwrapped = unwrap(field);
    const kind = kindOf(unwrapped);
    if (kind === "object") {
      value[key] = emptyObject(unwrapped, depth + 1);
    } else if (kind === "objectList") {
      value[key] = [emptyObject(unwrap(defOf(unwrapped).element!), depth + 1)];
    } else if (kind === "scalarList") {
      value[key] = [""];
    } else {
      value[key] = defOf(unwrapped).type === "number" ? 0 : "";
    }
  }
  return value;
}

function requiredLines(objectSchema: z.ZodType, depth: number): string[] {
  if (depth >= MAX_SKELETON_DEPTH) return [];
  const shape = defOf(objectSchema).shape;
  if (!shape) return [];
  const lines: string[] = [];
  for (const [key, value] of Object.entries(shape)) {
    if (!isRequired(value)) continue;
    const unwrapped = unwrap(value);
    const kind = kindOf(unwrapped);
    if (kind === "object") {
      lines.push(`${key}:`);
      for (const line of requiredLines(unwrapped, depth + 1)) {
        lines.push(`\t${line}`);
      }
    } else if (kind === "objectList") {
      const element = unwrap(defOf(unwrapped).element!);
      lines.push(`${key}:`);
      requiredLines(element, depth + 1).forEach((line, index) => {
        lines.push(index === 0 ? `\t- ${line}` : `\t\t${line}`);
      });
    } else if (kind === "scalarList") {
      lines.push(`${key}:`);
      lines.push(`\t- \${${key}}`);
    } else {
      lines.push(`${key}: \${${key}}`);
    }
  }
  return lines;
}
