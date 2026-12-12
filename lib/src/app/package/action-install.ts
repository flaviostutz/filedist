import {
  BasicPackageOptions,
  DiffEntry,
  DiffResult,
  FiledistExtractEntry,
  ProgressEvent,
} from '../../shared/types';
import { cleanupTempPackageJson } from '../../shared/package-install';
import { isManagedFileEntry } from '../../adapters/connectors/symlinks/symlinks';
import { createSourceRuntime } from '../../adapters/connectors/package-source/source';
import { readLockfile } from '../../adapters/connectors/lockfile/lockfile';
import { emitLog, OnProgress } from '../../shared/emit-log';

import { resolveFilesDetailed } from './resolve-files';
import { calculateDiff } from './calculate-diff';
import {
  addMissingFiles,
  deleteExtraFiles,
  emitSkippedForOk,
  resolveConflicts,
} from './install-disk';
import { applyOutputDirs } from './install-metadata';
import {
  assertFrozenManagedFiles,
  mergePackagesFromLockfile,
  readFrozenLockState,
  recoverCorruptLockfile,
  writeInstallLockfile,
} from './install-lock';

export type InstallOptions = BasicPackageOptions & {
  onProgress?: (event: ProgressEvent) => void;
  /**
   * Absolute path to the lock file. Derived from the config file path via getLockfilePath().
   */
  lockfilePath: string;
  /**
   * When true, read the lock file and use it to pin package versions.
   * Fails if no lock file is found. Does not update the lock file.
   * When false (default), resolve normally and write/update the lock file.
   */
  frozenLockfile?: boolean;
};

export type InstallResult = {
  added: number;
  modified: number;
  deleted: number;
  skipped: number;
};

/**
 * Install managed files into the output directories.
 *
 * Two-phase approach:
 *  1. resolveFiles — installs packages and builds the complete desired file list.
 *  2. calculateDiff — compares desired files against each output directory.
 *  3. Apply disk changes: delete extra, add missing, resolve conflicts.
 *
 * Lock file behaviour:
 *  - Without frozenLockfile: resolve with latest package versions,
 *    then write/update .filedist.lock (packages + sets + managed files).
 *  - With frozenLockfile: read .filedist.lock (error if missing), use pinned versions
 *    and set definitions from lockfile, validate that the resolved managed-files list
 *    matches the lockfile — fail on any difference.
 */
export async function actionInstall(options: InstallOptions): Promise<InstallResult> {
  const { cwd, onProgress, dryRun } = options;
  const frozenLockfile = options.frozenLockfile ?? false;
  const { lockfilePath } = options;
  const sourceRuntime = createSourceRuntime(cwd, onProgress);
  const { lockedVersions, entries } = prepareLockState(options, frozenLockfile);

  const isDryRun = dryRun ?? entries.some((e) => e.output?.dryRun === true);
  const result: InstallResult = {
    added: 0,
    modified: 0,
    deleted: 0,
    skipped: 0,
  };
  try {
    // ── Phase 1: Resolve desired files ──────────────────────────────────────
    const resolved = await resolveFilesDetailed(entries, {
      cwd,
      onProgress,
      sourceRuntime,
      lockedVersions,
    });
    const resolvedFiles = resolved.files;
    const { noSyncOutputDirs, relevantPackagesByOutputDir } = resolved;
    emitLog(onProgress, 'actionInstall', `resolved ${resolvedFiles.length} desired file(s)`);

    // Supplement output dirs from the lockfile so files of removed packages are cleaned up.
    if (!frozenLockfile) {
      const existingLock = readLockfile(lockfilePath);
      if (existingLock?.files) {
        mergePackagesFromLockfile(cwd, relevantPackagesByOutputDir, existingLock.files);
      }
    }

    // ── Phase 2: Calculate diff ──────────────────────────────────────────────
    const diffStartedAt = Date.now();
    onProgress?.({ type: 'local-diff-start', files: resolvedFiles.length });
    const diff = await calculateDiff(
      resolvedFiles,
      onProgress,
      cwd,
      relevantPackagesByOutputDir,
      true,
      lockfilePath,
    );
    onProgress?.({ type: 'local-diff-end', elapsedMs: Date.now() - diffStartedAt });
    emitLog(
      onProgress,
      'actionInstall',
      `diff ok=${diff.ok.length} missing=${diff.missing.length}` +
        ` conflict=${diff.conflict.length} extra=${diff.extra.length}`,
    );

    const missing = diff.missing.filter((entry) => entry.desired);
    const ok = diff.ok.filter((entry) => entry.desired);
    const conflicts = diff.conflict.filter((entry) => entry.desired);

    if (frozenLockfile && !isDryRun) {
      assertFrozenManagedFiles(
        cwd,
        lockfilePath,
        resolvedFiles,
        relevantPackagesByOutputDir.keys(),
      );
    }
    if (!isDryRun) assertNoUnmanagedConflicts(conflicts, onProgress);

    countExpectedChanges(result, diff, noSyncOutputDirs, missing, ok, conflicts);
    if (isDryRun) return result;

    // ── Phase 3: Apply disk changes ──────────────────────────────────────────
    result.deleted += await applyChanges({
      options: { ...options, onProgress },
      frozenLockfile,
      diff,
      changes: { missing, ok, conflicts },
      resolved,
    });
    emitLog(
      onProgress,
      'actionInstall',
      `complete — added=${result.added} modified=${result.modified}` +
        ` deleted=${result.deleted} skipped=${result.skipped}`,
    );
    return result;
  } finally {
    sourceRuntime.cleanup();
    cleanupTempPackageJson(cwd, onProgress);
  }
}

