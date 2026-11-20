import { beforeEach, describe, expect, it, vi } from "vitest";

// Wire-test createApplicationAction against mocked storage + cache. The job
// description is optional (M18): an empty JD must pass straight through to
// storage; company/title stay required.
const { createApplication, createGroup, revalidatePath } = vi.hoisted(() => ({
  createApplication: vi.fn(),
  createGroup: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({ createApplication, createGroup })),
}));

const { createApplicationAction } = await import("./actions");

beforeEach(() => {
  createApplication.mockReset();
  createApplication.mockResolvedValue({
    groupSlug: "platform-engineer",
    slug: "acme-sre",
  });
  createGroup.mockReset();
  createGroup.mockResolvedValue({ slug: "platform-engineer" });
  revalidatePath.mockReset();
});

describe("createApplicationAction", () => {
  it("accepts an empty job description and passes it through to storage", async () => {
    const result = await createApplicationAction({
      mode: "branch",
      groupSlug: "platform-engineer",
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "",
      creationMode: "manual",
    });

    expect(result).toEqual({
      ok: true,
      groupSlug: "platform-engineer",
      appSlug: "acme-sre",
    });
    expect(createApplication).toHaveBeenCalledWith({
      groupSlug: "platform-engineer",
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "",
      seedFromBase: true,
    });
    expect(revalidatePath).toHaveBeenCalledWith("/");
  });

  it("still requires company", async () => {
    const result = await createApplicationAction({
      mode: "branch",
      groupSlug: "platform-engineer",
      company: "  ",
      title: "SRE",
      jobDescription: "",
      creationMode: "manual",
    });

    expect(result).toEqual({ ok: false, error: "Company is required." });
    expect(createApplication).not.toHaveBeenCalled();
  });

  it("still requires a job title", async () => {
    const result = await createApplicationAction({
      mode: "branch",
      groupSlug: "platform-engineer",
      company: "Acme Corp",
      title: "",
      jobDescription: "",
      creationMode: "manual",
    });

    expect(result).toEqual({ ok: false, error: "Job title is required." });
    expect(createApplication).not.toHaveBeenCalled();
  });

  it("requires a group when branching", async () => {
    const result = await createApplicationAction({
      mode: "branch",
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "",
      creationMode: "manual",
    });

    expect(result).toEqual({
      ok: false,
      error: "Choose a group to branch from.",
    });
    expect(createApplication).not.toHaveBeenCalled();
  });

  it("AI creation mode skips seeding from the base (M25)", async () => {
    await createApplicationAction({
      mode: "branch",
      groupSlug: "platform-engineer",
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
      creationMode: "ai",
    });

    expect(createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ seedFromBase: false }),
    );
  });

  it("manual creation mode seeds from the base (M25)", async () => {
    await createApplicationAction({
      mode: "new-group",
      groupName: "Platform Engineer",
      company: "Acme Corp",
      title: "SRE",
      jobDescription: "jd",
      creationMode: "manual",
    });

    expect(createApplication).toHaveBeenCalledWith(
      expect.objectContaining({ seedFromBase: true }),
    );
  });
});
