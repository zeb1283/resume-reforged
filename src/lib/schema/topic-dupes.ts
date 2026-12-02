import type { Resume, ResumeBullet } from "./resume";
import { sourceBullets, type SourceMaterial } from "./source";

// M35 topic de-dup: source bullets sharing a `topic` describe the same
// accomplishment, so one entry (a work position, project, or extra) should carry
// at most one of them. Different entries may overlap (owner's call, 2026-12-02).
// Recomputed from resume + source, never persisted. Pure and client-safe;
// warning-only in the UI.

export interface TopicDuplicateFlag {
  /** The duplicate resume bullet's node. */
  path: (string | number)[];
  topic: string;
  /** The earlier bullet in the same entry it duplicates. */
  otherSourceId: string;
}

/**
 * Flag every resume bullet whose topic an earlier bullet in the same entry
 * already covers. Bullets without a known `sourceId` are provenance's problem,
 * and a repeat of the very same `sourceId` isn't a topic issue; both are skipped.
 */
export function topicDuplicateFlags(
  resume: Resume,
  source: SourceMaterial,
): TopicDuplicateFlag[] {
  const topics = new Map(
    sourceBullets(source).map(({ bullet }) => [bullet.id, bullet.topic]),
  );
  const flags: TopicDuplicateFlag[] = [];

  const check = (bullets: ResumeBullet[], basePath: (string | number)[]) => {
    const firstUse = new Map<string, string>();
    bullets.forEach(({ sourceId }, index) => {
      if (sourceId === undefined) return;
      const topic = topics.get(sourceId);
      if (topic === undefined) return;
      const otherSourceId = firstUse.get(topic);
      if (otherSourceId === undefined) {
        firstUse.set(topic, sourceId);
      } else if (otherSourceId !== sourceId) {
        flags.push({
          path: [...basePath, "bullets", index],
          topic,
          otherSourceId,
        });
      }
    });
  };

  resume.work.forEach((entry, i) =>
    entry.positions.forEach((position, j) =>
      check(position.bullets, ["work", i, "positions", j]),
    ),
  );
  resume.projects.forEach((entry, i) => check(entry.bullets, ["projects", i]));
  resume.extras.forEach((entry, i) => check(entry.bullets, ["extras", i]));
  return flags;
}
