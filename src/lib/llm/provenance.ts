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
  /** For `work` flags: index into the entry's `positions` array. */
  positionIndex?: number;
  /** Human-readable entry heading for the UI (org — role, school, …). */
  entryLabel: string;
  bulletIndex: number;
  text: string;
  sourceId?: string;
  reason: ProvenanceReason;
}

export function collectSourceBulletIds(source: SourceMaterial): Set<string> {
  const ids = new Set<string>();
  for (const entry of source.work) {
    for (const position of entry.positions) {
      for (const bullet of position.bullets) {
        ids.add(bullet.id);
      }
    }
  }
  for (const section of ["projects", "extras"] as const) {
    for (const entry of source[section]) {
      for (const bullet of entry.bullets) {
        ids.add(bullet.id);
      }
    }
  }
  return ids;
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

  const checkBullet = (
    bullet: Resume["projects"][number]["bullets"][number],
    flag: Omit<ProvenanceFlag, "text" | "sourceId" | "reason" | "bulletIndex">,
    bulletIndex: number,
  ) => {
    const reason: ProvenanceReason | null =
      bullet.sourceId === undefined
        ? "missing-source-id"
        : sourceIds.has(bullet.sourceId)
          ? null
          : "unknown-source-id";
    if (reason !== null) {
      flags.push({
        ...flag,
        bulletIndex,
        text: bullet.text,
        sourceId: bullet.sourceId,
        reason,
      });
    }
  };

  resume.work.forEach((entry, entryIndex) => {
    entry.positions.forEach((position, positionIndex) => {
      position.bullets.forEach((bullet, bulletIndex) => {
        checkBullet(
          bullet,
          {
            section: "work",
            entryIndex,
            positionIndex,
            entryLabel: `${entry.org} — ${position.role}`,
          },
          bulletIndex,
        );
      });
    });
  });
  resume.projects.forEach((entry, entryIndex) => {
    entry.bullets.forEach((bullet, bulletIndex) => {
      checkBullet(
        bullet,
        { section: "projects", entryIndex, entryLabel: entry.name },
        bulletIndex,
      );
    });
  });
  resume.extras.forEach((entry, entryIndex) => {
    entry.bullets.forEach((bullet, bulletIndex) => {
      checkBullet(
        bullet,
        { section: "extras", entryIndex, entryLabel: entry.title },
        bulletIndex,
      );
    });
  });
  return flags;
}
