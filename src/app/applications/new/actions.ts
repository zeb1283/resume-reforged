"use server";

import { revalidatePath } from "next/cache";
import { getStorage } from "@/lib/storage";

export interface NewApplicationInput {
  /** "branch": use an existing group's base; "new-group": create the group first. */
  mode: "branch" | "new-group";
  groupSlug?: string;
  groupName?: string;
  company: string;
  title: string;
  jobDescription: string;
  /**
   * M25: "ai" starts with no resume.yaml (the tailor panel offers "Generate
   * resume"; the group base still feeds /api/tailor as context); "manual"
   * branches the group base when it has one.
   */
  creationMode: "ai" | "manual";
}

export type CreateApplicationResult =
  | { ok: true; groupSlug: string; appSlug: string }
  | { ok: false; error: string };

export async function createApplicationAction(
  input: NewApplicationInput,
): Promise<CreateApplicationResult> {
  const company = input.company.trim();
  const title = input.title.trim();
  if (company === "") return { ok: false, error: "Company is required." };
  if (title === "") return { ok: false, error: "Job title is required." };
  // The job description is optional (M18 manual path): an application can be
  // created empty and the JD added later, or the resume edited by hand.
  if (input.mode === "branch" && !input.groupSlug) {
    return { ok: false, error: "Choose a group to branch from." };
  }

  const storage = await getStorage();
  try {
    const groupSlug =
      input.mode === "new-group"
        ? (await storage.createGroup(input.groupName ?? "")).slug
        : input.groupSlug!;
    const application = await storage.createApplication({
      groupSlug,
      company,
      title,
      jobDescription: input.jobDescription,
      seedFromBase: input.creationMode === "manual",
    });
    revalidatePath("/");
    return {
      ok: true,
      groupSlug: application.groupSlug,
      appSlug: application.slug,
    };
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not create the application.",
    };
  }
}
