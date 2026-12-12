import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { FiledistExtractEntry } from '../../../shared/types';
import { formatDisplayPath } from '../../../shared/utils';
import {
  getInstalledIfSatisfies,
  installOrUpgradePackage,
  spawnWithLog,
} from '../../../shared/package-install';
import { emitLog, OnProgress, redactUrl } from '../../../shared/emit-log';

import { PackageTarget, parsePackageTarget } from './package-spec';
import { FetchInfo, trackFetch } from './fetch-tracking';

export { parsePackageTarget };
export type { PackageTarget };

export type ResolvedPackageSource = {
  source: 'npm' | 'git' | 'local';
  packageName: string;
  packageVersion: string;
  packagePath: string;
};

export type SourceRuntime = {
  resolvePackage: (entry: FiledistExtractEntry, upgrade: boolean) => Promise<ResolvedPackageSource>;
  /**
   * Phase 2 sparse expansion: adds `patterns` to the sparse checkout of a previously
   * cloned git package and runs `git checkout` to materialise the newly matched files.
   * No-op when `patterns` is empty or the clone dir has no `.git` (e.g. npm package).
   */
  expandGitSparseCheckout: (packagePath: string, patterns: string[]) => void;
  cleanup: () => void;
  /**
   * Returns all packages resolved during this runtime's lifetime.
   * Key is the original spec string (e.g. "eslint@^8"). Value contains source and resolved version.
   */
  getResolvedPackages: () => Map<
    string,
    { source: 'npm' | 'git' | 'local'; resolvedVersion: string }
  >;
  /**
   * Announce the packages that are about to be resolved so progress messages can show
   * `[n/total]`. Local packages and specs already announced are not counted again, so
   * calling this again for nested sets makes the total grow.
   */
  expectSources: (entries: FiledistExtractEntry[]) => void;
  /**
   * Pin exact versions for known specs. When set, resolvePackage substitutes
   * the pinned version instead of resolving from npm/git registries.
   */
  setLockedVersions: (locked: Map<string, string>) => void;
};

