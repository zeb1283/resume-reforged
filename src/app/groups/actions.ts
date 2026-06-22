"use server";

import { revalidatePath } from "next/cache";
import { getStorage } from "@/lib/storage";

export type CreateGroupResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

export type DeleteResult = { ok: true } | { ok: false; error: string };

export async function createGroupAction(
  name: string,
): Promise<CreateGroupResult> {
  const storage = await getStorage();
  try {
    const group = await storage.createGroup(name);
    revalidatePath("/");
    return { ok: true, slug: group.slug };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not create the group.",
    };
  }
}

export async function deleteGroupAction(slug: string): Promise<DeleteResult> {
  const storage = await getStorage();
  try {
    await storage.deleteGroup(slug);
    revalidatePath("/");
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not delete the group.",
    };
  }
}

export async function deleteApplicationAction(
  groupSlug: string,
  appSlug: string,
): Promise<DeleteResult> {
  const storage = await getStorage();
  try {
    await storage.deleteApplication(groupSlug, appSlug);
    revalidatePath("/");
    revalidatePath(`/groups/${groupSlug}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not delete the application.",
    };
  }
}
