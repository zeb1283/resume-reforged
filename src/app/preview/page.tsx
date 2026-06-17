import { readFileSync } from "node:fs";
import path from "node:path";

import Link from "next/link";
import { PreviewClient } from "./preview-client";

// M1c demo page: renders the bundled fixtures through /api/render. M5a
// replaces the fixture picker with the resume editor as the YAML source.

const FIXTURE_DIR = path.join(process.cwd(), "src", "lib", "schema", "fixtures");

function fixture(name: string): string {
  return readFileSync(path.join(FIXTURE_DIR, name), "utf8");
}

export default function PreviewPage() {
  return (
    <main className="mx-auto flex max-w-5xl flex-col gap-6 p-8">
      <div>
        <Link
          href="/"
          className="text-muted-foreground text-sm hover:underline"
        >
          ← Dashboard
        </Link>
        <h1 className="text-2xl font-semibold">PDF preview</h1>
        <p className="text-muted-foreground">
          Sample resumes rendered to PDF in-process by Typst.
        </p>
      </div>
      <PreviewClient
        fixtures={{
          "Sample (one page)": fixture("resume.sample.yaml"),
          "Oversized (too long)": fixture("resume.oversized.yaml"),
        }}
      />
    </main>
  );
}
