"use server";

import { revalidatePath } from "next/cache";
import { isKnownModel } from "@/lib/llm/models";
import { providerIdSchema } from "@/lib/schema/settings";
import { getStorage } from "@/lib/storage";

export async function saveApiKey(formData: FormData): Promise<void> {
  const provider = providerIdSchema.parse(formData.get("provider"));
  const key = String(formData.get("apiKey") ?? "").trim();
  if (key === "") {
    return;
  }
  const storage = await getStorage();
  await storage.updateSettings({ apiKeys: { [provider]: key } });
  revalidatePath("/settings");
}

export async function removeApiKey(formData: FormData): Promise<void> {
  const provider = providerIdSchema.parse(formData.get("provider"));
  const storage = await getStorage();
  await storage.updateSettings({ apiKeys: { [provider]: null } });
  revalidatePath("/settings");
}

export async function saveDefaultModel(formData: FormData): Promise<void> {
  const value = String(formData.get("defaultModel") ?? "");
  const separator = value.indexOf(":");
  if (separator === -1) {
    return;
  }
  const provider = providerIdSchema.parse(value.slice(0, separator));
  const model = value.slice(separator + 1);
  if (!isKnownModel(provider, model)) {
    return;
  }
  const storage = await getStorage();
  await storage.updateSettings({ defaultModel: { provider, model } });
  revalidatePath("/settings");
}
