import { describe, expect, it } from "vitest";
import { maskApiKey } from "./mask";

describe("maskApiKey", () => {
  it("keeps a short prefix and the last 4 characters", () => {
    expect(maskApiKey("sk-ant-api03-abcdefghijklmnop1234")).toBe(
      "sk-ant-…1234",
    );
  });

  it("never reveals characters of very short keys", () => {
    expect(maskApiKey("secret")).toBe("••••••");
  });

  it("does not echo the full key back", () => {
    const key = "sk-ant-api03-abcdefghijklmnop1234";
    expect(maskApiKey(key)).not.toContain(key.slice(7, -4));
  });
});
