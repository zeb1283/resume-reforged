import { readFileSync } from "node:fs";
import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

// Force an unexpected (non-Typst) failure inside renderResume to exercise the
// route's catch-all: it must return a parseable JSON 500, never a bare throw.
vi.mock("@/lib/render/resume", () => ({
  renderResume: () => {
    throw new Error("native addon exploded");
  },
}));

const { POST } = await import("./route");

const sampleYaml = readFileSync(
  new URL("../../../lib/schema/fixtures/resume.sample.yaml", import.meta.url),
  "utf8",
);

describe("POST /api/render — unexpected render failure", () => {
  it("returns a JSON 500 instead of throwing", async () => {
    const response = await POST(
      new NextRequest("http://localhost/api/render", {
        method: "POST",
        body: sampleYaml,
      }),
    );
    expect(response.status).toBe(500);
    const body = await response.json();
    expect(typeof body.error).toBe("string");
    expect(body.error).toMatch(/unexpectedly/i);
  });
});
