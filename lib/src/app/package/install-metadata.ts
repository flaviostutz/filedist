/* eslint-disable no-console */
import fs from 'node:fs';
import path from 'node:path';

import { DiffResult, ManagedFileMetadata, ProgressEvent, ResolvedFile } from '../../shared/types';
import { formatDisplayPath, hashFileSync, shortenChecksum } from '../../shared/utils';
import { addToGitignore } from '../fileset/gitignore';
import {
  collectManagedSymlinkEntries,
  createSymlinks,
  findManagedSymlinkEntries,
  isManagedFileEntry,
  removeStaleSymlinks,
  uniqueSymlinkConfigs,
} from '../../adapters/connectors/symlinks/symlinks';
import { readManagedFilesForDir } from '../../adapters/connectors/lockfile/lockfile';

import { applyContentReplacements } from './content-replacements';
import { removeEmptyDirsUpTo } from './install-disk';

export type OutputDirsContext = {
  cwd: string;
  lockfilePath: string;
  verbose: boolean;
  diff: DiffResult;
  resolvedFiles: ResolvedFile[];
  relevantPackagesByOutputDir: Map<string, Set<string>>;
  noSyncOutputDirs: Set<string>;
  onProgress?: (event: ProgressEvent) => void;
};

/**
 * Apply symlinks and content replacements for every output directory and update
 * managed-file metadata. Returns the managed entries per output dir and the
 * number of stale symlinks removed.
 */
export async function applyOutputDirs(
  outputDirs: Set<string>,
  ctx: OutputDirsContext,
): Promise<{
  managedFilesByOutputDir: Map<string, ManagedFileMetadata[]>;
  removedSymlinks: number;
}> {
  const managedFilesByOutputDir = new Map<string, ManagedFileMetadata[]>();
  let removedSymlinks = 0;
  for (const outputDir of outputDirs) {
    const dirFiles = ctx.resolvedFiles.filter((f) => f.outputDir === outputDir);
    const relevantPackages = ctx.relevantPackagesByOutputDir.get(outputDir);
    const existingMarker = readManagedFilesForDir(ctx.lockfilePath, ctx.cwd, outputDir);
    const desiredSymlinkEntries = collectManagedSymlinkEntries(outputDir, dirFiles);
    const desiredSymlinkPaths = new Set(desiredSymlinkEntries.map((entry) => entry.path));
    const managedSymlinks = findManagedSymlinkEntries(existingMarker, relevantPackages);

    removedSymlinks += await removeStaleManagedSymlinks(
      outputDir,
      managedSymlinks,
      desiredSymlinkPaths,
      ctx.onProgress,
    );

    const symlinkConfigs = uniqueSymlinkConfigs(dirFiles);
    if (symlinkConfigs.length > 0) {
      await createSymlinks(outputDir, symlinkConfigs);
    }
    const contentReplacements = dirFiles.flatMap((f) => f.contentReplacements);
    if (contentReplacements.length > 0) {
      await applyContentReplacements(outputDir, contentReplacements);
    }

    const updatedEntries = await updateOutputDirMetadata(
      outputDir,
      ctx.diff,
      dirFiles,
      desiredSymlinkEntries,
      relevantPackages,
      ctx.noSyncOutputDirs.has(outputDir),
      ctx.cwd,
      ctx.lockfilePath,
      ctx.verbose,
    );
    managedFilesByOutputDir.set(outputDir, updatedEntries);
  }
  return { managedFilesByOutputDir, removedSymlinks };
}

async function removeStaleManagedSymlinks(
  outputDir: string,
  managedSymlinks: ManagedFileMetadata[],
  desiredSymlinkPaths: Set<string>,
  onProgress: OutputDirsContext['onProgress'],
): Promise<number> {
  if (managedSymlinks.length === 0) return 0;
  const removedSymlinkPaths = await removeStaleSymlinks(
    outputDir,
    managedSymlinks,
    desiredSymlinkPaths,
  );
  for (const relPath of removedSymlinkPaths) {
    onProgress?.({
      type: 'file-deleted',
      packageName: managedSymlinks.find((entry) => entry.path === relPath)?.packageName ?? '',
      file: relPath,
      managed: true,
      gitignore: false,
    });
    removeEmptyDirsUpTo(path.dirname(path.join(outputDir, relPath)), outputDir);
  }
  return removedSymlinkPaths.length;
}