export function createSourceRuntime(cwd: string, onProgress?: OnProgress): SourceRuntime {
  const packageCache = new Map<string, ResolvedPackageSource>();
  const cloneDirs = new Set<string>();
  let tempRoot = '';
  // Map from original spec string → resolved version info (populated during resolvePackage calls)
  const resolvedSpecMap = new Map<
    string,
    { source: 'npm' | 'git' | 'local'; resolvedVersion: string }
  >();
  // Optional frozen version map: spec → exact pinned version

  let lockedVersions: Map<string, string> | undefined;

  // Progress bookkeeping: position of each fetched source and how many are expected in total
  const announcedSpecs = new Set<string>();
  const fetchedSources = new Set<string>();
  let fetchCount = 0;
  // Per git clone dir: what is needed to report the later "files" phase of the same source
  const fetchInfoByPath = new Map<string, FetchInfo>();

  const ensureTempRoot = (): string => {
    if (!tempRoot) {
      tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-git-'));
      emitLog(onProgress, 'source', `using temp git directory ${tempRoot}`);
    }
    return tempRoot;
  };

  return {
    async resolvePackage(
      entry: FiledistExtractEntry,
      upgrade: boolean,
    ): Promise<ResolvedPackageSource> {
      if (!entry.package) {
        throw new Error('resolvePackage requires an entry with a package spec');
      }

      const originalSpec = entry.package;
      const target = parsePackageTarget(originalSpec);

      // When locked versions are set, pin the requested version (branch/tag/commit for git, semver for npm)
      // eslint-disable-next-line no-undefined
      if (lockedVersions !== undefined) {
        const pinnedVersion = lockedVersions.get(originalSpec);
        // eslint-disable-next-line no-undefined
        if (pinnedVersion !== undefined) {
          target.requestedVersion = pinnedVersion;
        }
      }

      const sparsePatterns = entry.selector?.files ?? [];
      const patternsKey = [...sparsePatterns].sort().join('\0');
      const cacheKey = `${target.source}|${target.packageName}|${target.requestedVersion ?? ''}|${patternsKey}`;

      if (!upgrade) {
        const cached = packageCache.get(cacheKey);
        if (cached) {
          resolvedSpecMap.set(originalSpec, {
            source: cached.source,
            resolvedVersion: cached.packageVersion,
          });
          return cached;
        }
      }

      let fetchInfo: FetchInfo | undefined;
      let fetchSource: () => Promise<ResolvedPackageSource>;
      if (target.source === 'local') {
        fetchSource = async (): Promise<ResolvedPackageSource> => resolveLocalPackage(target, cwd);
      } else {
        fetchCount++;
        const sourceKey = `${target.source}|${target.packageName}|${target.requestedVersion ?? ''}`;
        fetchInfo = {
          source: redactUrl(originalSpec),
          index: fetchCount,
          total: Math.max(announcedSpecs.size, fetchCount),
          additional: fetchedSources.has(sourceKey),
        };
        fetchedSources.add(sourceKey);
        fetchSource =
          target.source === 'git'
            ? async (): Promise<ResolvedPackageSource> =>
                resolveGitPackage(target, cwd, ensureTempRoot, onProgress, sparsePatterns)
            : async (): Promise<ResolvedPackageSource> =>
                resolveNpmPackage(target, upgrade, cwd, onProgress);
      }

      const packageSource = fetchInfo
        ? await trackFetch(
            fetchInfo,
            isNpmAlreadyInstalled(target, upgrade, cwd),
            onProgress,
            fetchSource,
          )
        : await fetchSource();
      packageCache.set(cacheKey, packageSource);
      resolvedSpecMap.set(originalSpec, {
        source: packageSource.source,
        resolvedVersion: packageSource.packageVersion,
      });
      if (packageSource.source === 'git') {
        cloneDirs.add(packageSource.packagePath);
        if (fetchInfo) fetchInfoByPath.set(packageSource.packagePath, fetchInfo);
      }
      return packageSource;
    },
    expandGitSparseCheckout(packagePath: string, patterns: string[]): void {
      if (patterns.length === 0) return;
      const gitDir = path.join(packagePath, '.git');
      if (!fs.existsSync(gitDir)) return;
      emitLog(
        onProgress,
        'source',
        `expanding sparse checkout at ${formatDisplayPath(packagePath, cwd)} with [${patterns.join(', ')}]`,
      );
      const info = fetchInfoByPath.get(packagePath);
      const base = info && {
        source: info.source,
        phase: 'files' as const,
        index: info.index,
        total: info.total,
      };
      const startedAt = Date.now();
      if (base) onProgress?.({ type: 'source-fetch-start', ...base });
      try {
        spawnWithLog(
          'git',
          ['-C', packagePath, 'sparse-checkout', 'set', '--no-cone', ...patterns],
          cwd,
          onProgress,
          true,
        );
        spawnWithLog('git', ['-C', packagePath, 'checkout'], cwd, onProgress, true);
      } catch (error) {
        if (base) {
          onProgress?.({
            type: 'source-fetch-end',
            ...base,
            status: 'failed',
            elapsedMs: Date.now() - startedAt,
          });
        }
        throw error;
      }
      if (base) {
        onProgress?.({
          type: 'source-fetch-end',
          ...base,
          status: 'ok',
          elapsedMs: Date.now() - startedAt,
        });
      }
    },
    expectSources(entries: FiledistExtractEntry[]): void {
      for (const entry of entries) {
        if (!entry.package || announcedSpecs.has(entry.package)) continue;
        if (parsePackageTarget(entry.package).source === 'local') continue;
        announcedSpecs.add(entry.package);
      }
    },
    getResolvedPackages(): Map<
      string,
      { source: 'npm' | 'git' | 'local'; resolvedVersion: string }
    > {
      return new Map(resolvedSpecMap);
    },
    setLockedVersions(locked: Map<string, string>): void {
      lockedVersions = locked;
    },
    cleanup(): void {
      for (const cloneDir of cloneDirs) {
        if (fs.existsSync(cloneDir)) {
          fs.rmSync(cloneDir, { recursive: true, force: true });
        }
      }
      cloneDirs.clear();

      if (tempRoot && fs.existsSync(tempRoot)) {
        try {
          fs.rmSync(tempRoot, { recursive: true, force: true });
        } catch {
          // ignore cleanup failures
        }
      }
    },
  };
}

/** True when an npm package already installed in cwd satisfies the request (nothing to fetch). */
function isNpmAlreadyInstalled(target: PackageTarget, upgrade: boolean, cwd: string): boolean {
  return (
    target.source === 'npm' &&
    !upgrade &&
    getInstalledIfSatisfies(target.packageName, target.requestedVersion, cwd) !== null
  );
}

