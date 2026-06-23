import type { Resume } from "@/lib/schema/resume";
import type { SourceMaterial } from "@/lib/schema/source";

// Education carries no bullets, so it is not a provenance-bearing section.
export const BULLET_SECTIONS = ["work", "projects", "extras"] as const;

export type BulletSection = (typeof BULLET_SECTIONS)[number];

export type ProvenanceReason =
  /** The bullet carries no `sourceId` at all. */
  | "missing-source-id"
  /** The bullet's `sourceId` doesn't exist in the source material. */
  | "unknown-source-id";

/** A resume bullet that can't be traced back to the source material. */
export interface ProvenanceFlag {
  section: BulletSection;
  entryIndex: number;
  /** Human-readable entry heading for the UI (org — role, school, …). */
  entryLabel: string;
  bulletIndex: number;
  text: string;
  sourceId?: string;
  reason: ProvenanceReason;
}

export function collectSourceBulletIds(source: SourceMaterial): Set<string> {
  const ids = new Set<string>();
  for (const section of BULLET_SECTIONS) {
    for (const entry of source[section]) {
      for (const bullet of entry.bullets) {
        ids.add(bullet.id);
      }
    }
  }
  return ids;
}

function entryLabel(section: BulletSection, entry: unknown): string {
  const e = entry as Record<string, string | undefined>;
  switch (section) {
    case "work":
      return `${e.org} — ${e.role}`;
    case "projects":
      return e.name ?? "";
    case "extras":
      return e.title ?? "";
  }
}

/**
 * The anti-embellishment backstop: independent of what the LLM was told,
 * every resume bullet must trace to a real source bullet. Bullets with no
 * `sourceId`, or one that doesn't exist in the source material, are flagged
 * for user review.
 */
export function checkProvenance(
  resume: Resume,
  source: SourceMaterial,
): ProvenanceFlag[] {
  const sourceIds = collectSourceBulletIds(source);
  const flags: ProvenanceFlag[] = [];
  for (const section of BULLET_SECTIONS) {
    resume[section].forEach((entry, entryIndex) => {
      entry.bullets.forEach((bullet, bulletIndex) => {
        const reason: ProvenanceReason | null =
          bullet.sourceId === undefined
            ? "missing-source-id"
            : sourceIds.has(bullet.sourceId)
              ? null
              : "unknown-source-id";
        if (reason !== null) {
          flags.push({
            section,
            entryIndex,
            entryLabel: entryLabel(section, entry),
            bulletIndex,
            text: bullet.text,
            sourceId: bullet.sourceId,
            reason,
          });
        }
      });
    });
  }
  return flags;
}