function prepareLockState(
  options: InstallOptions,
  frozenLockfile: boolean,
): { lockedVersions?: Map<string, string>; entries: FiledistExtractEntry[] } {
  const { lockfilePath, entries: configEntries, onProgress } = options;
  if (frozenLockfile) return readFrozenLockState(lockfilePath, configEntries, onProgress);
  if (configEntries.some((e) => e.output?.force === true)) {
    recoverCorruptLockfile(lockfilePath, onProgress);
  }
  return { entries: configEntries };
}

/** Pre-flight: detect unmanaged-file conflicts before any disk writes. */
function assertNoUnmanagedConflicts(conflicts: DiffEntry[], onProgress: OnProgress): void {
  emitLog(onProgress, 'actionInstall', `checking for possible file conflicts...`);
  for (const entry of conflicts) {
    const desired = entry.desired!;
    const isUnmanagedConflict = !entry.existing && desired.managed;
    if (!desired.mutable && !desired.force && isUnmanagedConflict) {
      throw new Error(
        `Conflict: file "${entry.relPath}" in "${entry.outputDir}" exists and is not managed` +
          ` by filedist.\nUse --force to overwrite or --managed=false to skip.`,
      );
    }
  }
}

function countExpectedChanges(
  result: InstallResult,
  diff: DiffResult,
  noSyncOutputDirs: Set<string>,
  missing: DiffEntry[],
  ok: DiffEntry[],
  conflicts: DiffEntry[],
): void {
  result.added = missing.length;
  result.deleted = diff.extra.filter(
    (entry) => isManagedFileEntry(entry.existing!) && !noSyncOutputDirs.has(entry.outputDir),
  ).length;
  for (const entry of conflicts) {
    const desired = entry.desired!;
    if (desired.mutable || !desired.managed) {
      result.skipped++;
    } else {
      result.modified++;
    }
  }
  result.skipped += ok.length;
}

type ApplyContext = {
  options: InstallOptions;
  frozenLockfile: boolean;
  diff: DiffResult;
  changes: { missing: DiffEntry[]; ok: DiffEntry[]; conflicts: DiffEntry[] };
  resolved: Awaited<ReturnType<typeof resolveFilesDetailed>>;
};

/** Apply disk changes, symlinks, metadata and lock file. Returns the number of stale symlinks removed. */
async function applyChanges(ctx: ApplyContext): Promise<number> {
  const { cwd, lockfilePath, onProgress, entries } = ctx.options;
  const { diff, resolved, frozenLockfile, changes } = ctx;
  const { missing, ok, conflicts } = changes;
  const {
    noSyncOutputDirs,
    relevantPackagesByOutputDir,
    resolvedPackages,
    files: resolvedFiles,
  } = resolved;
  const outputDirs = new Set<string>([
    ...resolvedFiles.map((f) => f.outputDir),
    ...relevantPackagesByOutputDir.keys(),
  ]);
  emitLog(onProgress, 'actionInstall', `applying file changes...`);
  deleteExtraFiles(diff.extra, noSyncOutputDirs, onProgress);
  addMissingFiles(missing, onProgress);
  emitSkippedForOk(ok, onProgress);
  resolveConflicts(conflicts, onProgress);

  emitLog(onProgress, 'actionInstall', `applying symlinks and content replacements...`);
  const applied = await applyOutputDirs(outputDirs, {
    cwd,
    lockfilePath,
    onProgress,
    diff,
    resolvedFiles,
    relevantPackagesByOutputDir,
    noSyncOutputDirs,
  });

  // Skip lock file writes in frozen mode (dry-run never reaches this point).
  if (!frozenLockfile) {
    writeInstallLockfile(
      cwd,
      lockfilePath,
      resolvedPackages,
      entries,
      applied.managedFilesByOutputDir,
      onProgress,
    );
  }
  return applied.removedSymlinks;
}