function resolveLocalPackage(target: PackageTarget, cwd: string): ResolvedPackageSource {
  const resolvedPath = path.isAbsolute(target.packageName)
    ? target.packageName
    : path.resolve(cwd, target.packageName);

  if (!fs.existsSync(resolvedPath)) {
    throw new Error(
      `Local package directory not found: "${resolvedPath}". ` +
        `Spec was "file://${target.packageName}".`,
    );
  }
  if (!fs.statSync(resolvedPath).isDirectory()) {
    throw new Error(
      `Local package path is not a directory: "${resolvedPath}". ` +
        `Spec was "file://${target.packageName}".`,
    );
  }

  return {
    source: 'local',
    packageName: target.packageName,
    packageVersion: '0',
    packagePath: resolvedPath,
  };
}

async function resolveNpmPackage(
  target: PackageTarget,
  upgrade: boolean,
  cwd: string,
  onProgress: OnProgress,
): Promise<ResolvedPackageSource> {
  const packagePath = await installOrUpgradePackage(
    target.packageName,
    target.requestedVersion,
    upgrade,
    cwd,
    onProgress,
  );

  let installedVersion = '0.0.0';
  try {
    const pkgJsonContent = JSON.parse(
      fs.readFileSync(path.join(packagePath, 'package.json')).toString(),
    ) as { version: string };
    installedVersion = pkgJsonContent.version;
  } catch {
    // fallback
  }

  return {
    source: 'npm',
    packageName: target.packageName,
    packageVersion: installedVersion,
    packagePath,
  };
}

async function resolveGitPackage(
  target: PackageTarget,
  cwd: string,
  ensureTempRoot: () => string,
  onProgress: OnProgress,
  sparsePatterns: string[] = [],
): Promise<ResolvedPackageSource> {
  const tempRoot = ensureTempRoot();

  const cloneDir = path.join(tempRoot, buildCloneDirName(target, sparsePatterns));
  if (fs.existsSync(cloneDir)) {
    fs.rmSync(cloneDir, { recursive: true, force: true });
  }

  emitLog(
    onProgress,
    'source',
    `cloning ${target.repository} into ${formatDisplayPath(cloneDir, cwd)}`,
  );

  // Phase 1: sparse clone — always fetch only config files + any explicit caller patterns.
  // This lets us read nested filedist config before deciding which content files to fetch.
  // .git is intentionally kept alive so phase 2 (expandGitSparseCheckout) can run later.
  spawnWithLog(
    'git',
    ['clone', '--filter=blob:none', '--no-checkout', '--sparse', target.repository!, cloneDir],
    cwd,
    onProgress,
    true,
  );

  const configFilePatterns = ['.filedist-package.yml'];
  const phase1Patterns = [...new Set([...configFilePatterns, ...sparsePatterns])];
  spawnWithLog(
    'git',
    ['-C', cloneDir, 'sparse-checkout', 'set', '--no-cone', ...phase1Patterns],
    cwd,
    onProgress,
    true,
  );

  const checkoutRef = target.requestedVersion
    ? ['-C', cloneDir, 'checkout', target.requestedVersion]
    : ['-C', cloneDir, 'checkout'];
  spawnWithLog('git', checkoutRef, cwd, onProgress, true);

  const revision = spawnWithLog('git', ['-C', cloneDir, 'rev-parse', 'HEAD'], cwd, onProgress, true)
    .stdout.toString()
    .trim();

  return {
    source: 'git',
    packageName: target.packageName,
    packageVersion: revision ? revision.slice(0, 12) : target.requestedVersion || 'HEAD',
    packagePath: cloneDir,
  };
}

function buildCloneDirName(target: PackageTarget, sparsePatterns: string[] = []): string {
  const pathSegments = target.packageName.split(/[/:]/).filter(Boolean);
  const lastPathSegment = pathSegments.at(-1);
  const baseName = lastPathSegment?.replace(/\.git$/, '')?.replace(/[^\w.-]+/g, '-') ?? 'repo';
  const patternsFingerprint = [...sparsePatterns].sort().join('\0');
  const digest = crypto
    .createHash('sha1')
    .update(`${target.packageName}@${target.requestedVersion ?? ''}\0${patternsFingerprint}`)
    .digest('hex')
    .slice(0, 12);
  return `${baseName}-${digest}`;
}
