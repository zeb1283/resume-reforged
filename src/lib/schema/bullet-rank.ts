import { matchKeywords, type JobKeywords } from "./keywords";
import { bulletPriority, sourceBullets, type SourceMaterial } from "./source";

// M34 bullet ranking: the owner's `priority` weighed against job-keyword
// matches, per entry. Guidance for the tailoring/trim prompts — the model still
// makes the selection. Pure and client-safe.

/** Extra matched keywords a bullet needs to make up for one priority tier. */
export const KEYWORDS_PER_PRIORITY_TIER = 2;

export interface RankedBullet {
  id: string;
  priority: 1 | 2 | 3;
  /** Carried through for the prompt annotation (M35); never affects the score. */
  topic?: string;
  /** Display keywords (hard ∪ soft) this bullet matches; [] without keywords. */
  matched: string[];
  score: number;
}

export interface RankedEntry {
  /** "Org — Role", project name, or extra title. */
  label: string;
  /** Best first. */
  bullets: RankedBullet[];
}

/**
 * Rank every entry's bullets (one work position, project, or extra at a time),
 * entries in document order. Bullets match on their text plus their `skills`
 * tags, since tailoring may name a bullet's own tags.
 */
export function rankSourceBullets(
  source: SourceMaterial,
  keywords?: JobKeywords,
): RankedEntry[] {
  // Hard and soft keywords count equally (owner's call).
  const targets = keywords ? [...keywords.hard, ...keywords.soft] : [];
  // Keyed by container path, not label: two stints can share an org and role.
  const entries = new Map<string, RankedEntry>();
  for (const { bullet, path, label } of sourceBullets(source)) {
    const corpus = [bullet.text, ...bullet.skills].join("\n");
    const matched = [...new Set(matchKeywords(targets, corpus).matched)];
    const priority = bulletPriority(bullet);
    const key = path.slice(0, -1).join(".");
    const entry = entries.get(key) ?? { label, bullets: [] };
    entries.set(key, entry);
    entry.bullets.push({
      id: bullet.id,
      priority,
      topic: bullet.topic,
      matched,
      score: matched.length - KEYWORDS_PER_PRIORITY_TIER * (priority - 1),
    });
  }
  for (const entry of entries.values()) {
    // On a tied score the better-matching bullet wins, so meeting the threshold
    // exactly is enough. Equal on both means equal priority too, and the stable
    // sort then keeps source order.
    entry.bullets.sort(
      (a, b) => b.score - a.score || b.matched.length - a.matched.length,
    );
  }
  return [...entries.values()];
}
