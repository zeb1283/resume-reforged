import { beforeEach, describe, expect, it, vi } from "vitest";

// Wire-test the status action against mocked storage + cache: it must validate
// the status against the canonical set, route through the Storage interface,
// and revalidate every view that shows a status.
const {
  setApplicationStatus,
  renameGroup,
  updateApplicationDetails,
  saveJobDescription,
  getGroup,
  getBaseYaml,
  getSourceYaml,
  saveBaseYaml,
  revalidatePath,
} = vi.hoisted(() => ({
  setApplicationStatus: vi.fn(),
  renameGroup: vi.fn(),
  updateApplicationDetails: vi.fn(),
  saveJobDescription: vi.fn(),
  getGroup: vi.fn(),
  getBaseYaml: vi.fn(),
  getSourceYaml: vi.fn(),
  saveBaseYaml: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({
    setApplicationStatus,
    renameGroup,
    updateApplicationDetails,
    saveJobDescription,
    getGroup,
    getBaseYaml,
    getSourceYaml,
    saveBaseYaml,
  })),
}));

const {
  setApplicationStatusAction,
  renameGroupAction,
  updateApplicationDetailsAction,
  updateJobDescriptionAction,
  createBaseFromSourceAction,
} = await import("./actions");

const VALID_SOURCE = `basics:
  name: Avery Chen
skills:
  - name: Languages
    keywords: [Go, TypeScript]
`;

beforeEach(() => {
  setApplicationStatus.mockReset();
  setApplicationStatus.mockResolvedValue(undefined);
  renameGroup.mockReset();
  renameGroup.mockResolvedValue(undefined);
  updateApplicationDetails.mockReset();
  updateApplicationDetails.mockResolvedValue(undefined);
  saveJobDescription.mockReset();
  saveJobDescription.mockResolvedValue(undefined);
  getGroup.mockReset();
  getGroup.mockResolvedValue({ slug: "platform-engineer", name: "Platform Engineer" });
  getBaseYaml.mockReset();
  getBaseYaml.mockResolvedValue(null);
  getSourceYaml.mockReset();
  getSourceYaml.mockResolvedValue(VALID_SOURCE);
  saveBaseYaml.mockReset();
  saveBaseYaml.mockResolvedValue({ ok: true, revision: {} });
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

describe("createBaseFromSourceAction", () => {
  it("seeds base.yaml from source material and revalidates", async () => {
    const result = await createBaseFromSourceAction("platform-engineer");

    expect(result).toEqual({ ok: true });
    expect(saveBaseYaml).toHaveBeenCalledTimes(1);
    const [slug, yaml, message] = saveBaseYaml.mock.calls[0];
    expect(slug).toBe("platform-engineer");
    expect(message).toBe("Created from source material");
    // Seeded from source: basics carried, work empty, meta stamped.
    expect(yaml).toContain("name: Avery Chen");
    expect(yaml).toContain("role: Platform Engineer");
    expect(yaml).toContain("work: []");
    expect(revalidatePath).toHaveBeenCalledWith("/groups/platform-engineer");
  });

  it("refuses when the group already has a base", async () => {
    getBaseYaml.mockResolvedValue("basics:\n  name: Avery Chen\n");

    const result = await createBaseFromSourceAction("platform-engineer");

    expect(result).toEqual({
      ok: false,
      error: "This group already has a base resume.",
    });
    expect(saveBaseYaml).not.toHaveBeenCalled();
  });

  it("errors on invalid source material without saving", async () => {
    getSourceYaml.mockResolvedValue("basics: {}\n");

    const result = await createBaseFromSourceAction("platform-engineer");

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("source material is invalid");
    expect(saveBaseYaml).not.toHaveBeenCalled();
  });

  it("errors when the group does not exist", async () => {
    getGroup.mockResolvedValue(null);

    const result = await createBaseFromSourceAction("nope");

    expect(result).toEqual({ ok: false, error: "Group not found." });
    expect(saveBaseYaml).not.toHaveBeenCalled();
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
