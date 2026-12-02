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

// Exactly what slugify()/uniqueSlug() emit. Checked in groupDir/applicationDir
// so no route- or action-supplied slug can steer a path outside the data dir.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function assertSlug(slug: string): string {
  if (!SLUG.test(slug)) {
    throw new Error(`Invalid slug: ${JSON.stringify(slug)}`);
  }
  return slug;
}

export function groupDir(dir: string, groupSlug: string): string {
  return path.join(groupsDir(dir), assertSlug(groupSlug));
}

export function baseYamlPath(dir: string, groupSlug: string): string {
  return path.join(groupDir(dir, groupSlug), "base.yaml");
}

export function applicationDir(
  dir: string,
  groupSlug: string,
  appSlug: string,
): string {
  return path.join(groupDir(dir, groupSlug), assertSlug(appSlug));
}

export function jobPath(dir: string, groupSlug: string, appSlug: string): string {
  return path.join(applicationDir(dir, groupSlug, appSlug), "job.md");
}

export function resumeYamlPath(
  dir: string,
  groupSlug: string,
  appSlug: string,
): string {
  return path.join(applicationDir(dir, groupSlug, appSlug), "resume.yaml");
}

export function keywordsPath(
  dir: string,
  groupSlug: string,
  appSlug: string,
): string {
  return path.join(applicationDir(dir, groupSlug, appSlug), "keywords.json");
}

export function finalDir(
  dir: string,
  groupSlug: string,
  appSlug: string,
): string {
  return path.join(applicationDir(dir, groupSlug, appSlug), "final");
}

export function finalPdfPath(
  dir: string,
  groupSlug: string,
  appSlug: string,
  fileName: string,
): string {
  return path.join(finalDir(dir, groupSlug, appSlug), fileName);
}
