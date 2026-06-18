import { readFileSync } from "node:fs";
import path from "node:path";

import { PageHeader } from "@/components/forge";
import { PreviewClient } from "./preview-client";

// M1c demo page: renders the bundled fixtures through /api/render. M5a
// replaces the fixture picker with the resume editor as the YAML source.

const FIXTURE_DIR = path.join(process.cwd(), "src", "lib", "schema", "fixtures");

function fixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), "utf8");
}

export default function PreviewPage() {
  return (
    <main className="flex-1 overflow-auto">
      <div className="mx-auto flex max-w-[960px] flex-col gap-5 px-8 py-9">
        <PageHeader
          title="PDF preview"
          description="Sample resumes rendered to PDF in-process by Typst."
        />
        <PreviewClient
          fixtures={{
            "Sample (one page)": fixture("resume.sample.yaml"),
            "Oversized (too long)": fixture("resume.oversized.yaml"),
          }}
        />
      </div>
    </main>
  );
}
