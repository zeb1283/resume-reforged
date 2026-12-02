"use client";

import { DEFAULT_BULLET_PRIORITY } from "@/lib/schema/source";
import type { DraftBullet } from "@/lib/schema/source-intake";

const selectClass =
  "border-input bg-forge-inset text-forge-heading focus-visible:border-ring h-7 min-w-0 rounded-md border px-1.5 font-mono text-[12px] outline-none disabled:opacity-50";

/**
 * Priority + topic selects for a drafted bullet (M36), shared by the intake
 * panel and the Coverage describe-it claim. Topics are reuse-only here: a new
 * one is started by hand in the source editor.
 */
export function DraftBulletFields({
  priority,
  topic,
  topics,
  disabled,
  onChange,
}: Pick<DraftBullet, "priority" | "topic"> & {
  /** Topics already in the saved source. */
  topics: string[];
  disabled: boolean;
  onChange: (patch: Pick<DraftBullet, "priority" | "topic">) => void;
}) {
  // Drafting reads the source fresh, so it can know a topic this page doesn't
  // yet; without its own option the select would misreport it as "none".
  const options =
    topic === undefined || topics.includes(topic) ? topics : [...topics, topic];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <label className="flex items-center gap-2">
        <span className="forge-micro text-forge-muted">priority</span>
        <select
          value={priority ?? ""}
          onChange={(event) =>
            onChange({
              priority:
                event.target.value === ""
                  ? undefined
                  : (Number(event.target.value) as DraftBullet["priority"]),
            })
          }
          disabled={disabled}
          title="1 = flagship, 2 = solid, 3 = filler"
          className={selectClass}
        >
          <option value="">— ({DEFAULT_BULLET_PRIORITY})</option>
          <option value="1">1</option>
          <option value="2">2</option>
          <option value="3">3</option>
        </select>
      </label>
      <label className="flex min-w-0 items-center gap-2">
        <span className="forge-micro text-forge-muted">topic</span>
        <select
          value={topic ?? ""}
          onChange={(event) =>
            onChange({ topic: event.target.value || undefined })
          }
          disabled={disabled}
          title="Bullets sharing a topic describe the same accomplishment"
          className={selectClass}
        >
          <option value="">none</option>
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
