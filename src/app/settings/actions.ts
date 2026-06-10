"use server";

import { revalidatePath } from "next/cache";
import { getStorage } from "@/lib/storage";

export async function saveAnthropicKey(formData: FormData): Promise<void> {
  const key = String(formData.get("apiKey") ?? "").trim();
  if (key === "") {
    return;
  }
  const storage = await getStorage();
  await storage.updateSettings({ apiKeys: { anthropic: key } });
  revalidatePath("/settings");
}

export async function removeAnthropicKey(): Promise<void> {
  const storage = await getStorage();
  await storage.updateSettings({ apiKeys: { anthropic: null } });
  revalidatePath("/settings");
}
