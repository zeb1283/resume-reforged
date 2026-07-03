import { beforeEach, describe, expect, it, vi } from "vitest";

// Wire-test the status action against mocked storage + cache: it must validate
// the status against the canonical set, route through the Storage interface,
// and revalidate every view that shows a status.
const { setApplicationStatus, revalidatePath } = vi.hoisted(() => ({
  setApplicationStatus: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({ setApplicationStatus })),
}));

const { setApplicationStatusAction } = await import("./actions");

beforeEach(() => {
  setApplicationStatus.mockReset();
  setApplicationStatus.mockResolvedValue(undefined);
  revalidatePath.mockReset();
});

describe("setApplicationStatusAction", () => {
  it("validates, updates storage, and revalidates the affected paths", async () => {
    const result = await setApplicationStatusAction(
      "platform-engineer",
      "acme-sre",
      "applied",
    );

    expect(result).toEqual({ ok: true, status: "applied" });
    expect(setApplicationStatus).toHaveBeenCalledWith(
      "platform-engineer",
      "acme-sre",
      "applied",
    );
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/groups/platform-engineer");
    expect(revalidatePath).toHaveBeenCalledWith(
      "/groups/platform-engineer/acme-sre",
    );
  });

  it("rejects an unknown status without touching storage", async () => {
    const result = await setApplicationStatusAction("g", "a", "ghosted");

    expect(result.ok).toBe(false);
    expect(setApplicationStatus).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("surfaces a storage error without revalidating", async () => {
    setApplicationStatus.mockRejectedValue(new Error("Application not found"));

    const result = await setApplicationStatusAction("g", "a", "offer");

    expect(result).toEqual({ ok: false, error: "Application not found" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
