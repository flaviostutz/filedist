import path from 'node:path';

import { FiledistExtractEntry, ManagedFileMetadata, ResolvedFile } from '../../shared/types';
import {
  readLockfile,
  writeLockfile,
  buildLockfileData,
  outputDirKey,
} from '../../adapters/connectors/lockfile/lockfile';
import { emitLog, OnProgress } from '../../shared/emit-log';

import { serializeManagedEntries } from './install-metadata';

/**
 * Corrupt lockfile recovery — when force is set, reset corrupt lockfile upfront.
 * This must happen before any readLockfile / readManagedFilesForDir calls so all
 * downstream reads get a valid (empty) lockfile rather than throwing.
 */
export function recoverCorruptLockfile(lockfilePath: string, onProgress?: OnProgress): void {
  try {
    readLockfile(lockfilePath);
  } catch {
    const lockName = path.basename(lockfilePath);
    emitLog(
      onProgress,
      '',
      `Warning: ${lockName} is corrupt and will be recreated from scratch. ` +
        `Dependencies may be bumped to newer versions.`,
      'error',
    );
    writeLockfile(lockfilePath, {
      version: 1,
      packages: {} as Record<string, string>,
    });
  }
}

/** Frozen mode: read pinned versions and set definitions from the lock file. */
export function readFrozenLockState(
  lockfilePath: string,
  configEntries: FiledistExtractEntry[],
  onProgress: OnProgress,
): { lockedVersions: Map<string, string>; entries: FiledistExtractEntry[] } {
  const lockfileData = readLockfile(lockfilePath);
  if (!lockfileData) {
    const lockName = path.basename(lockfilePath);
    throw new Error(
      `Lock file ${lockName} not found. ` +
        `Run 'filedist install' without --frozen-lockfile first.`,
    );
  }
  const lockedVersions = new Map(
    Object.entries(lockfileData.packages).map(([spec, ref]) => [spec, ref]),
  );
  let entries = configEntries;
  // Use set definitions from lockfile if available
  if (lockfileData.sets && lockfileData.sets.length > 0) {
    entries = lockfileData.sets;
    emitLog(
      onProgress,
      'actionInstall',
      `frozen mode — using ${entries.length} set(s) from lock file`,
    );
  }
  emitLog(
    onProgress,
    'actionInstall',
    `using frozen lock file (${lockedVersions.size} package(s))`,
  );
  return { lockedVersions, entries };
}

/**
 * In frozen mode the managed files list must not change. Fail early if the
 * desired file set differs from what is recorded in the lock file.
 */
export function assertFrozenManagedFiles(
  cwd: string,
  lockfilePath: string,
  resolvedFiles: ResolvedFile[],
  outputDirKeys: Iterable<string>,
): void {
  const frozenLockData = readLockfile(lockfilePath);
  if (!frozenLockData?.files) return;
  const outputDirs = new Set<string>([...resolvedFiles.map((f) => f.outputDir), ...outputDirKeys]);
  for (const outputDir of outputDirs) {
    validateFrozenManagedFiles(cwd, outputDir, resolvedFiles, frozenLockData.files);
  }
}

/** Strip transient CLI-only flags from set definitions before persisting them. */
function stripTransientFlags(configEntries: FiledistExtractEntry[]): FiledistExtractEntry[] {
  // Stripped flags:
  //   selector.upgrade  — `filedist update` flag; persisting would permanently upgrade on every frozen install
  //   output.force      — overwrite override; persisting would permanently force-overwrite managed files
  //   output.dryRun     — preview mode; persisting would silently skip all writes on future installs
  //   silent/verbose    — logging preferences; not meaningful outside the current invocation
  return configEntries.map((e) => {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { silent: _silent, verbose: _verbose, ...entryWithoutLogging } = e;

    let { selector } = entryWithoutLogging;
    if (selector && 'upgrade' in selector) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { upgrade: _upgrade, ...selectorWithoutUpgrade } = selector;
      selector = selectorWithoutUpgrade;
    }

    const { output: rawOutput } = entryWithoutLogging;
    const strippedOutput = rawOutput ? { ...rawOutput } : rawOutput;
    if (strippedOutput) {
      delete strippedOutput.force;
      delete strippedOutput.dryRun;
    }

    return { ...entryWithoutLogging, selector, output: strippedOutput };
  });
}

