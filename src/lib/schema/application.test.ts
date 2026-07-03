import { describe, expect, it } from "vitest";
import {
  APPLICATION_STATUSES,
  applicationStatusSchema,
  DEFAULT_APPLICATION_STATUS,
  isApplicationStatus,
} from "./application";

describe("application status set", () => {
  it("is the agreed pipeline, in order", () => {
    expect([...APPLICATION_STATUSES]).toEqual([
      "draft",
      "finalized",
      "applied",
      "interviewing",
      "offer",
      "rejected",
    ]);
  });

  it("defaults to draft (matching the DB column default)", () => {
    expect(DEFAULT_APPLICATION_STATUS).toBe("draft");
    expect(isApplicationStatus(DEFAULT_APPLICATION_STATUS)).toBe(true);
  });

  it("recognizes every member and rejects everything else", () => {
    for (const status of APPLICATION_STATUSES) {
      expect(isApplicationStatus(status)).toBe(true);
    }
    expect(isApplicationStatus("ghosted")).toBe(false);
    expect(isApplicationStatus("")).toBe(false);
    expect(isApplicationStatus("DRAFT")).toBe(false);
  });

  it("validates with the zod enum", () => {
    expect(applicationStatusSchema.safeParse("interviewing").success).toBe(true);
    expect(applicationStatusSchema.safeParse("nope").success).toBe(false);
  });

  it("keeps finalized in the set so the finalize action stays valid", () => {
    // lib/render/finalize.ts calls setApplicationStatus(_, _, "finalized").
    expect(isApplicationStatus("finalized")).toBe(true);
  });
});
