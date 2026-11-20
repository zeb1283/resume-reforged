import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { isKnownModel } from "@/lib/llm/models";
import { streamTailoredResume } from "@/lib/llm/pipeline";
import { getLanguageModel } from "@/lib/llm/registry";
import { hashText } from "@/lib/schema/keywords";
import { parseResume, type Resume } from "@/lib/schema/resume";
import { providerIdSchema } from "@/lib/schema/settings";
import { parseSourceMaterial } from "@/lib/schema/source";
import { getStorage } from "@/lib/storage";

const bodySchema = z.object({
  group: z.string().min(1),
  app: z.string().min(1),
  provider: providerIdSchema,
  model: z.string().min(1),
});

function badRequest(error: string) {
  return NextResponse.json({ error }, { status: 400 });
}

// POST { group, app, provider, model } → NDJSON stream:
//   {"type":"partial","object":…}   growing resume drafts, for progress UI
//   {"type":"done","provenance":…,"skillFlags":…}  after the save succeeds
//   {"type":"error","message":…}    generation/validation failure (no save)
export async function POST(request: NextRequest) {
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) {
    return badRequest("Invalid request body.");
  }
  const { group: groupSlug, app: appSlug, provider, model } = body.data;
  if (!isKnownModel(provider, model)) {
    return badRequest(`Unknown model "${model}" for provider ${provider}.`);
  }

  const storage = await getStorage();
  const [group, application] = await Promise.all([
    storage.getGroup(groupSlug),
    storage.getApplication(groupSlug, appSlug),
  ]);
  if (!group || !application) {
    return NextResponse.json(
      { error: "Application not found." },
      { status: 404 },
    );
  }

  const [settings, jobDescription, sourceText, baseText, jobKeywords] =
    await Promise.all([
      storage.getSettings(),
      storage.getJobDescription(groupSlug, appSlug),
      storage.getSourceYaml(),
      storage.getBaseYaml(groupSlug),
      storage.getJobKeywords(groupSlug, appSlug),
    ]);

  if (jobDescription.trim() === "") {
    return badRequest("This application has no job description.");
  }
  const source = parseSourceMaterial(sourceText);
  if (!source.ok) {
    return badRequest(
      "Your source material is invalid — fix it in the source editor first.",
    );
  }
  let baseResume: Resume | undefined;
  if (baseText !== null) {
    const base = parseResume(baseText);
    if (!base.ok) {
      return badRequest(
        "The group's base resume is invalid — fix it before tailoring.",
      );
    }
    baseResume = base.data;
  }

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

  // Stale keywords describe a different JD and must not steer tailoring — only
  // pass them when they were extracted from the current job.md.
  const keywords =
    jobKeywords && jobKeywords.jobHash === hashText(jobDescription)
      ? jobKeywords
      : undefined;

  const handle = streamTailoredResume({
    model: languageModel,
    source: source.data,
    jobDescription,
    baseResume,
    keywords,
    meta: { group: group.slug, role: group.name, job: application.slug },
  });

  const encoder = new TextEncoder();
  const line = (value: unknown) =>
    encoder.encode(`${JSON.stringify(value)}\n`);

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const partial of handle.partials) {
          controller.enqueue(line({ type: "partial", object: partial }));
        }
        const result = await handle.result;
        const saved = await storage.saveResumeYaml(
          groupSlug,
          appSlug,
          result.yaml,
          `Tailored with ${provider}/${model}`,
        );
        if (!saved.ok) {
          // Pipeline output is schema-validated, so this is unexpected.
          controller.enqueue(
            line({
              type: "error",
              message: "Generated resume failed validation on save.",
            }),
          );
        } else {
          controller.enqueue(
            line({
              type: "done",
              provenance: result.provenance,
              skillFlags: result.skillFlags,
            }),
          );
        }
      } catch (error) {
        controller.enqueue(
          line({
            type: "error",
            message:
              error instanceof Error
                ? error.message
                : "Generation failed unexpectedly.",
          }),
        );
      }
      controller.close();
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
