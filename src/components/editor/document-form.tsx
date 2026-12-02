"use client";

import { useId, useMemo, useRef, useState } from "react";
import type { z } from "zod";
import type { ProvenanceFlag } from "@/lib/llm/provenance";
import {
  emptyEntry,
  keysAtPath,
  type SchemaKeyInfo,
} from "@/lib/schema/discovery";
import {
  applyFormEdit,
  type FormEdit,
  type FormPath,
} from "@/lib/schema/form-edit";
import { DEFAULT_BULLET_PRIORITY } from "@/lib/schema/source";
import { freshBulletId } from "@/lib/schema/source-intake";
import type { SourceLintFlag } from "@/lib/schema/source-lint";
import type { TopicDuplicateFlag } from "@/lib/schema/topic-dupes";
import type { YamlIssue } from "@/lib/schema/yaml";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { FLAG_MESSAGES, topicDuplicateMessage } from "./diagnostics";

// M17 structured form editor. The form is derived entirely from the Zod
// schema (discovery.ts) and renders the *raw* parsed document — including
// schema-invalid states like a cleared required field — so it never hides
// what's really in the YAML. Every interaction becomes a FormEdit applied to
// the raw text in document mode; the parent owns the text and revalidates.
//
// Inputs are uncontrolled (defaultValue) and write through on every change:
// re-renders never fight the caret. They're keyed by path + an epoch that
// bumps on structural edits (add/remove/move), which is the only time a
// field's identity-by-path can change under it.

export interface DocumentFormProps {
  schema: z.ZodType;
  /** Current YAML text — the single source of truth shared with the YAML tab. */
  text: string;
  /** Raw `doc.toJS()` of `text` (not Zod output — defaults not applied). */
  data: unknown;
  /** Schema issues for `text`; paths anchor inline field errors. */
  issues: YamlIssue[];
  /** Resume-only: provenance flags for the current text (M15 semantics). */
  provenance?: ProvenanceFlag[];
  /** Resume-only: bullets repeating a topic within their entry (M35). */
  topicDupes?: TopicDuplicateFlag[];
  /** Source-only: lint warnings for the current text (M33). */
  lint?: SourceLintFlag[];
  onEdit: (text: string) => void;
}

interface Ctx {
  root: z.ZodType;
  data: unknown;
  issues: YamlIssue[];
  flags: Map<string, ProvenanceFlag>;
  topicDupes: TopicDuplicateFlag[];
  lint: SourceLintFlag[];
  /** Bullet topics in the document → how many bullets use each. */
  topicUses: Map<string, number>;
  epoch: number;
  /** Bullet ids minted this session whose text hasn't been committed yet. */
  freshIds: React.RefObject<Set<string>>;
  apply: (edit: FormEdit, structural?: boolean) => void;
}

export function DocumentForm({
  schema,
  text,
  data,
  issues,
  provenance,
  topicDupes = [],
  lint = [],
  onEdit,
}: DocumentFormProps) {
  const [epoch, setEpoch] = useState(0);
  const freshIdsRef = useRef<Set<string>>(new Set());

  const flags = useMemo(() => {
    const map = new Map<string, ProvenanceFlag>();
    for (const flag of provenance ?? []) {
      const path: FormPath =
        flag.section === "work"
          ? [
              "work",
              flag.entryIndex,
              "positions",
              flag.positionIndex ?? 0,
              "bullets",
              flag.bulletIndex,
            ]
          : [flag.section, flag.entryIndex, "bullets", flag.bulletIndex];
      map.set(pathKey(path), flag);
    }
    return map;
  }, [provenance]);

  const topicUses = useMemo(() => countTopics(data), [data]);

  const ctx: Ctx = {
    root: schema,
    data,
    issues,
    flags,
    topicDupes,
    lint,
    topicUses,
    epoch,
    freshIds: freshIdsRef,
    apply: (edit, structural = false) => {
      onEdit(applyFormEdit(text, edit));
      if (structural) setEpoch((previous) => previous + 1);
    },
  };

  const sections = keysAtPath(schema, []) ?? [];
  return (
    <div className="flex flex-col gap-2.5">
      {sections.map((info) => (
        <Section key={info.key} info={info} ctx={ctx} />
      ))}
    </div>
  );
}

