import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { streamTailoredResume } from "@/lib/llm/pipeline";
import { resolveLanguageModel } from "@/lib/llm/registry";
import { freshKeywords } from "@/lib/schema/keywords";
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

  const storage = await getStorage();
  const resolved = await resolveLanguageModel(storage, provider, model);
  if (!resolved.ok) return badRequest(resolved.error);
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

  const [jobDescription, sourceText, baseText, jobKeywords] =
    await Promise.all([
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

  const handle = streamTailoredResume({
    model: resolved.model,
    source: source.data,
    jobDescription,
    baseResume,
    // Stale keywords describe a different JD and must not steer tailoring.
    keywords: freshKeywords(jobKeywords, jobDescription),
    meta: { group: group.slug, role: group.name, job: application.slug },
  });

  const encoder = new TextEncoder();
  const line = (value: unknown) =>
    encoder.encode(`${JSON.stringify(value)}\n`);

  // Generation deliberately runs to completion and saves even if the client
  // disconnects (owner's call, 2026-11-17): the result lands as a revision and
  // shows on the next visit. Once the response is cancelled, enqueue/close
  // throw, so `send` swallows those errors — otherwise the first post-cancel
  // partial would abort the loop and skip the save.
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const send = (value: unknown) => {
        if (!open) return;
        try {
          controller.enqueue(line(value));
        } catch {
          open = false;
        }
      };
      try {
        for await (const partial of handle.partials) {
          send({ type: "partial", object: partial });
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
          send({
            type: "error",
            message: "Generated resume failed validation on save.",
          });
        } else {
          send({
            type: "done",
            provenance: result.provenance,
            skillFlags: result.skillFlags,
          });
        }
      } catch (error) {
        send({
          type: "error",
          message:
            error instanceof Error
              ? error.message
              : "Generation failed unexpectedly.",
        });
      }
      if (open) {
        try {
          controller.close();
        } catch {
          // Already cancelled by the client.
        }
      }
    },
  });

  return new NextResponse(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}
