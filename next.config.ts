import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Native addons; they must be required at runtime, not bundled.
  serverExternalPackages: [
    "better-sqlite3",
    "@myriaddreamin/typst-ts-node-compiler",
  ],
};

export default nextConfig;
