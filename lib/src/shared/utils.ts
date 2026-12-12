/* eslint-disable no-undefined */
import fs from 'node:fs';
import path from 'node:path';

import { FiledistExtractEntry, PackageConfig } from './types';
export { hashBuffer, hashFile, hashFileSync, isBinaryFile, shortenChecksum } from './hash';

/**
 * Parse a package spec like "my-pkg@^1.2.3" or "@scope/pkg@2.x" into name and version.
 * The version separator is the LAST "@" so that scoped packages ("@scope/name") are handled.
 */
export function parsePackageSpec(spec: string): PackageConfig {
  const atIdx = spec.lastIndexOf('@');
  if (atIdx > 0) {
    return { name: spec.slice(0, atIdx), version: spec.slice(atIdx + 1) || undefined };
  }

  return { name: spec, version: undefined };
}

/**
 * Ensure a directory exists, creating it recursively if needed.
 */
export function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

/**
 * Format a path for logs relative to the current working directory used by the action.
 */
export function formatDisplayPath(targetPath: string, cwd?: string): string {
  const baseDir = path.resolve(cwd ?? process.cwd());
  const resolvedTarget = path.isAbsolute(targetPath)
    ? path.normalize(targetPath)
    : path.resolve(baseDir, targetPath);
  const relativePath = path.relative(baseDir, resolvedTarget);

  return relativePath.length === 0 ? '.' : relativePath;
}

/**
 * Filter entries by requested presets.
 * When no presets are requested, all entries pass through.
 */
export function filterEntriesByPresets(
  entries: FiledistExtractEntry[],
  presets: string[] | undefined,
): FiledistExtractEntry[] {
  if (!presets || presets.length === 0) return entries;
  return entries.filter((entry) => {
    // entry.presets tags the set for consumer-side --presets filtering;
    // entry.selector.presets is forwarded to the target package's own nested sets filtering.
    // Both are valid selectors so that ad-hoc --packages + --presets CLI usage also works.
    const entryPresets = new Set([...(entry.presets ?? []), ...(entry.selector?.presets ?? [])]);
    return presets.some((p) => entryPresets.has(p));
  });
}

/** True when both launch specs are identical. */
function sameCommand(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((part, i) => part === b[i]);
}

/** Append commands to a list, skipping any that already exist. Returns a new list. */
export function mergeCommands(
  existing: string[][] | undefined,
  added: string[][] | undefined,
): string[][] {
  const result = [...(existing ?? [])];
  for (const cmd of added ?? []) {
    if (!result.some((c) => sameCommand(c, cmd))) result.push(cmd);
  }
  return result;
}
