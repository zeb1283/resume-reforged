/**
 * Mask an API key for display: keep a short prefix and the last 4 characters.
 * The full key never leaves the server; only this masked form is rendered.
 */
export function maskApiKey(key: string): string {
  if (key.length <= 8) {
    return "•".repeat(key.length);
  }
  return `${key.slice(0, 7)}…${key.slice(-4)}`;
}