/** Write/update the lock file with resolved packages, set definitions and managed files. */
export function writeInstallLockfile(
  cwd: string,
  lockfilePath: string,
  resolvedPackages: Parameters<typeof buildLockfileData>[0],
  configEntries: FiledistExtractEntry[],
  managedFilesByOutputDir: Map<string, ManagedFileMetadata[]>,
  onProgress: OnProgress,
): void {
  const existingLock = readLockfile(lockfilePath) ?? {
    version: 1,
    packages: {},
  };
  const managedFilesMap: Record<string, string[]> = {};
  for (const [outputDir, entries] of managedFilesByOutputDir) {
    if (entries.length > 0) {
      managedFilesMap[outputDirKey(cwd, outputDir)] = serializeManagedEntries(entries);
    }
  }
  const { packages } = buildLockfileData(resolvedPackages);
  const updatedLock = {
    ...existingLock,
    packages,
    // Store the set definitions so check/purge/frozen-install can operate without config.
    sets: stripTransientFlags(configEntries),
    // Always override files with the freshly computed map so entries
    // from removed sets are not carried over from the existingLock spread.
    // writeLockfile deletes the key when the map is empty.
    files: managedFilesMap,
  };
  writeLockfile(lockfilePath, updatedLock);
  const pkgCount = Object.keys(updatedLock.packages).length;
  const dirCount = Object.keys(managedFilesMap).length;
  emitLog(
    onProgress,
    'actionInstall',
    `lock file updated (${pkgCount} package(s), ` +
      `${updatedLock.sets?.length ?? 0} set(s), ${dirCount} managed dir(s))`,
  );
}

export function mergePackagesFromLockfile(
  cwd: string,
  relevantPackagesByOutputDir: Map<string, Set<string>>,
  managedFiles: Record<string, string[]>,
): void {
  for (const [relKey, lines] of Object.entries(managedFiles)) {
    const outputDir = path.resolve(cwd, relKey);
    const existing = relevantPackagesByOutputDir.get(outputDir) ?? new Set<string>();
    for (const line of lines) {
      const pkg = line.split('|')[1];
      if (pkg) existing.add(pkg);
    }
    relevantPackagesByOutputDir.set(outputDir, existing);
  }
}

/**
 * Validate that the desired managed-file paths for an output directory match
 * what is recorded in the lock file's managed_files map.
 * Throws a descriptive error when files have been added or removed.
 */
function validateFrozenManagedFiles(
  cwd: string,
  outputDir: string,
  resolvedFiles: ResolvedFile[],
  managedFilesRecord: Record<string, string[]>,
): void {
  const key = outputDirKey(cwd, outputDir);
  const lockedPaths = new Set<string>();
  for (const line of managedFilesRecord[key] ?? []) {
    const relPath = line.split('|')[0];
    if (relPath) lockedPaths.add(relPath);
  }
  const desiredPaths = new Set(
    resolvedFiles.filter((f) => f.outputDir === outputDir && f.managed).map((f) => f.relPath),
  );
  const missingInLock = [...desiredPaths].filter((p) => !lockedPaths.has(p));
  const extraInLock = [...lockedPaths].filter((p) => !desiredPaths.has(p));
  if (missingInLock.length > 0 || extraInLock.length > 0) {
    throw new Error(
      `Frozen lockfile violation: managed file list changed for "${key}".\n` +
        (missingInLock.length > 0 ? `  New files not in lock: ${missingInLock.join(', ')}\n` : '') +
        (extraInLock.length > 0 ? `  Files removed from source: ${extraInLock.join(', ')}\n` : '') +
        `Run 'filedist install' without --frozen-lockfile to update the lock file.`,
    );
  }
}
