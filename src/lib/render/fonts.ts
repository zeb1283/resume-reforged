import path from "node:path";

// Bundled, redistributable (SIL OFL 1.1) fonts. The renderer registers these
// explicitly and templates must reference these exact family names — never
// rely on whatever fonts the host system happens to have.
export const FONT_DIR = path.join(process.cwd(), "assets", "fonts");

export const BUNDLED_FONTS = {
  serif: "Source Serif 4",
  sans: "Source Sans 3",
} as const;
