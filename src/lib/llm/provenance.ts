import type { Resume, ResumeBullet } from "@/lib/schema/resume";
import type { SourceMaterial } from "@/lib/schema/source";

// Education carries no bullets, so it is not a provenance-bearing section.
export const BULLET_SECTIONS = ["work", "projects", "extras"] as const;

export type BulletSection = (typeof BULLET_SECTIONS)[number];

export type ProvenanceReason =
  /** The bullet carries no `sourceId` at all. */
  | "missing-source-id"
  /** The bullet's `sourceId` doesn't exist in the source material. */
  | "unknown-source-id"
  /** The `sourceId` exists, but under a different position or entry. */
  | "misplaced";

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

/** Where a source bullet lives — the container a resume bullet must sit in. */
export type SourceBulletLocation =
  | { section: "work"; org: string; role: string }
  | { section: "projects"; name: string }
  | { section: "extras"; title: string };

export function collectSourceBulletLocations(
  source: SourceMaterial,
): Map<string, SourceBulletLocation> {
  const locations = new Map<string, SourceBulletLocation>();
  for (const entry of source.work) {
    for (const position of entry.positions) {
      for (const bullet of position.bullets) {
        locations.set(bullet.id, {
          section: "work",
          org: entry.org,
          role: position.role,
        });
      }
    }
  }
  for (const entry of source.projects) {
    for (const bullet of entry.bullets) {
      locations.set(bullet.id, { section: "projects", name: entry.name });
    }
  }
  for (const entry of source.extras) {
    for (const bullet of entry.bullets) {
      locations.set(bullet.id, { section: "extras", title: entry.title });
    }
  }
  return locations;
}

export function collectSourceBulletIds(source: SourceMaterial): Set<string> {
  return new Set(collectSourceBulletLocations(source).keys());
}

// Containers are identified by their heading facts (org + role / name /
// title): resume positions carry no ids of their own, and the pipeline
// requires these fields verbatim from the source, so equal strings mean the
// same container. A model-mangled heading simply fails to match and the
// bullet is flagged rather than moved.
function locationKey(location: SourceBulletLocation): string {
  switch (location.section) {
    case "work":
      return `work\u0000${location.org}\u0000${location.role}`;
    case "projects":
      return `projects\u0000${location.name}`;
    case "extras":
      return `extras\u0000${location.title}`;
  }
}

interface ResumeContainer {
  key: string;
  bullets: ResumeBullet[];
  at: Omit<ProvenanceFlag, "text" | "sourceId" | "reason" | "bulletIndex">;
}

// Placement is judged strictly for work (org + role are prompt-pinned
// verbatim, and a bullet under the wrong role misattributes the
// accomplishment) and across sections. Within projects/extras the entry
// heading may be legitimately reworded (see the sample fixtures' extras
// titles), so a same-section heading mismatch is tolerated rather than
// false-flagged.
function isPlacedCorrectly(
  location: SourceBulletLocation,
  container: ResumeContainer,
): boolean {
  if (location.section !== container.at.section) return false;
  if (location.section !== "work") return true;
  return locationKey(location) === container.key;
}

function resumeContainers(resume: Resume): ResumeContainer[] {
  const containers: ResumeContainer[] = [];
  resume.work.forEach((entry, entryIndex) => {
    entry.positions.forEach((position, positionIndex) => {
      containers.push({
        key: locationKey({
          section: "work",
          org: entry.org,
          role: position.role,
        }),
        bullets: position.bullets,
        at: {
          section: "work",
          entryIndex,
          positionIndex,
          entryLabel: `${entry.org} — ${position.role}`,
        },
      });
    });
  });
  resume.projects.forEach((entry, entryIndex) => {
    containers.push({
      key: locationKey({ section: "projects", name: entry.name }),
      bullets: entry.bullets,
      at: { section: "projects", entryIndex, entryLabel: entry.name },
    });
  });
  resume.extras.forEach((entry, entryIndex) => {
    containers.push({
      key: locationKey({ section: "extras", title: entry.title }),
      bullets: entry.bullets,
      at: { section: "extras", entryIndex, entryLabel: entry.title },
    });
  });
  return containers;
}

/**
 * The anti-embellishment backstop: independent of what the LLM was told,
 * every resume bullet must trace to a real source bullet — and sit under the
 * position or entry that source bullet belongs to (a bullet under the wrong
 * role misattributes the accomplishment). Offending bullets are flagged for
 * user review.
 */
export function checkProvenance(
  resume: Resume,
  source: SourceMaterial,
): ProvenanceFlag[] {
  const locations = collectSourceBulletLocations(source);
  const flags: ProvenanceFlag[] = [];
  for (const container of resumeContainers(resume)) {
    container.bullets.forEach((bullet, bulletIndex) => {
      const location =
        bullet.sourceId === undefined
          ? undefined
          : locations.get(bullet.sourceId);
      const reason: ProvenanceReason | null =
        bullet.sourceId === undefined
          ? "missing-source-id"
          : location === undefined
            ? "unknown-source-id"
            : !isPlacedCorrectly(location, container)
              ? "misplaced"
              : null;
      if (reason !== null) {
        flags.push({
          ...container.at,
          bulletIndex,
          text: bullet.text,
          sourceId: bullet.sourceId,
          reason,
        });
      }
    });
  }
  return flags;
}