/* ------------------------------- sections ------------------------------- */

function Section({ info, ctx }: { info: SchemaKeyInfo; ctx: Ctx }) {
  const [open, setOpen] = useState(true);
  const path: FormPath = [info.key];
  const errorCount = issueCountUnder(ctx.issues, path);
  const value = getAt(ctx.data, path);
  const count = Array.isArray(value) ? value.length : null;
  return (
    <section className="border-border rounded-lg border">
      <button
        type="button"
        onClick={() => setOpen((previous) => !previous)}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left"
      >
        <span className="text-forge-faint w-2.5 font-mono text-[10px]">
          {open ? "▾" : "▸"}
        </span>
        <span className="forge-micro text-forge-heading">{info.key}</span>
        {count !== null ? (
          <span className="text-forge-ghost font-mono text-[10.5px]">
            {count}
          </span>
        ) : null}
        <span className="flex-1" />
        {errorCount > 0 ? <ProblemBadge count={errorCount} /> : null}
      </button>
      {open ? (
        <div className="border-border border-t px-3 pt-3 pb-3.5">
          <SectionBody info={info} path={path} ctx={ctx} />
        </div>
      ) : null}
    </section>
  );
}

function SectionBody({
  info,
  path,
  ctx,
}: {
  info: SchemaKeyInfo;
  path: FormPath;
  ctx: Ctx;
}) {
  switch (info.kind) {
    case "scalar":
      return <ScalarField path={path} info={info} ctx={ctx} hideLabel />;
    case "object":
      return <FieldGrid path={path} ctx={ctx} />;
    case "objectList":
      return <EntryList path={path} listKey={info.key} ctx={ctx} />;
    case "scalarList":
      return <StringList path={path} listKey={info.key} ctx={ctx} />;
  }
}

/* -------------------------------- fields -------------------------------- */

function FieldGrid({ path, ctx }: { path: FormPath; ctx: Ctx }) {
  const fields = keysAtPath(ctx.root, path) ?? [];
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
      {fields.map((info) => (
        <FieldAt key={info.key} parentPath={path} info={info} ctx={ctx} />
      ))}
    </div>
  );
}

function FieldAt({
  parentPath,
  info,
  ctx,
}: {
  parentPath: FormPath;
  info: SchemaKeyInfo;
  ctx: Ctx;
}) {
  const path = [...parentPath, info.key];
  switch (info.kind) {
    case "scalar":
      return <ScalarField path={path} info={info} ctx={ctx} />;
    case "object":
      return (
        <div className="col-span-2 flex flex-col gap-1.5">
          <FieldLabel text={info.key} />
          <div className="border-border rounded-md border px-3 pt-2.5 pb-3">
            <FieldGrid path={path} ctx={ctx} />
          </div>
        </div>
      );
    case "objectList":
      return (
        <div className="col-span-2 flex flex-col gap-1.5">
          <FieldLabel text={info.key} />
          <EntryList path={path} listKey={info.key} ctx={ctx} />
        </div>
      );
    case "scalarList":
      return (
        <div className="col-span-2 flex flex-col gap-1.5">
          <FieldLabel text={info.key} />
          <StringList path={path} listKey={info.key} ctx={ctx} />
        </div>
      );
  }
}

// Keys whose values read better in a textarea than a one-line input.
const MULTILINE_KEYS = new Set(["summary", "description"]);

