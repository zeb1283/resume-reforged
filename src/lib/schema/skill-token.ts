/**
 * Fold a skill keyword to a comparison token: lowercase, keep only
 * `[a-z0-9+#]`, drop everything else. So "Node.js"/"NodeJS"→"nodejs" and
 * "CI/CD"→"cicd" compare equal, while `+`/`#` are kept so C / C++ / C# stay
 * distinct.
 */
export function normalizeSkillToken(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9+#]/g, "");
}
