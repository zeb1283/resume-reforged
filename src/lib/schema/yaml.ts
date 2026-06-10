import { Document, isNode, parseDocument } from "yaml";
import type { z } from "zod";

export interface YamlIssue {
  message: string;
  /** Path into the parsed document for schema issues; absent for syntax errors. */
  path?: (string | number)[];
  /** Character offset range [start, end) in the source text, when locatable. */
  range?: [number, number];
}

export type YamlParseResult<T> =
  | { ok: true; data: T; doc: Document }
  | { ok: false; data?: undefined; issues: YamlIssue[]; doc: Document };

/**
 * Parse YAML in document mode (comments/ordering survive for round-tripping)
 * and validate against a Zod schema. Syntax errors and schema issues are
 * returned uniformly with character offsets into the original text.
 */
export function parseYaml<S extends z.ZodType>(
  text: string,
  schema: S,
): YamlParseResult<z.output<S>> {
  const doc = parseDocument(text, { prettyErrors: false });
  if (doc.errors.length > 0) {
    return {
      ok: false,
      doc,
      issues: doc.errors.map((error) => ({
        message: error.message,
        range: [error.pos[0], error.pos[1]],
      })),
    };
  }

  const result = schema.safeParse(doc.toJS());
  if (!result.success) {
    return {
      ok: false,
      doc,
      issues: result.error.issues.map((issue) => {
        const path = issue.path.filter(
          (key): key is string | number => typeof key !== "symbol",
        );
        return { message: issue.message, path, range: rangeForPath(doc, path) };
      }),
    };
  }

  return { ok: true, data: result.data, doc };
}

/**
 * Character offset range of the node at `path`, falling back to the nearest
 * existing ancestor (e.g. a missing required key points at its parent map).
 */
export function rangeForPath(
  doc: Document,
  path: (string | number)[],
): [number, number] | undefined {
  for (let length = path.length; length >= 0; length--) {
    const node =
      length === 0 ? doc.contents : doc.getIn(path.slice(0, length), true);
    if (isNode(node) && node.range) {
      return [node.range[0], node.range[1]];
    }
  }
  return undefined;
}
