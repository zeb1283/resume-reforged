import { describe, expect, it } from "vitest";
import { z } from "zod";
import { parseYaml } from "@/lib/schema/yaml";
import { sourceMaterialSchema } from "@/lib/schema/source";
import { formatPath, issuesToDiagnostics } from "./diagnostics";

describe("issuesToDiagnostics", () => {
  it("maps a ranged issue to an error diagnostic at that range", () => {
    const diagnostics = issuesToDiagnostics(
      [{ message: "boom", range: [3, 7] }],
      20,
    );
    expect(diagnostics).toEqual([
      { from: 3, to: 7, severity: "error", message: "boom" },
    ]);
  });

  it("prefixes the message with the issue path", () => {
    const diagnostics = issuesToDiagnostics(
      [
        {
          message: "expected string",
          path: ["work", 0, "bullets", 2, "id"],
          range: [5, 9],
        },
      ],
      20,
    );
    expect(diagnostics[0].message).toBe(
      "work[0].bullets[2].id: expected string",
    );
  });

  it("falls back to a point at the document start when range is absent", () => {
    const diagnostics = issuesToDiagnostics([{ message: "boom" }], 20);
    expect(diagnostics[0]).toMatchObject({ from: 0, to: 0 });
  });

  it("clamps ranges to the document length", () => {
    // Unclosed-collection syntax errors point at end-of-input: range[0] can
    // equal text.length, and yaml's pos can run one past it.
    const diagnostics = issuesToDiagnostics(
      [{ message: "unclosed", range: [10, 11] }],
      10,
    );
    expect(diagnostics[0]).toMatchObject({ from: 10, to: 10 });
  });

  it("stays in bounds for a real unclosed-collection parse error", () => {
    const text = "basics: {name: [";
    const result = parseYaml(text, sourceMaterialSchema);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    for (const diagnostic of issuesToDiagnostics(result.issues, text.length)) {
      expect(diagnostic.from).toBeGreaterThanOrEqual(0);
      expect(diagnostic.to).toBeLessThanOrEqual(text.length);
      expect(diagnostic.from).toBeLessThanOrEqual(diagnostic.to);
    }
  });

  it("produces positioned diagnostics for schema violations", () => {
    const text = "basics:\n  name: Jane Doe\n  email: not-an-email\n";
    const result = parseYaml(text, sourceMaterialSchema);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const diagnostics = issuesToDiagnostics(result.issues, text.length);
    const emailDiagnostic = diagnostics.find((d) =>
      d.message.startsWith("basics.email:"),
    );
    expect(emailDiagnostic).toBeDefined();
    // The range covers the offending value, not the start of the document.
    expect(emailDiagnostic!.from).toBe(text.indexOf("not-an-email"));
  });

  it("returns no diagnostics for a valid document", () => {
    const text = "value: ok\n";
    const result = parseYaml(text, z.strictObject({ value: z.string() }));
    expect(result.ok).toBe(true);
  });
});

describe("formatPath", () => {
  it("joins keys with dots and indexes with brackets", () => {
    expect(formatPath(["work", 0, "bullets", 12, "id"])).toBe(
      "work[0].bullets[12].id",
    );
    expect(formatPath(["basics"])).toBe("basics");
    expect(formatPath([0, "name"])).toBe("[0].name");
  });
});
