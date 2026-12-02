import { describe, expect, it } from "vitest";
import { checkLocalRequest } from "./request-guard";

function req(
  overrides: Partial<Parameters<typeof checkLocalRequest>[0]> = {},
) {
  return checkLocalRequest({
    method: "GET",
    host: "localhost:3000",
    origin: null,
    secFetchSite: null,
    ...overrides,
  });
}

describe("checkLocalRequest", () => {
  it.each(["localhost:3000", "127.0.0.1:3000", "[::1]:3000", "localhost"])(
    "allows loopback host %s",
    (host) => {
      expect(req({ host })).toEqual({ ok: true });
      expect(req({ host, method: "POST" })).toEqual({ ok: true });
    },
  );

  it("rejects a non-loopback host even for GET (DNS rebinding)", () => {
    expect(req({ host: "evil.test:3000" }).ok).toBe(false);
    expect(
      req({ host: "evil.test:3000", origin: "http://evil.test:3000", method: "POST" }).ok,
    ).toBe(false);
  });

  it("rejects a missing Host", () => {
    expect(req({ host: null }).ok).toBe(false);
  });

  it("rejects a POST with a cross-host Origin", () => {
    expect(req({ method: "POST", origin: "http://evil.test" }).ok).toBe(false);
    expect(req({ method: "POST", origin: "http://localhost:4000" }).ok).toBe(false);
    expect(req({ method: "POST", origin: "null" }).ok).toBe(false);
  });

  it("allows a POST with a same-host Origin", () => {
    expect(req({ method: "POST", origin: "http://localhost:3000" })).toEqual({ ok: true });
  });

  it("allows a POST with no Origin (non-browser client)", () => {
    expect(req({ method: "POST" })).toEqual({ ok: true });
  });

  it("rejects Sec-Fetch-Site: cross-site on POST, allows it on GET", () => {
    expect(req({ method: "POST", secFetchSite: "cross-site" }).ok).toBe(false);
    expect(req({ method: "POST", secFetchSite: "same-site" }).ok).toBe(false);
    expect(req({ secFetchSite: "cross-site" })).toEqual({ ok: true });
    expect(req({ method: "HEAD", secFetchSite: "cross-site" })).toEqual({ ok: true });
  });

  it.each(["same-origin", "none"])("allows Sec-Fetch-Site: %s on POST", (site) => {
    expect(req({ method: "POST", secFetchSite: site })).toEqual({ ok: true });
  });
});
