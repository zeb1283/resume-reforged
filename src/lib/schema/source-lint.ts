import { sourceBullets, type SourceMaterial } from "./source";

// M33 source-material lint: problems worth a warning that shouldn't make the
// document invalid. Pure and client-safe; warning-only in the UI.

export interface SourceLintFlag {
  path: (string | number)[];
  message: string;
}

/** Flag topics used by exactly one bullet — a topic only means something when shared. */
export function sourceLintFlags(source: SourceMaterial): SourceLintFlag[] {
  const visits = sourceBullets(source);
  const uses = new Map<string, number>();
  for (const { bullet } of visits) {
    if (bullet.topic === undefined) continue;
    uses.set(bullet.topic, (uses.get(bullet.topic) ?? 0) + 1);
  }
  const flags: SourceLintFlag[] = [];
  for (const { bullet, path } of visits) {
    if (bullet.topic === undefined || uses.get(bullet.topic) !== 1) continue;
    flags.push({
      path: [...path, "topic"],
      message: `Topic "${bullet.topic}" is only used by this bullet — topics mark duplicates, so a single use is likely a typo.`,
    });
  }
  return flags;
}
