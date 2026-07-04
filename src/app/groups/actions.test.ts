import { beforeEach, describe, expect, it, vi } from "vitest";

// Wire-test the status action against mocked storage + cache: it must validate
// the status against the canonical set, route through the Storage interface,
// and revalidate every view that shows a status.
const {
  setApplicationStatus,
  renameGroup,
  updateApplicationDetails,
  saveJobDescription,
  revalidatePath,
} = vi.hoisted(() => ({
  setApplicationStatus: vi.fn(),
  renameGroup: vi.fn(),
  updateApplicationDetails: vi.fn(),
  saveJobDescription: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({
    setApplicationStatus,
    renameGroup,
    updateApplicationDetails,
    saveJobDescription,
  })),
}));

const {
  setApplicationStatusAction,
  renameGroupAction,
  updateApplicationDetailsAction,
  updateJobDescriptionAction,
} = await import("./actions");

beforeEach(() => {
  setApplicationStatus.mockReset();
  setApplicationStatus.mockResolvedValue(undefined);
  renameGroup.mockReset();
  renameGroup.mockResolvedValue(undefined);
  updateApplicationDetails.mockReset();
  updateApplicationDetails.mockResolvedValue(undefined);
  saveJobDescription.mockReset();
  saveJobDescription.mockResolvedValue(undefined);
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

describe("renameGroupAction", () => {
  it("renames via storage and revalidates the dashboard and group page", async () => {
    const result = await renameGroupAction("platform-engineer", "Infra");

    expect(result).toEqual({ ok: true });
    expect(renameGroup).toHaveBeenCalledWith("platform-engineer", "Infra");
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/groups/platform-engineer");
  });

  it("surfaces a storage error without revalidating", async () => {
    renameGroup.mockRejectedValue(new Error("Group not found: nope"));

    const result = await renameGroupAction("nope", "Infra");

    expect(result).toEqual({ ok: false, error: "Group not found: nope" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("updateApplicationDetailsAction", () => {
  it("updates via storage and revalidates every view showing the details", async () => {
    const result = await updateApplicationDetailsAction(
      "platform-engineer",
      "acme-sre",
      "Acme Inc",
      "Senior SRE",
    );

    expect(result).toEqual({ ok: true });
    expect(updateApplicationDetails).toHaveBeenCalledWith(
      "platform-engineer",
      "acme-sre",
      { company: "Acme Inc", title: "Senior SRE" },
    );
    expect(revalidatePath).toHaveBeenCalledWith("/");
    expect(revalidatePath).toHaveBeenCalledWith("/groups/platform-engineer");
    expect(revalidatePath).toHaveBeenCalledWith(
      "/groups/platform-engineer/acme-sre",
    );
  });

  it("surfaces a storage error without revalidating", async () => {
    updateApplicationDetails.mockRejectedValue(
      new Error("Company and title must not be empty"),
    );

    const result = await updateApplicationDetailsAction("g", "a", "", "");

    expect(result).toEqual({
      ok: false,
      error: "Company and title must not be empty",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});

describe("updateJobDescriptionAction", () => {
  it("rewrites job.md via storage and revalidates the application page", async () => {
    const result = await updateJobDescriptionAction(
      "platform-engineer",
      "acme-sre",
      "new jd",
    );

    expect(result).toEqual({ ok: true });
    expect(saveJobDescription).toHaveBeenCalledWith(
      "platform-engineer",
      "acme-sre",
      "new jd",
    );
    expect(revalidatePath).toHaveBeenCalledWith(
      "/groups/platform-engineer/acme-sre",
    );
  });

  it("surfaces a storage error without revalidating", async () => {
    saveJobDescription.mockRejectedValue(
      new Error("Application not found: g/a"),
    );

    const result = await updateJobDescriptionAction("g", "a", "jd");

    expect(result).toEqual({ ok: false, error: "Application not found: g/a" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });
});
