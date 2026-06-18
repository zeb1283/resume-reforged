import { NextRequest, NextResponse } from "next/server";

import { renderResume } from "@/lib/render/resume";
import { TypstCompileError } from "@/lib/render/typst";
import { parseResume } from "@/lib/schema/resume";

// POST a resume YAML document, get back the rendered PDF. Validation and
// page-count metadata travel in headers so the body stays raw PDF bytes for
// <object>/<iframe> embedding and download alike.
export async function POST(request: NextRequest) {
  const text = await request.text();
  const parsed = parseResume(text);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: "Invalid resume document", issues: parsed.issues },
      { status: 400 },
    );
  }

  try {
    const { pdf, pageCount, exceedsOnePage, warnings } = renderResume(
      parsed.data,
    );
    const headers = new Headers({
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="resume.pdf"',
      "X-Page-Count": String(pageCount),
      "X-Exceeds-One-Page": String(exceedsOnePage),
    });
    if (warnings.length > 0) {
      // Header values must be ISO-8859-1; warnings may quote user text.
      headers.set(
        "X-Render-Warnings",
        encodeURIComponent(JSON.stringify(warnings)),
      );
    }
    return new NextResponse(new Uint8Array(pdf), { headers });
  } catch (error) {
    if (error instanceof TypstCompileError) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }
    // Unexpected failure (e.g. the Typst native addon misbehaving). Return a
    // clean JSON body so clients always get a parseable error instead of a
    // bare 500, while still logging the full cause for debugging.
    console.error("Unexpected render failure:", error);
    return NextResponse.json(
      { error: "Rendering failed unexpectedly. Please try again." },
      { status: 500 },
    );
  }
}