/** Serialize ManagedFileMetadata entries to pipe-separated strings for the lock file. */
export function serializeManagedEntries(entries: ManagedFileMetadata[]): string[] {
  return entries.map((e) => {
    const kindField = e.kind === 'symlink' ? 'symlink' : 'file';
    const checksumField = e.checksum;
    const mutableField = e.mutable ? '1' : '0';
    return `${e.path}|${e.packageName}|${e.packageVersion}|${kindField}|${checksumField}|${mutableField}`;
  });
}

/**
 * Update managed file metadata and .gitignore for one output directory after
 * disk changes have been applied. Returns the updated entries (to be stored
 * in .filedist.lock by the caller).
 */
async function updateOutputDirMetadata(
  outputDir: string,
  diff: DiffResult,
  resolvedFiles: ResolvedFile[],
  desiredSymlinkEntries: ManagedFileMetadata[],
  relevantPackages: Set<string> | undefined,
  noSync: boolean,
  cwd: string,
  lockfilePath: string,
  verbose?: boolean,
): Promise<ManagedFileMetadata[]> {
  const effectiveLockfilePath = lockfilePath;
  const existingMarker = readManagedFilesForDir(effectiveLockfilePath, cwd, outputDir);

  // Paths removed by this run (extra files that were deleted)
  const deletedPaths = new Set(
    diff.extra
      .filter((e) => e.outputDir === outputDir && isManagedFileEntry(e.existing!) && !noSync)
      .map((e) => e.relPath),
  );

  // New or updated managed entries produced by this run
  const addedEntries: ManagedFileMetadata[] = [
    ...diff.missing
      .filter((e) => e.outputDir === outputDir && e.desired?.managed)
      .map((e) => {
        const destPath = path.join(outputDir, e.relPath);
        const checksumValue = fs.existsSync(destPath)
          ? shortenChecksum(hashFileSync(destPath))
          : '';
        return {
          path: e.relPath,
          packageName: e.desired!.packageName,
          packageVersion: e.desired!.packageVersion,
          kind: 'file' as const,
          checksum: checksumValue,
          mutable: e.desired!.mutable,
        };
      }),
    ...diff.conflict
      .filter(
        (e) => e.outputDir === outputDir && !!e.desired && e.desired.managed && !e.desired.mutable,
      )
      .map((e) => {
        const destPath = path.join(outputDir, e.relPath);
        const checksumValue = fs.existsSync(destPath)
          ? shortenChecksum(hashFileSync(destPath))
          : '';
        return {
          path: e.relPath,
          packageName: e.desired!.packageName,
          packageVersion: e.desired!.packageVersion,
          kind: 'file' as const,
          checksum: checksumValue,
          mutable: e.desired!.mutable,
        };
      }),
  ];

  const currentRelevantPackages =
    relevantPackages ?? new Set(resolvedFiles.map((file) => file.packageName));

  // Merge: keep existing (minus deleted + newly updated), then add new entries
  const updatedByPath = new Map(
    existingMarker
      .filter(
        (m) =>
          !deletedPaths.has(m.path) &&
          !addedEntries.some((e) => e.path === m.path) &&
          !(
            m.kind === 'symlink' &&
            currentRelevantPackages.has(m.packageName) &&
            !desiredSymlinkEntries.some((entry) => entry.path === m.path)
          ),
      )
      .map((m) => [m.path, m]),
  );
  for (const e of addedEntries) updatedByPath.set(e.path, e);
  for (const entry of desiredSymlinkEntries) {
    const existingEntry = updatedByPath.get(entry.path);
    if (
      existingEntry &&
      existingEntry.kind === 'symlink' &&
      existingEntry.packageName === entry.packageName
    ) {
      continue;
    }
    updatedByPath.set(entry.path, entry);
  }

  const updatedEntries = [...updatedByPath.values()];

  if (verbose) {
    console.log(
      `[verbose] updateOutputDirMetadata: ${formatDisplayPath(outputDir, cwd)}: marker prepared (${updatedEntries.length} entries)`,
    );
  }

  // Update gitignore: include all remaining managed entries whose gitignore=true
  const resolvedByPath = new Map(
    resolvedFiles.filter((f) => f.outputDir === outputDir).map((f) => [f.relPath, f]),
  );
  const gitignorePaths = updatedEntries
    .filter((e) => e.kind !== 'symlink')
    .filter((e) => {
      const resolved = resolvedByPath.get(e.path);
      // For files resolved in this run, honour their gitignore setting.
      // For files from other packages sharing the dir, default to true.
      return resolved ? resolved.gitignore : true;
    })
    .map((e) => e.path);

  await addToGitignore(outputDir, gitignorePaths);
  return updatedEntries;
}
