import { beforeEach, describe, expect, it, vi } from "vitest";

// Wire-test the coverage→source claim actions against mocked storage + cache:
// they run the pure document edit on the *saved* source, save through storage
// with a coverage message, and revalidate the edit page. Idempotent adds save
// nothing.
const { getSourceYaml, saveSourceYaml, revalidatePath } = vi.hoisted(() => ({
  getSourceYaml: vi.fn(),
  saveSourceYaml: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("next/cache", () => ({ revalidatePath }));
vi.mock("@/lib/storage", () => ({
  getStorage: vi.fn(async () => ({ getSourceYaml, saveSourceYaml })),
}));

const { addSourceSkillKeywordAction, addSourceBulletTagAction } = await import(
  "./enrich-actions"
);

const SOURCE = `basics:
  name: Avery Chen
work:
  - org: Northwind Cloud
    positions:
      - role: SRE
        start: "2022-03"
        bullets:
          - id: nw-cost
            text: Cut cloud spend 30%
skills:
  - name: Infrastructure
    keywords: [Terraform]
`;

beforeEach(() => {
  getSourceYaml.mockReset();
  getSourceYaml.mockResolvedValue(SOURCE);
  saveSourceYaml.mockReset();
  saveSourceYaml.mockResolvedValue({ ok: true, revision: {} });
  revalidatePath.mockReset();
});

describe("addSourceSkillKeywordAction", () => {
  it("adds the keyword, saves with a coverage message, revalidates", async () => {
    const result = await addSourceSkillKeywordAction(
      "platform-engineer",
      "acme-sre",
      { index: 0, name: "Infrastructure" },
      "Kubernetes",
    );

    expect(result).toEqual({ ok: true, added: true });
    expect(saveSourceYaml).toHaveBeenCalledTimes(1);
    const [text, message] = saveSourceYaml.mock.calls[0];
    expect(text).toContain("Kubernetes");
    expect(message).toBe(
      'Coverage: added "Kubernetes" to skills group "Infrastructure"',
    );
    expect(revalidatePath).toHaveBeenCalledWith(
      "/groups/platform-engineer/acme-sre/edit",
    );
  });

  it("saves nothing on an idempotent duplicate", async () => {
    const result = await addSourceSkillKeywordAction(
      "platform-engineer",
      "acme-sre",
      { index: 0, name: "Infrastructure" },
      "Terraform",
    );

    expect(result).toEqual({ ok: true, added: false });
    expect(saveSourceYaml).not.toHaveBeenCalled();
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("propagates a pure-edit error (stale group) without saving", async () => {
    const result = await addSourceSkillKeywordAction(
      "g",
      "a",
      { index: 0, name: "Gone" },
      "Kubernetes",
    );

    expect(result.ok).toBe(false);
    expect(saveSourceYaml).not.toHaveBeenCalled();
  });

  it("surfaces a save-validation failure", async () => {
    saveSourceYaml.mockResolvedValue({ ok: false, issues: [] });

    const result = await addSourceSkillKeywordAction(
      "g",
      "a",
      { index: 0, name: "Infrastructure" },
      "Kubernetes",
    );

    expect(result).toEqual({
      ok: false,
      error: "The updated source material failed validation.",
    });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects an invalid target without touching storage", async () => {
    const result = await addSourceSkillKeywordAction(
      "g",
      "a",
      { index: -1, name: "" },
      "Kubernetes",
    );

    expect(result.ok).toBe(false);
    expect(getSourceYaml).not.toHaveBeenCalled();
  });
});

describe("addSourceBulletTagAction", () => {
  it("tags the bullet, saves with a coverage message, revalidates", async () => {
    const result = await addSourceBulletTagAction(
      "platform-engineer",
      "acme-sre",
      "nw-cost",
      "FinOps",
    );

    expect(result).toEqual({ ok: true, added: true });
    const [text, message] = saveSourceYaml.mock.calls[0];
    expect(text).toContain("FinOps");
    expect(message).toBe('Coverage: tagged bullet "nw-cost" with "FinOps"');
    expect(revalidatePath).toHaveBeenCalledWith(
      "/groups/platform-engineer/acme-sre/edit",
    );
  });

  it("propagates an unknown-bullet error without saving", async () => {
    const result = await addSourceBulletTagAction("g", "a", "nope", "FinOps");

    expect(result.ok).toBe(false);
    expect(saveSourceYaml).not.toHaveBeenCalled();
  });
});