/**
 * Fold a skill keyword to a comparison token: lowercase, keep only
 * `[a-z0-9+#]`, drop everything else. So "Node.js"/"NodeJS"→"nodejs" and
 * "CI/CD"→"cicd" compare equal, while `+`/`#` are kept so C / C++ / C# stay
 * distinct.
 */
export function normalizeSkillToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9+#]/g, "");
}

/**
 * Every skill token the source vouches for: normalized keywords from
 * `source.skills[].keywords` unioned with every bullet's `skills[]` tags
 * (work positions, projects, extras). This is the vocabulary a resume's skill
 * keywords must draw from.
 */
export function collectSourceSkillVocabulary(
  source: SourceMaterial,
): Set<string> {
  const vocabulary = new Set<string>();
  const add = (keyword: string) => {
    const token = normalizeSkillToken(keyword);
    if (token !== "") vocabulary.add(token);
  };
  for (const group of source.skills) {
    for (const keyword of group.keywords) add(keyword);
  }
  for (const entry of source.work) {
    for (const position of entry.positions) {
      for (const bullet of position.bullets) {
        for (const skill of bullet.skills) add(skill);
      }
    }
  }
  for (const entry of source.projects) {
    for (const bullet of entry.bullets) {
      for (const skill of bullet.skills) add(skill);
    }
  }
  for (const entry of source.extras) {
    for (const bullet of entry.bullets) {
      for (const skill of bullet.skills) add(skill);
    }
  }
  return vocabulary;
}

/** A resume skill keyword that isn't vouched for by the source material. */
export interface SkillProvenanceFlag {
  groupIndex: number;
  groupName: string;
  keywordIndex: number;
  keyword: string;
}

// "Amazon Web Services (AWS)" → ["Amazon Web Services", "AWS"].
const COMBINED_SKILL_FORM = /^(.+?)\s*\(([^)]+)\)$/;

/**
 * The skills counterpart to `checkProvenance`: independent of the prompt,
 * every resume skill keyword must trace to the source vocabulary. A keyword
 * passes when its normalized token is in the vocabulary; the combined
 * "Full (Acr)" form passes only when *both* parts pass individually — the
 * spelled-out-plus-acronym form is allowed exactly when the source contains
 * both, matching the prompt's promise. No stemming, no synonyms. Flags are
 * never persisted — recomputed everywhere, like bullet flags.
 */
export function checkSkillProvenance(
  resume: Resume,
  source: SourceMaterial,
): SkillProvenanceFlag[] {
  const vocabulary = collectSourceSkillVocabulary(source);
  const passes = (keyword: string): boolean => {
    const token = normalizeSkillToken(keyword);
    if (token !== "" && vocabulary.has(token)) return true;
    const combined = keyword.match(COMBINED_SKILL_FORM);
    return combined !== null && passes(combined[1]) && passes(combined[2]);
  };
  const flags: SkillProvenanceFlag[] = [];
  resume.skills.forEach((group, groupIndex) => {
    group.keywords.forEach((keyword, keywordIndex) => {
      if (!passes(keyword)) {
        flags.push({
          groupIndex,
          groupName: group.name,
          keywordIndex,
          keyword,
        });
      }
    });
  });
  return flags;
}

/**
 * Deterministically move bullets the LLM placed under the wrong position or
 * entry back to where their `sourceId` says they belong — `sourceId` is
 * ground truth for placement, so no judgment is involved. A bullet only
 * moves when its true container exists on the resume; otherwise it stays
 * put for `checkProvenance` to flag as "misplaced". Pure: returns a new
 * resume, the input is untouched.
 */
export function rehomeMisplacedBullets(
  resume: Resume,
  source: SourceMaterial,
): Resume {
  const locations = collectSourceBulletLocations(source);
  const rehomed = structuredClone(resume);
  const containers = resumeContainers(rehomed);
  const bulletsByKey = new Map<string, ResumeBullet[]>();
  for (const container of containers) {
    if (!bulletsByKey.has(container.key)) {
      bulletsByKey.set(container.key, container.bullets);
    }
  }
  for (const container of containers) {
    for (const bullet of [...container.bullets]) {
      if (bullet.sourceId === undefined) continue;
      const location = locations.get(bullet.sourceId);
      if (location === undefined || locationKey(location) === container.key) {
        continue;
      }
      const home = bulletsByKey.get(locationKey(location));
      if (home === undefined) continue;
      container.bullets.splice(container.bullets.indexOf(bullet), 1);
      home.push(bullet);
    }
  }
  return rehomed;
}
