import fs from 'node:fs';
import path from 'node:path';

import { DiffEntry, ProgressEvent } from '../../shared/types';
import { ensureDir } from '../../shared/utils';
import { readManagedGitignoreEntries } from '../fileset/gitignore';
import { isManagedFileEntry } from '../../adapters/connectors/symlinks/symlinks';

type OnProgress = ((event: ProgressEvent) => void) | undefined;

/** Delete managed files that are no longer desired, emitting a file-deleted event for each. */
export function deleteExtraFiles(
  extra: DiffEntry[],
  noSyncOutputDirs: Set<string>,
  onProgress: OnProgress,
): void {
  for (const entry of extra.filter(
    (diffEntry) =>
      isManagedFileEntry(diffEntry.existing!) && !noSyncOutputDirs.has(diffEntry.outputDir),
  )) {
    const { outputDir, relPath, existing } = entry;
    const fullPath = path.join(outputDir, relPath);
    const gitignorePaths = readManagedGitignoreEntries(outputDir);
    if (fs.existsSync(fullPath)) {
      fs.chmodSync(fullPath, 0o644);
      fs.unlinkSync(fullPath);
      removeEmptyDirsUpTo(path.dirname(fullPath), outputDir);
    }
    onProgress?.({
      type: 'file-deleted',
      packageName: existing?.packageName ?? '',
      file: relPath,
      managed: true,
      gitignore: gitignorePaths.has(relPath),
    });
  }
}

/** Write files that do not exist yet in the output directories. */
export function addMissingFiles(missing: DiffEntry[], onProgress: OnProgress): void {
  for (const entry of missing) {
    const desired = entry.desired!;
    writeFileToOutput(
      desired.sourcePath,
      path.join(entry.outputDir, desired.relPath),
      desired.managed,
      desired.readonly,
    );
    emitDesiredEvent(onProgress, 'file-added', desired);
  }
}

/** Emit file-skipped for unchanged files. */
export function emitSkippedForOk(ok: DiffEntry[], onProgress: OnProgress): void {
  for (const entry of ok) emitDesiredEvent(onProgress, 'file-skipped', entry.desired!);
}

/** Overwrite conflicting managed files; user-owned or mutable files are left untouched. */
export function resolveConflicts(conflicts: DiffEntry[], onProgress: OnProgress): void {
  for (const entry of conflicts) {
    const desired = entry.desired!;
    // managed=false: existing file is user-owned, leave it untouched
    if (desired.mutable || !desired.managed) {
      emitDesiredEvent(onProgress, 'file-skipped', desired);
      continue;
    }
    writeFileToOutput(
      desired.sourcePath,
      path.join(entry.outputDir, desired.relPath),
      desired.managed,
      desired.readonly,
    );
    emitDesiredEvent(onProgress, 'file-modified', desired);
  }
}

function emitDesiredEvent(
  onProgress: OnProgress,
  type: 'file-added' | 'file-skipped' | 'file-modified',
  desired: NonNullable<DiffEntry['desired']>,
): void {
  onProgress?.({
    type,
    packageName: desired.packageName,
    file: desired.relPath,
    managed: desired.managed,
    gitignore: desired.gitignore,
  });
}

/**
 * Recursively remove empty directories up to (but not including) the output root.
 * Stops as soon as a non-empty directory is encountered.
 */
export function removeEmptyDirsUpTo(dir: string, rootDir: string): void {
  if (dir === rootDir || !dir.startsWith(rootDir)) return;
  try {
    const entries = fs.readdirSync(dir);
    if (entries.length === 0) {
      fs.rmdirSync(dir);
      removeEmptyDirsUpTo(path.dirname(dir), rootDir);
    }
  } catch {
    // Ignore errors (e.g. dir already removed by a parallel operation)
  }
}

/** Copy a source file to dest, creating parent dirs if needed, and set permissions. */
function writeFileToOutput(
  srcPath: string,
  destPath: string,
  managed: boolean,
  readonly: boolean,
): void {
  ensureDir(path.dirname(destPath));
  if (fs.existsSync(destPath)) fs.chmodSync(destPath, 0o644);
  fs.copyFileSync(srcPath, destPath);
  if (readonly) fs.chmodSync(destPath, 0o444);
}
