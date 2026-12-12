import path from 'node:path';

import { OutputConfig, ResolvedFile } from '../../shared/types';

export function buildResolvedFile(
  relPath: string,
  pkgPath: string,
  packageName: string,
  packageVersion: string,
  outputDir: string,
  output: OutputConfig,
): ResolvedFile {
  return {
    relPath,
    sourcePath: path.join(pkgPath, relPath),
    packageName,
    packageVersion,
    outputDir,
    managed: output.managed !== false,
    gitignore: output.gitignore !== false,
    force: output.force ?? false,
    mutable: output.mutable ?? false,
    noSync: output.noSync === true,
    readonly: output.readonly ?? false,
    contentReplacements: output.contentReplacements ?? [],
    symlinks: output.symlinks ?? [],
  };
}

/**
 * Remove duplicate (outputDir, relPath) pairs, checking that duplicates have
 * compatible managed and gitignore settings. Throws on conflict.
 */
export function deduplicateAndCheckConflicts(files: ResolvedFile[]): ResolvedFile[] {
  const byKey = new Map<string, ResolvedFile>();
  for (const file of files) {
    const key = `${file.outputDir}|${file.relPath}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, file);
    } else if (existing.managed !== file.managed || existing.gitignore !== file.gitignore) {
      throw new Error(
        `Conflict in resolve: file "${file.relPath}" in "${file.outputDir}" is resolved by ` +
          `"${existing.packageName}" (managed=${existing.managed}, gitignore=${existing.gitignore}) ` +
          `and "${file.packageName}" (managed=${file.managed}, gitignore=${file.gitignore}) ` +
          `with different settings.`,
      );
    }
    // Same settings — keep first occurrence (idempotent)
  }
  return [...byKey.values()];
}