function ScalarField({
  path,
  info,
  ctx,
  hideLabel,
}: {
  path: FormPath;
  info: SchemaKeyInfo;
  ctx: Ctx;
  hideLabel?: boolean;
}) {
  const value = getAt(ctx.data, path);
  const display = value == null ? "" : String(value);
  const issue = issueAt(ctx.issues, path);
  const multiline = MULTILINE_KEYS.has(info.key);
  const inputKey = `${ctx.epoch}:${pathKey(path)}`;
  const inputId = `field-${path.join("-")}`;

  function commit(raw: string) {
    if (raw === "" && !info.required) {
      ctx.apply({ op: "unset", path });
      return;
    }
    if (info.detail === "number") {
      const parsed = Number(raw);
      ctx.apply({
        op: "set",
        path,
        value: raw.trim() !== "" && Number.isFinite(parsed) ? parsed : raw,
      });
      return;
    }
    ctx.apply({ op: "set", path, value: raw });
  }

  return (
    <div className={cn("flex flex-col gap-1", multiline && "col-span-2")}>
      {hideLabel ? null : <FieldLabel text={info.key} htmlFor={inputId} />}
      {multiline ? (
        <Textarea
          key={inputKey}
          id={inputId}
          defaultValue={display}
          onChange={(event) => commit(event.target.value)}
          aria-invalid={issue !== undefined}
          placeholder={info.required ? undefined : "optional"}
          className="min-h-16 text-[13px]"
        />
      ) : (
        <Input
          key={inputKey}
          id={inputId}
          defaultValue={display}
          onChange={(event) => commit(event.target.value)}
          aria-invalid={issue !== undefined}
          placeholder={info.required ? undefined : "optional"}
          className="h-8 text-[13px]"
        />
      )}
      {issue ? (
        <p className="text-destructive font-mono text-[10.5px]">
          {issue.message}
        </p>
      ) : null}
    </div>
  );
}

/* ------------------------------ object lists ----------------------------- */

function EntryList({
  path,
  listKey,
  ctx,
}: {
  path: FormPath;
  listKey: string;
  ctx: Ctx;
}) {
  const fields = keysAtPath(ctx.root, [...path, 0]) ?? [];
  if (isBulletShape(fields)) {
    return <BulletList path={path} fields={fields} ctx={ctx} />;
  }
  const value = getAt(ctx.data, path);
  const items = Array.isArray(value) ? value : [];
  const noun = nounFor(listKey);

  function handleAdd() {
    const entry = emptyEntry(ctx.root, path);
    if (entry !== null) ctx.apply({ op: "insert", path, value: entry }, true);
  }

  return (
    <div className="flex flex-col gap-2">
      {items.map((_, index) => (
        <EntryCard
          key={`${ctx.epoch}:${index}`}
          listPath={path}
          index={index}
          total={items.length}
          fields={fields}
          noun={noun}
          ctx={ctx}
        />
      ))}
      <div>
        <Button size="sm" variant="outline" onClick={handleAdd}>
          + Add {noun}
        </Button>
      </div>
    </div>
  );
}

