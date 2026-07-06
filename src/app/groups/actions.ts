"use server";

import { revalidatePath } from "next/cache";
import {
  type ApplicationStatus,
  applicationStatusSchema,
} from "@/lib/schema/application";
import { seedBaseResumeYaml } from "@/lib/schema/seed";
import { parseSourceMaterial } from "@/lib/schema/source";
import { getStorage } from "@/lib/storage";

export type CreateGroupResult =
  | { ok: true; slug: string }
  | { ok: false; error: string };

export type CreateBaseResult = { ok: true } | { ok: false; error: string };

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

/**
 * Manual (no-LLM) path: seed a group's first base resume from source material.
 * Refuses when the group already has a base so an existing one is never
 * clobbered; requires valid source material.
 */
export async function createBaseFromSourceAction(
  groupSlug: string,
): Promise<CreateBaseResult> {
  const storage = await getStorage();
  try {
    const group = await storage.getGroup(groupSlug);
    if (!group) return { ok: false, error: "Group not found." };
    if ((await storage.getBaseYaml(groupSlug)) !== null) {
      return { ok: false, error: "This group already has a base resume." };
    }
    const source = parseSourceMaterial(await storage.getSourceYaml());
    if (!source.ok) {
      return {
        ok: false,
        error:
          "Your source material is invalid — fix it in the source editor first.",
      };
    }
    const yaml = seedBaseResumeYaml(source.data, {
      group: group.slug,
      role: group.name,
    });
    const result = await storage.saveBaseYaml(
      groupSlug,
      yaml,
      "Created from source material",
    );
    if (!result.ok) {
      return { ok: false, error: "Could not create the base resume." };
    }
    revalidatePath("/");
    revalidatePath(`/groups/${groupSlug}`);
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not create the base resume.",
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
