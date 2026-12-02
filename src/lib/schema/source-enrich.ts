import { isSeq } from "yaml";
import { normalizeSkillToken } from "./skill-token";
import {
  sourceBullets,
  sourceMaterialSchema,
  type SourceMaterial,
} from "./source";
import { parseYaml } from "./yaml";

// M23 coverage → source: claim a missing JD keyword into the *saved* source
// material — quick-add it to a skills group or tag an existing bullet. Pure and
// client-safe (yaml + zod only); document-mode edits so comments/ordering
// survive. Targets are re-verified at apply time, like source-intake.ts; the
// caller saves the returned text through storage so revisions record.

/** A skills group by position, re-verified by name at apply time. */
export interface SkillGroupTarget {
  index: number;
  name: string;
}

/** A source bullet the user can tag, for the picker (id drives the mutation). */
export interface SourceBulletRef {
  id: string;
  text: string;
  /** Human label of the bullet's container, e.g. "Northwind Cloud — SRE". */
  container: string;
}

export type AppendResult =
  | { ok: true; text: string; added: boolean }
  | { ok: false; error: string };

const GROUP_GONE =
  "That skills group no longer matches the saved source material — reopen the claim and pick it again.";
const SOURCE_INVALID =
  "The saved source material is invalid — fix it in the editor first.";

/** Every skills group in the source, in document order. */
export function listSkillGroups(source: SourceMaterial): SkillGroupTarget[] {
  return source.skills.map((group, index) => ({ index, name: group.name }));
}

/** Every source bullet (work/projects/extras) with a container label. */
export function listSourceBullets(source: SourceMaterial): SourceBulletRef[] {
  return sourceBullets(source).map(({ bullet, label }) => ({
    id: bullet.id,
    text: bullet.text,
    container: label,
  }));
}

/**
 * Append `keyword` to a skills group's `keywords` list. Idempotent: if the
 * group already contains the keyword's normalized form, the text is returned
 * unchanged with `added: false`. The group index + name are re-verified so a
 * source changed since the picker was built fails loudly.
 */
export function appendSkillKeyword(
  text: string,
  target: SkillGroupTarget,
  keyword: string,
): AppendResult {
  const cleaned = keyword.trim();
  if (cleaned === "") return { ok: false, error: "No keyword to add." };

  const parsed = parseYaml(text, sourceMaterialSchema);
  if (!parsed.ok) return { ok: false, error: SOURCE_INVALID };
  const source = parsed.data;

  const group = source.skills[target.index];
  if (!group || group.name !== target.name) {
    return { ok: false, error: GROUP_GONE };
  }

  const wanted = normalizeSkillToken(cleaned);
  const present = group.keywords.some(
    (existing) => normalizeSkillToken(existing) === wanted,
  );
  if (present) return { ok: true, text, added: false };

  const doc = parsed.doc;
  doc.addIn(["skills", target.index, "keywords"], cleaned);
  return { ok: true, text: String(doc), added: true };
}

/**
 * Add `keyword` to an existing source bullet's `skills` tags, located by id
 * anywhere in work/projects/extras. Idempotent on the normalized form; when the
 * bullet has no `skills` key yet, one is materialized as a flow seq (matching
 * the hand-authored style, like appendSourceBullets).
 */
export function appendBulletSkillTag(
  text: string,
  bulletId: string,
  keyword: string,
): AppendResult {
  const cleaned = keyword.trim();
  if (cleaned === "") return { ok: false, error: "No keyword to add." };

  const parsed = parseYaml(text, sourceMaterialSchema);
  if (!parsed.ok) return { ok: false, error: SOURCE_INVALID };
  const source = parsed.data;

  // Locate the bullet by id (first match, document order).
  const visit = sourceBullets(source).find((v) => v.bullet.id === bulletId);
  if (!visit) {
    return {
      ok: false,
      error: `No bullet with id "${bulletId}" in the saved source material.`,
    };
  }
  const skillsPath = [...visit.path, "skills"];

  const wanted = normalizeSkillToken(cleaned);
  const present = visit.bullet.skills.some(
    (existing) => normalizeSkillToken(existing) === wanted,
  );
  if (present) return { ok: true, text, added: false };

  const doc = parsed.doc;
  // `skills` is schema-defaulted, so the key may be absent — materialize a
  // flow seq before appending (match the hand-authored [A, B] style).
  if (doc.getIn(skillsPath) == null) {
    const node = doc.createNode([]);
    if (isSeq(node)) node.flow = true;
    doc.setIn(skillsPath, node);
  }
  doc.addIn(skillsPath, cleaned);
  return { ok: true, text: String(doc), added: true };
}