function EntryCard({
  listPath,
  index,
  total,
  fields,
  noun,
  ctx,
}: {
  listPath: FormPath;
  index: number;
  total: number;
  fields: SchemaKeyInfo[];
  noun: string;
  ctx: Ctx;
}) {
  const [open, setOpen] = useState(false);
  const path = [...listPath, index];
  const entry = getAt(ctx.data, path);
  const summary = entrySummary(entry, fields) ?? `(new ${noun})`;
  const errorCount = issueCountUnder(ctx.issues, path);
  return (
    <div className="border-border bg-forge-inset/40 rounded-md border">
      <div className="flex items-center gap-1.5 py-1 pr-1.5 pl-2.5">
        <button
          type="button"
          onClick={() => setOpen((previous) => !previous)}
          className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left"
        >
          <span className="text-forge-faint w-2.5 font-mono text-[10px]">
            {open ? "▾" : "▸"}
          </span>
          <span className="text-forge-heading truncate text-[13px]">
            {summary}
          </span>
          {errorCount > 0 ? <ProblemBadge count={errorCount} /> : null}
        </button>
        <RowControls listPath={listPath} index={index} total={total} noun={noun} ctx={ctx} />
      </div>
      {open ? (
        <div className="border-border border-t px-3 pt-2.5 pb-3">
          <div className="grid grid-cols-2 gap-x-3 gap-y-2.5">
            {fields.map((info) => (
              <FieldAt key={info.key} parentPath={path} info={info} ctx={ctx} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------ scalar lists ----------------------------- */

function StringList({
  path,
  listKey,
  ctx,
}: {
  path: FormPath;
  listKey: string;
  ctx: Ctx;
}) {
  const value = getAt(ctx.data, path);
  const items = Array.isArray(value) ? value : [];
  const noun = nounFor(listKey);
  const listIssue = issueAt(ctx.issues, path);
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((item, index) => (
        <div key={`${ctx.epoch}:${index}`} className="flex items-center gap-1.5">
          <Input
            defaultValue={item == null ? "" : String(item)}
            onChange={(event) =>
              ctx.apply({ op: "set", path: [...path, index], value: event.target.value })
            }
            aria-invalid={issueAt(ctx.issues, [...path, index]) !== undefined}
            aria-label={`${noun} ${index + 1}`}
            className="h-7 text-[12.5px]"
          />
          <RowControls listPath={path} index={index} total={items.length} noun={noun} ctx={ctx} />
        </div>
      ))}
      {listIssue ? (
        <p className="text-destructive font-mono text-[10.5px]">
          {listIssue.message}
        </p>
      ) : null}
      <div>
        <Button
          size="xs"
          variant="ghost"
          onClick={() => ctx.apply({ op: "insert", path, value: "" }, true)}
        >
          + Add {noun}
        </Button>
      </div>
    </div>
  );
}

/* ------------------------------ bullet lists ----------------------------- */

// Compact rows for provenance-bearing bullets: source bullets ({id, text,
// skills, priority, topic}) and resume bullets ({text, sourceId}). Detected structurally so
// the special case can't leak onto other lists.
const BULLET_KEYS = new Set([
  "id",
  "text",
  "skills",
  "priority",
  "topic",
  "sourceId",
]);

function isBulletShape(fields: SchemaKeyInfo[]): boolean {
  return (
    fields.some((field) => field.key === "text") &&
    fields.every((field) => BULLET_KEYS.has(field.key))
  );
}

const FLAG_LABELS: Record<ProvenanceFlag["reason"], string> = {
  "missing-source-id": "unsourced — no sourceId",
  "unknown-source-id": "unknown sourceId",
  misplaced: "misplaced",
};

function BulletList({
  path,
  fields,
  ctx,
}: {
  path: FormPath;
  fields: SchemaKeyInfo[];
  ctx: Ctx;
}) {
  const value = getAt(ctx.data, path);
  const items = Array.isArray(value) ? value : [];
  const hasId = fields.some((field) => field.key === "id");
  const hasSkills = fields.some((field) => field.key === "skills");
  const hasPriority = fields.some((field) => field.key === "priority");
  const hasTopic = fields.some((field) => field.key === "topic");

  function handleAdd() {
    const entry = emptyEntry(ctx.root, path);
    if (entry === null) return;
    if (hasId) {
      // Ids are minted app-side, never typed: placeholder now, re-minted from
      // the bullet text on first blur (see BulletRow).
      const id = freshBulletId("", collectIds(ctx.data));
      entry.id = id;
      ctx.freshIds.current.add(id);
    }
    ctx.apply({ op: "insert", path, value: entry }, true);
  }

  return (
    <div className="flex flex-col gap-1.5">
      {items.map((_, index) => (
        <BulletRow
          key={`${ctx.epoch}:${index}`}
          listPath={path}
          index={index}
          total={items.length}
          hasId={hasId}
          hasSkills={hasSkills}
          hasPriority={hasPriority}
          hasTopic={hasTopic}
          ctx={ctx}
        />
      ))}
      <div>
        <Button size="xs" variant="ghost" onClick={handleAdd}>
          + Add bullet
        </Button>
      </div>
    </div>
  );
}

function BulletRow({
  listPath,
  index,
  total,
  hasId,
  hasSkills,
  hasPriority,
  hasTopic,
  ctx,
}: {
  listPath: FormPath;
  index: number;
  total: number;
  hasId: boolean;
  hasSkills: boolean;
  hasPriority: boolean;
  hasTopic: boolean;
  ctx: Ctx;
}) {
  const path = [...listPath, index];
  const bullet = getAt(ctx.data, path) as Record<string, unknown> | undefined;
  const textIssue = issueAt(ctx.issues, [...path, "text"]);
  const idIssue = issueAt(ctx.issues, [...path, hasId ? "id" : "sourceId"]);
  const flag = ctx.flags.get(pathKey(path));
  const topicDupe = ctx.topicDupes.find(
    (dupe) => pathKey(dupe.path) === pathKey(path),
  );
  const badgeKey = hasId ? "id" : "sourceId";
  const badge = typeof bullet?.[badgeKey] === "string" ? (bullet[badgeKey] as string) : null;
  const skills = Array.isArray(bullet?.skills) ? (bullet.skills as unknown[]) : [];

  // Auto-minted placeholder ids get re-minted from the text the first time
  // the user commits it, so ids stay readable slugs of what the bullet says.
  function remintId(raw: string) {
    if (!hasId || badge === null || !ctx.freshIds.current.has(badge)) return;
    const trimmed = raw.trim();
    if (trimmed === "") return;
    const used = collectIds(ctx.data);
    used.delete(badge);
    const next = freshBulletId(trimmed, used);
    ctx.freshIds.current.delete(badge);
    if (next !== badge) {
      ctx.apply({ op: "set", path: [...path, "id"], value: next });
    }
  }

  return (
    <div className="border-border rounded-md border px-2 pt-1 pb-1.5">
      <div className="flex items-start gap-1.5">
        <Textarea
          key={`${ctx.epoch}:${pathKey(path)}:text`}
          defaultValue={typeof bullet?.text === "string" ? bullet.text : ""}
          onChange={(event) =>
            ctx.apply({ op: "set", path: [...path, "text"], value: event.target.value })
          }
          onBlur={hasId ? (event) => remintId(event.target.value) : undefined}
          aria-invalid={textIssue !== undefined}
          aria-label={`bullet ${index + 1}`}
          placeholder="What did you do?"
          className="min-h-8 flex-1 border-transparent bg-transparent px-2 py-1.5 text-[13px]"
        />
        <div className="pt-0.5">
          <RowControls listPath={listPath} index={index} total={total} noun="bullet" ctx={ctx} />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2">
        {badge !== null && badge !== "" ? (
          <span className="text-forge-ghost font-mono text-[10.5px]">
            {badgeKey}: {badge}
          </span>
        ) : null}
        {flag ? (
          <span
            title={FLAG_MESSAGES[flag.reason]}
            className="text-forge-warn-text font-mono text-[10.5px]"
          >
            ⚠ {FLAG_LABELS[flag.reason]}
          </span>
        ) : null}
        {topicDupe ? (
          <span
            title={topicDuplicateMessage(topicDupe)}
            className="text-forge-warn-text font-mono text-[10.5px]"
          >
            ⚠ same topic as {topicDupe.otherSourceId}
          </span>
        ) : null}
        {textIssue ? (
          <span className="text-destructive font-mono text-[10.5px]">
            text: {textIssue.message}
          </span>
        ) : null}
        {idIssue ? (
          <span className="text-destructive font-mono text-[10.5px]">
            {badgeKey}: {idIssue.message}
          </span>
        ) : null}
        {hasPriority ? (
          <PriorityField path={[...path, "priority"]} ctx={ctx} />
        ) : null}
        {hasTopic ? <TopicField path={[...path, "topic"]} ctx={ctx} /> : null}
        {hasSkills ? (
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-forge-ghost font-mono text-[10.5px]">skills</span>
            {skills.map((skill, skillIndex) => (
              <span key={`${ctx.epoch}:${skillIndex}`} className="flex items-center">
                <Input
                  defaultValue={skill == null ? "" : String(skill)}
                  onChange={(event) =>
                    ctx.apply({
                      op: "set",
                      path: [...path, "skills", skillIndex],
                      value: event.target.value,
                    })
                  }
                  aria-label={`skill ${skillIndex + 1}`}
                  className="h-6 w-28 px-1.5 text-[11px]"
                />
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Remove skill"
                  onClick={() =>
                    ctx.apply(
                      { op: "remove", path: [...path, "skills", skillIndex] },
                      true,
                    )
                  }
                >
                  ×
                </Button>
              </span>
            ))}
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="Add skill"
              onClick={() =>
                ctx.apply({ op: "insert", path: [...path, "skills"], value: "" }, true)
              }
            >
              +
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function PriorityField({ path, ctx }: { path: FormPath; ctx: Ctx }) {
  const value = getAt(ctx.data, path);
  const issue = issueAt(ctx.issues, path);
  return (
    <label className="text-forge-ghost flex items-center gap-1 font-mono text-[10.5px]">
      priority
      <select
        value={value == null ? "" : String(value)}
        onChange={(event) =>
          ctx.apply(
            event.target.value === ""
              ? { op: "unset", path }
              : { op: "set", path, value: Number(event.target.value) },
          )
        }
        aria-invalid={issue !== undefined}
        title="1 = flagship, 2 = solid, 3 = filler"
        className="border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-6 rounded-md border px-1 font-mono text-[11px] outline-none"
      >
        <option value="">— ({DEFAULT_BULLET_PRIORITY})</option>
        <option value="1">1</option>
        <option value="2">2</option>
        <option value="3">3</option>
      </select>
      {issue ? <span className="text-destructive">{issue.message}</span> : null}
    </label>
  );
}

function TopicField({ path, ctx }: { path: FormPath; ctx: Ctx }) {
  const listId = useId();
  const value = getAt(ctx.data, path);
  const issue = issueAt(ctx.issues, path);
  const warning = ctx.lint.find((flag) => pathKey(flag.path) === pathKey(path));
  // Offer topics other bullets use — this row's own half-typed value is in the
  // document too, and suggesting it back would be noise.
  const suggestions = [...ctx.topicUses]
    .filter(([topic, uses]) => uses > (topic === value ? 1 : 0))
    .map(([topic]) => topic);
  return (
    <label className="text-forge-ghost flex items-center gap-1 font-mono text-[10.5px]">
      topic
      <Input
        key={`${ctx.epoch}:${pathKey(path)}`}
        list={listId}
        defaultValue={value == null ? "" : String(value)}
        onChange={(event) =>
          ctx.apply(
            event.target.value === ""
              ? { op: "unset", path }
              : { op: "set", path, value: event.target.value },
          )
        }
        aria-invalid={issue !== undefined}
        placeholder="optional"
        title="Bullets sharing a topic describe the same accomplishment"
        className="h-6 w-36 px-1.5 text-[11px]"
      />
      <datalist id={listId}>
        {suggestions.map((topic) => (
          <option key={topic} value={topic} />
        ))}
      </datalist>
      {issue ? <span className="text-destructive">{issue.message}</span> : null}
      {warning ? (
        <span title={warning.message} className="text-forge-warn-text">
          ⚠ only used by this bullet
        </span>
      ) : null}
    </label>
  );
}

/* ------------------------------- shared bits ----------------------------- */

function RowControls({
  listPath,
  index,
  total,
  noun,
  ctx,
}: {
  listPath: FormPath;
  index: number;
  total: number;
  noun: string;
  ctx: Ctx;
}) {
  return (
    <div className="flex shrink-0 items-center gap-0.5">
      <Button
        size="icon-xs"
        variant="ghost"
        disabled={index === 0}
        aria-label={`Move ${noun} up`}
        onClick={() =>
          ctx.apply({ op: "move", path: listPath, from: index, to: index - 1 }, true)
        }
      >
        ↑
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        disabled={index === total - 1}
        aria-label={`Move ${noun} down`}
        onClick={() =>
          ctx.apply({ op: "move", path: listPath, from: index, to: index + 1 }, true)
        }
      >
        ↓
      </Button>
      <Button
        size="icon-xs"
        variant="ghost"
        className="hover:text-destructive"
        aria-label={`Remove ${noun}`}
        onClick={() => ctx.apply({ op: "remove", path: [...listPath, index] }, true)}
      >
        ×
      </Button>
    </div>
  );
}

function FieldLabel({ text, htmlFor }: { text: string; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="forge-micro text-forge-faint">
      {text}
    </label>
  );
}

function ProblemBadge({ count }: { count: number }) {
  return (
    <span className="text-destructive shrink-0 font-mono text-[10.5px]">
      {count} problem{count === 1 ? "" : "s"}
    </span>
  );
}

/* -------------------------------- helpers -------------------------------- */

function pathKey(path: FormPath): string {
  return JSON.stringify(path);
}

function getAt(data: unknown, path: FormPath): unknown {
  let current: unknown = data;
  for (const segment of path) {
    if (current === null || typeof current !== "object") return undefined;
    current = (current as Record<string | number, unknown>)[segment];
  }
  return current;
}

function issueAt(issues: YamlIssue[], path: FormPath): YamlIssue | undefined {
  const key = pathKey(path);
  return issues.find((issue) => issue.path && pathKey(issue.path) === key);
}

function issueCountUnder(issues: YamlIssue[], path: FormPath): number {
  return issues.filter(
    (issue) =>
      issue.path && path.every((segment, index) => issue.path![index] === segment),
  ).length;
}

/** First non-empty scalar value in shape order — org, school, name, title… */
function entrySummary(entry: unknown, fields: SchemaKeyInfo[]): string | null {
  if (entry === null || typeof entry !== "object") return null;
  for (const field of fields) {
    if (field.kind !== "scalar") continue;
    const value = (entry as Record<string, unknown>)[field.key];
    if (typeof value === "string" && value.trim() !== "") return value;
  }
  return null;
}

/** Every string `id` anywhere in the document — bullet ids must be unique. */
function collectIds(data: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(data)) {
    for (const item of data) collectIds(item, into);
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(data)) {
      if (key === "id" && typeof value === "string") into.add(value);
      else collectIds(value, into);
    }
  }
  return into;
}

/** Use counts of every non-empty string `topic` (only source bullets have the key). */
function countTopics(
  data: unknown,
  into = new Map<string, number>(),
): Map<string, number> {
  if (Array.isArray(data)) {
    for (const item of data) countTopics(item, into);
  } else if (data !== null && typeof data === "object") {
    for (const [key, value] of Object.entries(data)) {
      if (key === "topic" && typeof value === "string" && value !== "") {
        into.set(value, (into.get(value) ?? 0) + 1);
      } else {
        countTopics(value, into);
      }
    }
  }
  return into;
}

const ITEM_NOUNS: Record<string, string> = {
  work: "organization",
  positions: "position",
  education: "education",
  projects: "project",
  skills: "skill group",
  extras: "extra",
  links: "link",
  honors: "honor",
  coursework: "course",
  activities: "activity",
  keywords: "keyword",
};

function nounFor(listKey: string): string {
  return ITEM_NOUNS[listKey] ?? "item";
}
