/* eslint-disable no-console */
import path from 'node:path';

import {
  FiledistExtractEntry,
  OutputConfig,
  SelectorConfig,
  ResolvedFile,
  ProgressEvent,
} from '../../shared/types';
import { filterEntriesByPresets, formatDisplayPath } from '../../shared/utils';
import { enumeratePackageFiles } from '../fileset/package-files';
import { loadPackageConfig } from '../../adapters/connectors/config-file/config';
import {
  createSourceRuntime,
  parsePackageTarget,
  SourceRuntime,
} from '../../adapters/connectors/package-source/source';

import { mergeOutputConfig, mergeSelectorConfig } from './config-merge';

export type ResolveOptions = {
  cwd: string;
  verbose?: boolean;
  onProgress?: (event: ProgressEvent) => void;
  sourceRuntime?: SourceRuntime;
  /**
   * When provided, pins each matching package spec to an exact version instead
   * of resolving from npm/git registries.
   * Key: original spec string (e.g. "eslint@^8"). Value: exact pinned version.
   */
  lockedVersions?: Map<string, string>;
};

export type ResolveFilesDetailedResult = {
  files: ResolvedFile[];
  relevantPackagesByOutputDir: Map<string, Set<string>>;
  noSyncOutputDirs: Set<string>;
  /**
   * All packages resolved during traversal.
   * Key: original spec string. Value: source kind and exact resolved version.
   */
  resolvedPackages: Map<string, { source: 'npm' | 'git' | 'local'; resolvedVersion: string }>;
};

function addRelevantPackage(
  relevantPackagesByOutputDir: Map<string, Set<string>>,
  outputDir: string,
  packageName: string,
): void {
  const relevantPackages = relevantPackagesByOutputDir.get(outputDir) ?? new Set<string>();
  relevantPackages.add(packageName);
  relevantPackagesByOutputDir.set(outputDir, relevantPackages);
}

function markNoSyncOutput(noSyncOutputDirs: Set<string>, outputDir: string, noSync: boolean): void {
  if (noSync) {
    noSyncOutputDirs.add(outputDir);
  }
}

/** Unique key for an entry used for recursion-cycle detection. */
function entryKey(
  entry: FiledistExtractEntry,
  output: OutputConfig,
  selector: SelectorConfig,
  currentPkgPath?: string,
): string {
  const packageScope = entry.package ?? `__self__:${currentPkgPath ?? ''}`;
  return `${packageScope}|${JSON.stringify(selector)}|${JSON.stringify(output)}`;
}

/**
 * Recursively resolve all entries into a flat list of desired files.
 *
 * Two entry types are handled:
 *  - Self-package entry (no `package` field): enumerates files directly from the
 *    package context provided by the parent recursion level.
 *  - External-package entry (`package` field set): installs the package, reads its
 *    filedist.sets, and recurses; when the package has no sets, files are enumerated
 *    directly (leaf behaviour).
 *
 * Duplicate (outputDir, relPath) pairs are deduplicated; conflicting managed/gitignore
 * settings for the same destination path throw an error.
 */
export async function resolveFiles(
  entries: FiledistExtractEntry[],
  options: ResolveOptions,
): Promise<ResolvedFile[]> {
  const result = await resolveFilesDetailed(entries, options);
  return result.files;
}

export async function resolveFilesDetailed(
  entries: FiledistExtractEntry[],
  options: ResolveOptions,
): Promise<ResolveFilesDetailedResult> {
  const visited = new Set<string>();
  const relevantPackagesByOutputDir = new Map<string, Set<string>>();
  const noSyncOutputDirs = new Set<string>();
  const sourceRuntime = options.sourceRuntime ?? createSourceRuntime(options.cwd, options.verbose);
  if (options.lockedVersions) {
    sourceRuntime.setLockedVersions(options.lockedVersions);
  }
  const raw = await resolveFilesInternal(
    entries,
    { path: '.' },
    {},
    // eslint-disable-next-line no-undefined
    undefined,
    // eslint-disable-next-line no-undefined
    undefined,
    // eslint-disable-next-line no-undefined
    undefined,
    { ...options, sourceRuntime },
    relevantPackagesByOutputDir,
    noSyncOutputDirs,
    visited,
  );
  return {
    files: deduplicateAndCheckConflicts(raw),
    relevantPackagesByOutputDir,
    noSyncOutputDirs,
    resolvedPackages: sourceRuntime.getResolvedPackages(),
  };
}

