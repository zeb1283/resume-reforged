"use server";

import { revalidatePath } from "next/cache";
import {
  type ApplicationStatus,
  applicationStatusSchema,
} from "@/lib/schema/application";
import { getStorage } from "@/lib/storage";

export type CreateGroupResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

export type DeleteResult = { ok: true } | { ok: false; error: string };

export type SetStatusResult =
  | { ok: true; status: ApplicationStatus }
  | { ok: false; error: string };

export type UpdateResult = { ok: true } | { ok: false; error: string };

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

export async function renameGroupAction(
  slug: string,
  name: string,
): Promise<UpdateResult> {
  const storage = await getStorage();
  try {
    await storage.renameGroup(slug, name);
    revalidatePath("/");
    revalidatePath(`/groups/${slug}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not rename the group.",
    };
  }
}

export async function updateApplicationDetailsAction(
  groupSlug: string,
  appSlug: string,
  company: string,
  title: string,
): Promise<UpdateResult> {
  const storage = await getStorage();
  try {
    await storage.updateApplicationDetails(groupSlug, appSlug, {
      company,
      title,
    });
    revalidatePath("/");
    revalidatePath(`/groups/${groupSlug}`);
    revalidatePath(`/groups/${groupSlug}/${appSlug}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not update the application details.",
    };
  }
}

export async function updateJobDescriptionAction(
  groupSlug: string,
  appSlug: string,
  text: string,
): Promise<UpdateResult> {
  const storage = await getStorage();
  try {
    await storage.saveJobDescription(groupSlug, appSlug, text);
    revalidatePath(`/groups/${groupSlug}/${appSlug}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not update the job description.",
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

export async function setApplicationStatusAction(
  groupSlug: string,
  appSlug: string,
  status: string,
): Promise<SetStatusResult> {
  const parsed = applicationStatusSchema.safeParse(status);
  if (!parsed.success) {
    return { ok: false, error: `Unknown status “${status}”.` };
  }
  const storage = await getStorage();
  try {
    await storage.setApplicationStatus(groupSlug, appSlug, parsed.data);
    revalidatePath("/");
    revalidatePath(`/groups/${groupSlug}`);
    revalidatePath(`/groups/${groupSlug}/${appSlug}`);
    return { ok: true, status: parsed.data };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error ? error.message : "Could not update the status.",
    };
  }
}
