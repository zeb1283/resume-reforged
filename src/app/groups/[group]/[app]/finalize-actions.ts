"use server";

import { revalidatePath } from "next/cache";
import { finalizeResume, type FinalizeResult } from "@/lib/render/finalize";
import {
  getStorage,
  promoteResumeToBase,
  type PromoteToBaseResult,
} from "@/lib/storage";

export type CopyBaseResult = { ok: true } | { ok: false; error: string };

/**
 * Manual-path recovery (inverse of promoteResumeToBase): branch the group's
 * base into an application that was created before the group had a base, so it
 * gets a starting resume.yaml without an LLM. Guards that the application has
 * no resume yet and the group does have a base.
 */
export async function copyBaseToResumeAction(
  groupSlug: string,
  appSlug: string,
): Promise<CopyBaseResult> {
  const storage = await getStorage();
  try {
    if ((await storage.getResumeYaml(groupSlug, appSlug)) !== null) {
      return { ok: false, error: "This application already has a resume." };
    }
    const baseYaml = await storage.getBaseYaml(groupSlug);
    if (baseYaml === null) {
      return { ok: false, error: "This group has no base resume yet." };
    }
    const result = await storage.saveResumeYaml(
      groupSlug,
      appSlug,
      baseYaml,
      "Branched from group base",
    );
    if (!result.ok) {
      return {
        ok: false,
        error: "The group's base resume is invalid — fix it in the base editor first.",
      };
    }
    revalidatePath(`/groups/${groupSlug}/${appSlug}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function finalizeResumeAction(
  groupSlug: string,
  appSlug: string,
): Promise<FinalizeResult> {
  const storage = await getStorage();
  try {
    return await finalizeResume(storage, groupSlug, appSlug);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export async function promoteToBaseAction(
  groupSlug: string,
  appSlug: string,
): Promise<PromoteToBaseResult> {
  const storage = await getStorage();
  try {
    return await promoteResumeToBase(storage, groupSlug, appSlug);
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