// eslint-disable-next-line complexity
async function resolveFilesInternal(
  entries: FiledistExtractEntry[],
  inheritedOutput: OutputConfig,
  inheritedSelector: SelectorConfig,
  currentPkgPath: string | undefined,
  currentPkgName: string | undefined,
  currentPkgVersion: string | undefined,
  options: ResolveOptions,
  relevantPackagesByOutputDir: Map<string, Set<string>>,
  noSyncOutputDirs: Set<string>,
  visited: Set<string>,
): Promise<ResolvedFile[]> {
  const { cwd, verbose, onProgress, sourceRuntime } = options;
  const resolvedEntries = entries.map((entry) => {
    const mergedOutput = mergeOutputConfig(inheritedOutput, entry.output ?? {});
    const entrySelector = entry.selector ?? {};
    const mergedSelector = mergeSelectorConfig(inheritedSelector, entrySelector);
    return {
      entry,
      mergedOutput,
      mergedSelector,
      key: entryKey(entry, mergedOutput, mergedSelector, currentPkgPath),
    };
  });

  const entriesToProcess = resolvedEntries.filter(({ key }) => !visited.has(key));
  for (const { key } of entriesToProcess) visited.add(key);

  if (verbose && entriesToProcess.length > 0) {
    console.log(
      `[verbose] resolveFiles: processing ${entriesToProcess.length} entr${entriesToProcess.length === 1 ? 'y' : 'ies'}`,
    );
  }

  const results: ResolvedFile[] = [];

  for (const { entry, mergedOutput, mergedSelector } of entriesToProcess) {
    if (!entry.package) {
      // ── Self-package entry (no package field) ────────────────────────────
      // Enumerates files directly from the current package context.
      if (!currentPkgPath || !currentPkgName) {
        throw new Error(
          'A self-package entry (no "package" field) can only appear inside a ' +
            "package's own filedist.sets.",
        );
      }

      const outputDir = path.resolve(cwd, mergedOutput.path ?? '.');
      addRelevantPackage(relevantPackagesByOutputDir, outputDir, currentPkgName);
      markNoSyncOutput(noSyncOutputDirs, outputDir, mergedOutput.noSync === true);
      const files = await enumeratePackageFiles(currentPkgPath, mergedSelector);
      const selfSrcRoot = mergedSelector.basedir
        ? path.join(currentPkgPath, mergedSelector.basedir)
        : currentPkgPath;

      if (verbose) {
        console.log(
          `[verbose] resolveFiles: self-package "${currentPkgName}" → ${files.length} file(s) to ${formatDisplayPath(outputDir, cwd)}`,
        );
      }

      for (const relPath of files) {
        results.push(
          buildResolvedFile(
            relPath,
            selfSrcRoot,
            currentPkgName,
            currentPkgVersion ?? '0.0.0',
            outputDir,
            mergedOutput,
          ),
        );
      }
    } else {
      // ── External-package entry ────────────────────────────────────────────
      const pkg = parsePackageTarget(entry.package);
      const upgrade = mergedSelector.upgrade ?? false;

      onProgress?.({
        type: 'package-start',
        packageName: pkg.packageName,
        packageVersion: pkg.requestedVersion ?? 'latest',
      });

      const resolvedPackage = await sourceRuntime!.resolvePackage(entry, upgrade);
      const pkgPath = resolvedPackage.packagePath;
      const installedVersion = resolvedPackage.packageVersion;

      if (verbose) {
        console.log(
          `[verbose] resolveFiles: resolved "${resolvedPackage.packageName}@${installedVersion}" at ${formatDisplayPath(pkgPath, cwd)}`,
        );
      }

      // Check whether this package declares its own filedist.sets
      const depConfig = loadPackageConfig(pkgPath);
      const pkgFiledistSets = depConfig?.sets;

      // Phase 2 sparse expansion (git only, no explicit caller patterns):
      // Phase 1 only fetched config files. Now that we've read the config, we know
      // which content files are needed and can materialise them with a second sparse pass.
      if (resolvedPackage.source === 'git' && !entry.selector?.files?.length) {
        const selfSetPatterns = (pkgFiledistSets ?? [])
          .filter((s) => !s.package)
          .flatMap((s) => s.selector?.files ?? []);
        sourceRuntime!.expandGitSparseCheckout(
          pkgPath,
          selfSetPatterns.length > 0 ? [...new Set(selfSetPatterns)] : ['**'],
        );
      }

      const outputDir = path.resolve(cwd, mergedOutput.path ?? '.');
      addRelevantPackage(relevantPackagesByOutputDir, outputDir, resolvedPackage.packageName);
      markNoSyncOutput(noSyncOutputDirs, outputDir, mergedOutput.noSync === true);
      const hasSelfSet = (pkgFiledistSets ?? []).some((setEntry) => !setEntry.package);

      // When a package declares self sets, those sets define how its own files are split
      // across outputs and managed flags. In that case, skip the blanket own-file pass.
      const ownFiles = hasSelfSet ? [] : await enumeratePackageFiles(pkgPath, mergedSelector);
      const ownSrcRoot = mergedSelector.basedir
        ? path.join(pkgPath, mergedSelector.basedir)
        : pkgPath;

      if (verbose) {
        console.log(
          `[verbose] resolveFiles: "${resolvedPackage.packageName}" own files → ${ownFiles.length} file(s) to ${formatDisplayPath(outputDir, cwd)}`,
        );
      }

      for (const relPath of ownFiles) {
        results.push(
          buildResolvedFile(
            relPath,
            ownSrcRoot,
            resolvedPackage.packageName,
            installedVersion,
            outputDir,
            mergedOutput,
          ),
        );
      }

      if (pkgFiledistSets && pkgFiledistSets.length > 0) {
        for (const pkgSet of pkgFiledistSets) {
          const setOutput = mergeOutputConfig(mergedOutput, pkgSet.output ?? {});
          const setOutputDir = path.resolve(cwd, setOutput.path ?? '.');
          markNoSyncOutput(noSyncOutputDirs, setOutputDir, setOutput.noSync === true);
          if (pkgSet.package) {
            addRelevantPackage(
              relevantPackagesByOutputDir,
              setOutputDir,
              parsePackageTarget(pkgSet.package).packageName,
            );
          } else {
            addRelevantPackage(
              relevantPackagesByOutputDir,
              setOutputDir,
              resolvedPackage.packageName,
            );
          }
        }

        // Apply preset filter
        const presetFilteredSets = filterEntriesByPresets(pkgFiledistSets, mergedSelector.presets);

        if (
          mergedSelector.presets &&
          mergedSelector.presets.length > 0 &&
          pkgFiledistSets.length > 0 &&
          presetFilteredSets.length === 0
        ) {
          throw new Error(
            `Presets (${mergedSelector.presets.join(', ')}) not found in any set of package "${resolvedPackage.packageName}"`,
          );
        }

        // Preemptively mark preset-excluded sets as visited
        for (const e of pkgFiledistSets) {
          if (!presetFilteredSets.includes(e)) {
            const presetMergedOutput = mergeOutputConfig(mergedOutput, e.output ?? {});
            const presetMergedSelector = mergeSelectorConfig(mergedSelector, e.selector ?? {});
            visited.add(entryKey(e, presetMergedOutput, presetMergedSelector, pkgPath));
          }
        }

        // Self-package sets are followed whenever the package declares them,
        // because they define the package's own extraction semantics. When a
        // caller filters by selector.presets, those self sets are filtered by
        // the preset selection above.
        const setsToFollow = presetFilteredSets.filter(
          (e) => typeof e.package === 'string' || hasSelfSet,
        );

        if (verbose && setsToFollow.length > 0) {
          console.log(
            `[verbose] resolveFiles: "${resolvedPackage.packageName}" has ${pkgFiledistSets.length} set(s)` +
              `, ${setsToFollow.length} to follow after preset/self-ref filter`,
          );
        }

        if (setsToFollow.length > 0) {
          const subResults = await resolveFilesInternal(
            setsToFollow,
            mergedOutput,
            mergedSelector,
            pkgPath,
            resolvedPackage.packageName,
            installedVersion,
            options,
            relevantPackagesByOutputDir,
            noSyncOutputDirs,
            visited,
          );
          results.push(...subResults);
        }
      }

      onProgress?.({
        type: 'package-end',
        packageName: resolvedPackage.packageName,
        packageVersion: installedVersion,
      });
    }
  }

  return results;
}

function buildResolvedFile(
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
function deduplicateAndCheckConflicts(files: ResolvedFile[]): ResolvedFile[] {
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
