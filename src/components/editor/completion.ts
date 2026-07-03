import {
  snippetCompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
  type CompletionSource,
} from "@codemirror/autocomplete";
import { yamlLanguage } from "@codemirror/lang-yaml";
import type { SyntaxNode } from "@lezer/common";
import type { z } from "zod";
import {
  entrySkeleton,
  keysAtPath,
  type SchemaKeyInfo,
} from "@/lib/schema/discovery";

// Schema-aware YAML autocomplete (M12). The cursor's YAML path is computed by
// inserting a probe token at the cursor and re-parsing with the same lezer
// grammar the editor uses — the probe makes blank lines, fresh `- ` items and
// half-typed keys parse as concrete nodes, so one classification covers them
// all. Documents are a few KB, so the re-parse per completion query is cheap.

const PROBE = "zqzqzq";

/**
 * Completion source for a YAML document validated by `getSchema()`. Suggests
 * valid keys at the cursor's path (skipping keys already present) and
 * required-field snippets for new list entries. Takes a getter so the editor
 * can hand it its live props ref.
 */
export function yamlSchemaCompletion(
  getSchema: () => z.ZodType,
): CompletionSource {
  return (context: CompletionContext): CompletionResult | null => {
    const word = context.matchBefore(/[\w-]*/);
    if (!word || (word.text === "" && !context.explicit)) return null;

    const schema = getSchema();
    const pos = context.pos;
    const text = context.state.doc.toString();
    const probed = text.slice(0, pos) + PROBE + text.slice(pos);
    const tree = yamlLanguage.parser.parse(probed);
    const leaf = tree.resolveInner(pos, 1);

    // No suggestions inside comments, strings, block scalars or flow
    // collections — only block-style key positions are supported.
    if (
      leaf.name === "Comment" ||
      leaf.name === "QuotedLiteral" ||
      leaf.name === "BlockLiteralContent"
    ) {
      return null;
    }
    for (let node: SyntaxNode | null = leaf; node; node = node.parent) {
      if (node.name === "FlowMapping" || node.name === "FlowSequence") {
        return null;
      }
    }

    // Continuation lines of a template are indented relative to the line's
    // leading whitespace; content typed past a `- ` marker sits deeper, so
    // templates get one extra tab per 2 columns to stay aligned.
    const line = context.state.doc.lineAt(pos);
    const lineIndent = /^\s*/.exec(line.text)![0].length;
    const extraTabs = Math.max(
      0,
      Math.round((word.from - line.from - lineIndent) / 2),
    );

    const parent = leaf.parent;
    let options: Completion[] | null = null;

    if (parent?.name === "Key") {
      // The probe parsed as a mapping key: complete the enclosing object.
      const pair = parent.parent;
      const mapping = pair?.parent;
      if (!pair || !mapping) return null;
      const path = pathOf(mapping, probed);
      options = keyOptions(schema, path, existingKeys(mapping, probed), extraTabs);
    } else if (parent?.name === "Item") {
      // Fresh `- ` sequence item: complete the element object's keys, plus a
      // snippet holding every required field of one entry.
      const sequence = parent.parent;
      if (!sequence) return null;
      const path = pathOf(sequence, probed);
      options = keyOptions(schema, [...path, 0], [], extraTabs);
      const skeleton = entrySkeleton(schema, path);
      if (skeleton) {
        options ??= [];
        options.push(
          entryOption(skeleton, { dash: false, extraTabs, label: "entry" }),
        );
      }
    } else if (parent?.name === "Pair" || parent?.name === "Document") {
      // The probe parsed as a scalar value. On the same line as its key this
      // is a real value (nothing to suggest), but on a later line the user is
      // starting a nested block under an empty `key:` — complete that key's
      // object, or offer a `- ` entry snippet when it holds a list.
      if (parent.name === "Pair") {
        const key = parent.getChild("Key");
        if (!key || context.state.doc.lineAt(key.from).number >= line.number) {
          return null;
        }
      }
      const path = pathOf(leaf, probed);
      options = keyOptions(schema, path, [], extraTabs);
      if (!options) {
        const skeleton = entrySkeleton(schema, path);
        if (skeleton) {
          options = [
            entryOption(skeleton, { dash: true, extraTabs, label: "- entry" }),
          ];
        }
      }
    }

    if (!options || options.length === 0) return null;
    return { from: word.from, options, validFor: /^[\w-]*$/ };
  };
}

/** YAML path of `node`, walking up to the document root. */
function pathOf(node: SyntaxNode, text: string): (string | number)[] {
  const path: (string | number)[] = [];
  for (let cur: SyntaxNode = node; cur.parent; cur = cur.parent) {
    const parent = cur.parent;
    if (parent.name === "Pair" && cur.name !== "Key") {
      const key = parent.getChild("Key");
      if (key) path.unshift(text.slice(key.from, key.to));
    } else if (parent.name === "BlockSequence" && cur.name === "Item") {
      path.unshift(0);
    }
  }
  return path;
}

/** Key names already present on a mapping node (to exclude from suggestions). */
function existingKeys(mapping: SyntaxNode, text: string): string[] {
  const keys: string[] = [];
  for (const pair of mapping.getChildren("Pair")) {
    const key = pair.getChild("Key");
    if (key) keys.push(text.slice(key.from, key.to));
  }
  return keys;
}

function keyOptions(
  schema: z.ZodType,
  path: (string | number)[],
  existing: string[],
  extraTabs: number,
): Completion[] | null {
  const infos = keysAtPath(schema, path);
  if (!infos) return null;
  return infos
    .filter((info) => !existing.includes(info.key))
    .map((info) =>
      snippetCompletion(keyTemplate(schema, path, info, extraTabs), {
        label: info.key,
        detail: info.required ? info.detail : `${info.detail}?`,
        type: "property",
        boost: info.required ? 2 : 1,
      }),
    );
}

function keyTemplate(
  schema: z.ZodType,
  path: (string | number)[],
  info: SchemaKeyInfo,
  extraTabs: number,
): string {
  const cont = "\t".repeat(extraTabs);
  switch (info.kind) {
    case "object":
      return `${info.key}:\n${cont}\t\${}`;
    case "scalarList":
      return `${info.key}:\n${cont}\t- \${}`;
    case "objectList": {
      const skeleton = entrySkeleton(schema, [...path, info.key]);
      if (!skeleton) return `${info.key}:\n${cont}\t- \${}`;
      return [
        `${info.key}:`,
        ...indentSkeleton(skeleton, `${cont}\t- `, extraTabs + 2),
      ].join("\n");
    }
    default:
      return `${info.key}: \${}`;
  }
}

function entryOption(
  skeleton: string[],
  opts: { dash: boolean; extraTabs: number; label: string },
): Completion {
  const lines = opts.dash
    ? indentSkeleton(skeleton, "- ", opts.extraTabs + 1)
    : indentSkeleton(skeleton, "", opts.extraTabs);
  return snippetCompletion(lines.join("\n"), {
    label: opts.label,
    detail: "required fields",
    type: "text",
    boost: 3,
  });
}

/** Prefix skeleton line 0 with `first` and later lines with `contTabs` tabs. */
function indentSkeleton(
  skeleton: string[],
  first: string,
  contTabs: number,
): string[] {
  const cont = "\t".repeat(contTabs);
  return skeleton.map((line, index) => (index === 0 ? first + line : cont + line));
}
