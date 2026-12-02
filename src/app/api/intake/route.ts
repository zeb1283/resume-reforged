import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { draftSourceBullets } from "@/lib/llm/intake";
import { resolveLanguageModel } from "@/lib/llm/registry";
import { providerIdSchema } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { listSourceTopics } from "@/lib/schema/source-intake";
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
// skills, priority?, topic? }] }. Drafting only — the saved source is read for
// its topics but nothing is written; the accept step goes through the
// acceptIntakeBullets server action.
export async function POST(request: NextRequest) {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return badRequest("Invalid request body.");
  }
  const { provider, model, description, container } = body.data;

  const storage = await getStorage();
  const resolved = await resolveLanguageModel(storage, provider, model);
  if (!resolved.ok) return badRequest(resolved.error);

  // Topics are a nicety: an invalid source must not block drafting.
  const source = parseSourceMaterial(await storage.getSourceYaml());
  const topics = source.ok ? listSourceTopics(source.data) : [];

  try {
    const bullets = await draftSourceBullets({
      model: resolved.model,
      description,
      container,
      topics,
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
