/**
 * Slug rules: lowercase ascii letters/digits separated by single hyphens.
 * Slugs name directories under the data dir and appear in URLs, so they
 * must be filesystem- and URL-safe.
 */
export function slugify(input: string): string {
  return input
    .normalize("NFKD") // split accented chars so the base letter survives
    .replace(/\p{M}/gu, "") // drop the combining marks NFKD split off
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Append -2, -3, … until the slug is free among `taken`. */
export function uniqueSlug(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}
