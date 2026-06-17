import { NextRequest, NextResponse } from "next/server";

import { getStorage } from "@/lib/storage";

// Serves a finalized PDF from an application's final/ dir for open/download.
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ group: string; app: string; file: string }> },
) {
  const { group, app, file } = await context.params;
  const storage = await getStorage();

  let pdf: Uint8Array | null;
  try {
    pdf = await storage.getFinalPdf(group, app, file);
  } catch {
    // Storage rejects unsafe file names; treat them as not found.
    pdf = null;
  }
  if (pdf === null) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${file}"`,
    },
  });
}
