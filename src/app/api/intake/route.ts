import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { draftSourceBullets } from "@/lib/llm/intake";
import { isKnownModel } from "@/lib/llm/models";
import { getLanguageModel } from "@/lib/llm/registry";
import { providerIdSchema } from "@/lib/schema/settings";
import { getStorage } from "@/lib/storage";

const bodySchema = z.object({
  provider: providerIdSchema,
  model: z.string().min(1),
  description: z.string().min(1),
  container: z.object({
    section: z.enum(["work", "projects", "extras"]),
    label: z.string().min(1),
    current: z.boolean(),
  }),
});

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

// POST { provider, model, description, container } → { bullets: [{ text,
// skills }] }. Drafting only — nothing is saved; the accept step goes through
// the acceptIntakeBullets server action.
export async function POST(request: NextRequest) {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return badRequest("Invalid request body.");
  }
  const { provider, model, description, container } = body.data;
  if (!isKnownModel(provider, model)) {
    return badRequest(`Unknown model "${model}" for provider ${provider}.`);
  }

  const storage = await getStorage();
  const settings = await storage.getSettings();

  let languageModel;
  try {
    languageModel = getLanguageModel({
      provider,
      model,
      apiKey: settings.apiKeys[provider] ?? "",
    });
  } catch (error) {
    return badRequest(error instanceof Error ? error.message : String(error));
  }

  try {
    const bullets = await draftSourceBullets({
      model: languageModel,
      description,
      container,
    });
    return NextResponse.json({ bullets });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Drafting failed unexpectedly.",
      },
      { status: 502 },
    );
  }
}
