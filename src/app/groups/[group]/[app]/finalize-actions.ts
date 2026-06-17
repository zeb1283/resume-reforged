"use server";

import { finalizeResume, type FinalizeResult } from "@/lib/render/finalize";
import {
  getStorage,
  promoteResumeToBase,
  type PromoteToBaseResult,
} from "@/lib/storage";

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
