"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  appendBulletSkillTag,
  appendSkillKeyword,
  type SkillGroupTarget,
} from "@/lib/schema/source-enrich";
import { getStorage } from "@/lib/storage";

// M23: claim a missing coverage keyword into the *saved* source.yaml. Both
// actions run a pure document-mode edit and save through storage so a normal
// revision row records. Idempotent adds ("already there") save nothing and
// report `added: false`.
//
// Accepted gap: these operate on the saved source, so a source editor left
// dirty in another tab can't be seen from here — its next save could clobber
// this write. Revision history is the recovery path, same as every cross-tab
// write in the app.

export type EnrichResult =
  | { ok: true; added: boolean }
  | { ok: false; error: string };

const skillGroupTargetSchema = z.strictObject({
  index: z.number().int().min(0),
  name: z.string().min(1),
});

async function saveEnriched(
  groupSlug: string,
  appSlug: string,
  text: string,
  message: string,
): Promise<EnrichResult> {
  const storage = await getStorage();
  const saved = await storage.saveSourceYaml(text, message);
  if (!saved.ok) {
    return { ok: false, error: "The updated source material failed validation." };
  }
  revalidatePath(`/groups/${groupSlug}/${appSlug}/edit`);
  return { ok: true, added: true };
}

/** Add a keyword to a source skills group. */
export async function addSourceSkillKeywordAction(
  groupSlug: string,
  appSlug: string,
  target: SkillGroupTarget,
  keyword: string,
): Promise<EnrichResult> {
  const parsedTarget = skillGroupTargetSchema.safeParse(target);
  if (!parsedTarget.success || keyword.trim() === "") {
    return { ok: false, error: "Invalid claim payload." };
  }

  const storage = await getStorage();
  const text = await storage.getSourceYaml();
  const appended = appendSkillKeyword(text, parsedTarget.data, keyword);
  if (!appended.ok) return appended;
  if (!appended.added) return { ok: true, added: false };

  return saveEnriched(
    groupSlug,
    appSlug,
    appended.text,
    `Coverage: added "${keyword.trim()}" to skills group "${parsedTarget.data.name}"`,
  );
}

/** Add a keyword as a tag on an existing source bullet. */
export async function addSourceBulletTagAction(
  groupSlug: string,
  appSlug: string,
  bulletId: string,
  keyword: string,
): Promise<EnrichResult> {
  if (bulletId.trim() === "" || keyword.trim() === "") {
    return { ok: false, error: "Invalid claim payload." };
  }

  const storage = await getStorage();
  const text = await storage.getSourceYaml();
  const appended = appendBulletSkillTag(text, bulletId, keyword);
  if (!appended.ok) return appended;
  if (!appended.added) return { ok: true, added: false };

  return saveEnriched(
    groupSlug,
    appSlug,
    appended.text,
    `Coverage: tagged bullet "${bulletId}" with "${keyword.trim()}"`,
  );
}
