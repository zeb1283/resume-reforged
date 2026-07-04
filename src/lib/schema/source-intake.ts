import { isMap, isSeq } from "yaml";
import { z } from "zod";
import { sourceMaterialSchema, type SourceMaterial } from "./source";
import { parseYaml } from "./yaml";

// M16 source intake: turn LLM-drafted (then user-edited) bullets into source
// bullets appended to an existing container. Everything here is pure and
// client-safe (zod + yaml only) — ids are minted here, never by the model.

/** A drafted bullet awaiting acceptance — no id yet; ids are minted on append. */
export const draftBulletSchema = z.strictObject({
  text: z.string().min(1),
  skills: z.array(z.string()),
});
export type DraftBullet = z.infer<typeof draftBulletSchema>;

/**
 * Where accepted bullets land. Indexes address the container; the heading
 * fields (org/role, name, title) are re-verified against the document at
 * accept time so a source edited since the picker was built fails loudly
 * instead of appending into the wrong container.
 */
export const intakeTargetSchema = z.discriminatedUnion("section", [
  z.strictObject({
    section: z.literal("work"),
    workIndex: z.number().int().min(0),
    positionIndex: z.number().int().min(0),
    org: z.string().min(1),
    role: z.string().min(1),
  }),
  z.strictObject({
    section: z.literal("projects"),
    index: z.number().int().min(0),
    name: z.string().min(1),
  }),
  z.strictObject({
    section: z.literal("extras"),
    index: z.number().int().min(0),
    title: z.string().min(1),
  }),
]);
export type IntakeTarget = z.infer<typeof intakeTargetSchema>;

export interface IntakeContainer {
  target: IntakeTarget;
  /** Work position still held (no end date) — drives verb tense in the prompt. */
  current: boolean;
}

export function intakeTargetLabel(target: IntakeTarget): string {
  switch (target.section) {
    case "work":
      return `${target.org} — ${target.role}`;
    case "projects":
      return target.name;
    case "extras":
      return target.title;
  }
}

/** Every bullet container in the source, in document order per section. */
export function listIntakeContainers(source: SourceMaterial): IntakeContainer[] {
  const containers: IntakeContainer[] = [];
  source.work.forEach((entry, workIndex) => {
    entry.positions.forEach((position, positionIndex) => {
      containers.push({
        target: {
          section: "work",
          workIndex,
          positionIndex,
          org: entry.org,
          role: position.role,
        },
        current: position.end === undefined,
      });
    });
  });
  source.projects.forEach((project, index) => {
    containers.push({
      target: { section: "projects", index, name: project.name },
      current: false,
    });
  });
  source.extras.forEach((extra, index) => {
    containers.push({
      target: { section: "extras", index, title: extra.title },
      current: false,
    });
  });
  return containers;
}

/**
 * Mint a stable bullet id from the bullet text: the first few words as a
 * lowercase slug, numbered past collisions. Must satisfy the source schema's
 * id shape (`^[a-z0-9][a-z0-9-]*$`) and be unique across the whole document.
 */
export function freshBulletId(
  text: string,
  used: ReadonlySet<string>,
): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word !== "");
  const slug = words.slice(0, 4).join("-").slice(0, 40) || "bullet";
  if (!used.has(slug)) return slug;
  for (let n = 2; ; n++) {
    const candidate = `${slug}-${n}`;
    if (!used.has(candidate)) return candidate;
  }
}

export type AppendBulletsResult =
  | { ok: true; text: string }
  | { ok: false; error: string };

const CONTAINER_GONE =
  "That container no longer matches the saved source material — reopen intake and pick it again.";

/**
 * Append drafted bullets (with fresh unique ids) to a container in the source
 * YAML. Document-mode edit: comments and ordering elsewhere in the file
 * survive untouched. Returns the new document text; nothing is written here —
 * the caller saves through storage so the normal revision path applies.
 */
export function appendSourceBullets(
  text: string,
  target: IntakeTarget,
  bullets: DraftBullet[],
): AppendBulletsResult {
  const cleaned = bullets
    .map((bullet) => ({
      text: bullet.text.trim(),
      skills: bullet.skills.map((s) => s.trim()).filter((s) => s !== ""),
    }))
    .filter((bullet) => bullet.text !== "");
  if (cleaned.length === 0) {
    return { ok: false, error: "No bullets to add." };
  }

  const parsed = parseYaml(text, sourceMaterialSchema);
  if (!parsed.ok) {
    return {
      ok: false,
      error:
        "The saved source material is invalid — fix it in the editor first.",
    };
  }
  const source = parsed.data;

  let bulletsPath: (string | number)[];
  if (target.section === "work") {
    const entry = source.work[target.workIndex];
    const position = entry?.positions[target.positionIndex];
    if (!entry || !position || entry.org !== target.org || position.role !== target.role) {
      return { ok: false, error: CONTAINER_GONE };
    }
    bulletsPath = [
      "work",
      target.workIndex,
      "positions",
      target.positionIndex,
      "bullets",
    ];
  } else if (target.section === "projects") {
    const project = source.projects[target.index];
    if (!project || project.name !== target.name) {
      return { ok: false, error: CONTAINER_GONE };
    }
    bulletsPath = ["projects", target.index, "bullets"];
  } else {
    const extra = source.extras[target.index];
    if (!extra || extra.title !== target.title) {
      return { ok: false, error: CONTAINER_GONE };
    }
    bulletsPath = ["extras", target.index, "bullets"];
  }

  const used = new Set<string>();
  for (const entry of source.work) {
    for (const position of entry.positions) {
      for (const bullet of position.bullets) used.add(bullet.id);
    }
  }
  for (const section of [source.projects, source.extras]) {
    for (const entry of section) {
      for (const bullet of entry.bullets) used.add(bullet.id);
    }
  }

  const doc = parsed.doc;
  // `bullets` is schema-defaulted, so the key may be absent (or `bullets:`
  // with an empty value) — materialize a sequence before appending.
  if (doc.getIn(bulletsPath) == null) {
    doc.setIn(bulletsPath, doc.createNode([]));
  }
  for (const bullet of cleaned) {
    const id = freshBulletId(bullet.text, used);
    used.add(id);
    const node = doc.createNode(
      bullet.skills.length > 0
        ? { id, text: bullet.text, skills: bullet.skills }
        : { id, text: bullet.text },
    );
    // Match the hand-authored style: skills as a flow seq ([A, B]).
    if (isMap(node)) {
      const skillsNode = node.get("skills");
      if (isSeq(skillsNode)) skillsNode.flow = true;
    }
    doc.addIn(bulletsPath, node);
  }

  return { ok: true, text: String(doc) };
}
