/**
 * Local-only request guard (M29). v1 has no auth, so the trust boundary is
 * "only this machine's browser, on this app's own pages, may drive the server":
 *
 * 1. Host allowlist — the `Host` header's hostname must be loopback
 *    (`localhost`, `127.0.0.1`, `[::1]`, any port). Defeats DNS rebinding,
 *    where `evil.test` re-resolves to 127.0.0.1 and Origin == Host.
 * 2. Cross-site writes — for non-GET/HEAD requests, a present `Origin` must
 *    match `Host`, and a present `Sec-Fetch-Site` must be `same-origin` or
 *    `none`. A missing `Origin` (curl, scripts) is allowed: a non-browser
 *    client isn't a CSRF vector.
 *
 * Deliberately no env override: hosting is out of scope, and a hosted
 * version would replace this allowlist with real auth.
 *
 * Pure (reads only the passed headers) — it runs inside Next's proxy, which
 * must not rely on shared modules, storage, or fs.
 */
export type GuardVerdict = { ok: true } | { ok: false; reason: string };

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const SAFE_METHODS = new Set(["GET", "HEAD"]);
const ALLOWED_FETCH_SITES = new Set(["same-origin", "none"]);

/** Hostname part of a `Host` header value (strips the port; keeps IPv6 brackets). */
function hostnameOf(host: string): string {
  const h = host.trim().toLowerCase();
  if (h.startsWith("[")) {
    const end = h.indexOf("]");
    return end === -1 ? h : h.slice(0, end + 1);
  }
  const colon = h.indexOf(":");
  return colon === -1 ? h : h.slice(0, colon);
}

/** `host[:port]` of an Origin header, or null when it isn't a parseable URL. */
function originHost(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}

export function checkLocalRequest(input: {
  method: string;
  host: string | null;
  origin: string | null;
  secFetchSite: string | null;
}): GuardVerdict {
  const { host, origin, secFetchSite } = input;
  if (!host || !LOOPBACK_HOSTNAMES.has(hostnameOf(host))) {
    return { ok: false, reason: "Forbidden: non-local Host" };
  }
  if (SAFE_METHODS.has(input.method.toUpperCase())) return { ok: true };

  if (origin !== null && originHost(origin) !== host.trim().toLowerCase()) {
    return { ok: false, reason: "Forbidden: cross-origin request" };
  }
  if (
    secFetchSite !== null &&
    !ALLOWED_FETCH_SITES.has(secFetchSite.trim().toLowerCase())
  ) {
    return { ok: false, reason: "Forbidden: cross-site request" };
  }
  return { ok: true };
}
