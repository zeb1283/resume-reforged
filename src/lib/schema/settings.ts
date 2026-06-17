import { z } from "zod";

export const PROVIDER_IDS = ["anthropic", "openai", "google"] as const;
export const providerIdSchema = z.enum(PROVIDER_IDS);
export type ProviderId = z.infer<typeof providerIdSchema>;

export const defaultModelSchema = z.object({
  provider: providerIdSchema,
  model: z.string().min(1),
});

export type DefaultModel = z.infer<typeof defaultModelSchema>;

export const settingsSchema = z.object({
  apiKeys: z
    .object({
      anthropic: z.string().optional(),
      openai: z.string().optional(),
      google: z.string().optional(),
    })
    .default({}),
  /** Remembered provider/model default for tailoring generations. */
  defaultModel: defaultModelSchema.optional(),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});
