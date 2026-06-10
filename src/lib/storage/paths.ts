import os from "node:os";
import path from "node:path";

export function dataDir(): string {
  const override = process.env.RESUME_REFORGED_DATA;
  if (override && override.trim() !== "") {
    return path.resolve(override);
  }
  return path.join(os.homedir(), ".resume-reforged");
}

export function configPath(dir: string): string {
  return path.join(dir, "config.json");
}

export function dbPath(dir: string): string {
  return path.join(dir, "index.db");
}

export function groupsDir(dir: string): string {
  return path.join(dir, "groups");
}

export function sourcePath(dir: string): string {
  return path.join(dir, "source.yaml");
}
