import { isSeq, parseDocument } from "yaml";

// M17 structured form editor: every form interaction becomes one of these
// edits, applied to the raw YAML text in document mode so comments and key
// ordering elsewhere in the file survive untouched. Pure and client-safe.

export type FormPath = (string | number)[];

export type FormEdit =
  /** Write a scalar value, creating intermediate maps as needed. */
  | { op: "set"; path: FormPath; value: string | number }
  /** Delete a key (clearing an optional field) — no-op when absent. */
  | { op: "unset"; path: FormPath }
  /** Append a new item to the list at `path`, materializing it if absent. */
  | { op: "insert"; path: FormPath; value: unknown }
  /** Delete the list item (or key) addressed by `path`. */
  | { op: "remove"; path: FormPath }
  /** Reorder the list at `path`, moving the item at `from` to `to`. */
  | { op: "move"; path: FormPath; from: number; to: number };

export function applyFormEdit(text: string, edit: FormEdit): string {
  const doc = parseDocument(text);
  switch (edit.op) {
    case "set":
      doc.setIn(edit.path, edit.value);
      break;
    case "unset":
    case "remove":
      doc.deleteIn(edit.path);
      break;
    case "insert":
      // Schema-defaulted lists may be absent (or `key:` with an empty value).
      if (doc.getIn(edit.path) == null) {
        doc.setIn(edit.path, doc.createNode([]));
      }
      doc.addIn(edit.path, doc.createNode(edit.value));
      break;
    case "move": {
      const seq = doc.getIn(edit.path);
      if (
        isSeq(seq) &&
        edit.from >= 0 &&
        edit.from < seq.items.length &&
        edit.to >= 0 &&
        edit.to < seq.items.length &&
        edit.from !== edit.to
      ) {
        const [item] = seq.items.splice(edit.from, 1);
        seq.items.splice(edit.to, 0, item);
      }
      break;
    }
  }
  return String(doc);
}
