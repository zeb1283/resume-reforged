import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { POST } from "./route";

function renderRequest(body: string): NextRequest {
  return new NextRequest("http://localhost/api/render", {
    method: "POST",
    body,
  });
}

const sampleYaml = readFileSync(
  new URL("../../../lib/schema/fixtures/resume.sample.yaml", import.meta.url),
  "utf8",
);
const oversizedYaml = readFileSync(
  new URL(
    "../../../lib/schema/fixtures/resume.oversized.yaml",
    import.meta.url,
  ),
  "utf8",
);

describe("POST /api/render", () => {
  it("returns a one-page PDF for the sample fixture", async () => {
    const response = await POST(renderRequest(sampleYaml));
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe("application/pdf");
    expect(response.headers.get("X-Page-Count")).toBe("1");
    expect(response.headers.get("X-Exceeds-One-Page")).toBe("false");
    const bytes = Buffer.from(await response.arrayBuffer());
    expect(bytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  });

  it("sets the one-page warning header for the oversized fixture", async () => {
    const response = await POST(renderRequest(oversizedYaml));
    expect(response.status).toBe(200);
    expect(response.headers.get("X-Exceeds-One-Page")).toBe("true");
    expect(Number(response.headers.get("X-Page-Count"))).toBeGreaterThan(1);
  });

  it("rejects invalid documents with structured issues", async () => {
    const response = await POST(renderRequest("basics:\n  name: 123\n"));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.error).toBe("Invalid resume document");
    expect(body.issues[0].path).toEqual(["basics", "name"]);
  });

  it("rejects YAML syntax errors", async () => {
    const response = await POST(renderRequest("basics: [unclosed"));
    expect(response.status).toBe(400);
    const body = await response.json();
    expect(body.issues.length).toBeGreaterThan(0);
  });
});
