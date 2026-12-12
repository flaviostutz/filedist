/* eslint-disable no-undefined */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import semver from 'semver';
import { detect } from 'package-manager-detector/detect';
import { resolveCommand } from 'package-manager-detector/commands';

import { emitLog, OnProgress } from './emit-log';
import { formatDisplayPath } from './utils';

const PACKAGE_MANAGER_LOCK_FILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
  'deno.lock',
] as const;

/**
 * Return the installed package path if already present and satisfies the requested version.
 */
export function getInstalledIfSatisfies(
  name: string,
  version: string | undefined,
  workDir: string,
): string | null {
  const installedPath = path.join(workDir, 'node_modules', name, 'package.json');
  if (!fs.existsSync(installedPath)) {
    // eslint-disable-next-line unicorn/no-null
    return null;
  }
  const installedPkg = JSON.parse(fs.readFileSync(installedPath).toString()) as {
    version?: string;
  };
  const installedVersion = installedPkg.version ?? '';
  if (!version || semver.satisfies(installedVersion, version)) {
    return path.dirname(installedPath);
  }
  // eslint-disable-next-line unicorn/no-null
  return null;
}

/**
 * Run the package-manager install/upgrade command for a given spec.
 * Detects the package manager in use and executes the appropriate CLI command.
 */
async function runPackageManagerCommand(
  spec: string,
  commandType: 'add' | 'upgrade',
  workDir: string,
  onProgress?: OnProgress,
): Promise<void> {
  emitLog(
    onProgress,
    '',
    `Running package manager command for spec "${spec}" with type "${commandType}" in directory "${formatDisplayPath(workDir, workDir)}"`,
  );
  const detected = await detect({ cwd: workDir });
  const agent = detected?.agent ?? 'npm';

  emitLog(onProgress, '', `Detected package manager: ${agent}`);
  const resolved = resolveCommand(agent, commandType, [spec]);
  if (!resolved) {
    throw new Error(`Could not resolve "${commandType}" command for package manager "${agent}"`);
  }

  const extraArgs: string[] = [];

  // Always install as a dev dependency
  if (commandType === 'add') {
    extraArgs.push(agent === 'deno' ? '-d' : '-D');
  }

  // pnpm in a workspace root requires --workspace-root so it doesn't refuse to install
  if (agent === 'pnpm' && fs.existsSync(path.join(workDir, 'pnpm-workspace.yaml'))) {
    extraArgs.push('--workspace-root');
  }

  spawnWithLog(resolved.command, [...resolved.args, ...extraArgs], workDir, onProgress, true);
}

/**
 * Install and/or upgrade a package using the detected package manager.
 * Returns the installed package path under node_modules.
 * If no package.json exists in the working directory, one is initialised automatically.
 */
export async function installOrUpgradePackage(
  name: string,
  version: string | undefined,
  upgrade: boolean,
  cwd?: string,
  onProgress?: OnProgress,
): Promise<string> {
  const workDir = cwd ?? process.cwd();

  emitLog(
    onProgress,
    '',
    `installing/upgrading package="${name}", version="${version}", upgrade=${upgrade}, cwd="${formatDisplayPath(workDir, workDir)}"`,
  );
  const spec = version ? `${name}@${version}` : `${name}@latest`;

  // Check if already installed with a satisfying version (skip install if not upgrading)
  if (!upgrade) {
    const cached = getInstalledIfSatisfies(name, version, workDir);
    if (cached) {
      emitLog(onProgress, '', `installed package is already up to date`);
      return cached;
    }
  }

  // Ensure a package.json exists so the package manager can operate
  // this happens when filedist is used as npx without a package.json in the current directory, for example
  const pkgJsonPath = path.join(workDir, 'package.json');
  if (!fs.existsSync(pkgJsonPath)) {
    emitLog(
      onProgress,
      '',
      `No package.json found in ${formatDisplayPath(workDir, workDir)}, initializing one`,
    );
    initTempPackageJson(workDir, onProgress);

    // reinstall itself to ensure it's present in node_modules for later use (e.g. to access its own package.json)
    // this might happen if using npx, for example, which runs the package without installing it in the local node_modules
    const selfPkgJsonPath = path.join(__dirname, '..', '..', 'package.json');
    const selfPkg = JSON.parse(fs.readFileSync(selfPkgJsonPath).toString()) as {
      name: string;
      version: string;
    };
    const selfSpec = `${selfPkg.name}@${selfPkg.version}`;
    emitLog(
      onProgress,
      '',
      `reinstalling self (${selfSpec}) in dir ${formatDisplayPath(workDir, workDir)} to ensure it's upgraded`,
    );
    await runPackageManagerCommand(selfSpec, 'add', workDir, onProgress);
  }

  // install or upgrade the requested package
  // make sure it's in package.json dependencies (needed before "upgrade")
  await runPackageManagerCommand(spec, 'add', workDir, onProgress);
  if (upgrade) {
    await runPackageManagerCommand(spec, 'upgrade', workDir, onProgress);
  }

  let pkgPath = path.join(workDir, 'node_modules', name);
  if (!fs.existsSync(pkgPath)) {
    // Fall back to Node.js module resolution, which handles pnpm workspaces where the
    // package may be installed in the workspace root's node_modules rather than locally.
    emitLog(
      onProgress,
      '',
      `${formatDisplayPath(pkgPath, workDir)} not found, trying require.resolve fallback`,
    );
    try {
      const resolved = require.resolve(`${name}/package.json`, { paths: [workDir] });
      pkgPath = path.dirname(resolved);
      emitLog(
        onProgress,
        '',
        `resolved ${name} via require.resolve to ${formatDisplayPath(pkgPath, workDir)}`,
      );
    } catch {
      throw new Error(
        `Package "${name}" was not found at "${path.join(workDir, 'node_modules', name)}" after installation. ` +
          `Ensure you are running from a directory that has a package.json file.`,
      );
    }
  }
  return pkgPath;
}

/**
 * Return the installed package path under cwd/node_modules, or null if not installed.
 */
export function getInstalledPackagePath(name: string, cwd?: string): string | null {
  const workDir = cwd ?? process.cwd();
  const pkgJsonPath = path.join(workDir, 'node_modules', name, 'package.json');
  if (fs.existsSync(pkgJsonPath)) {
    return path.dirname(pkgJsonPath);
  }
  // eslint-disable-next-line unicorn/no-null
  return null;
}

/**
 * Initialise a minimal package.json and ensure node_modules is listed in .gitignore
 * for the given working directory.
 */
export function initTempPackageJson(workDir: string, onProgress?: OnProgress): void {
  const pkgJsonPath = path.join(workDir, 'package.json');
  emitLog(
    onProgress,
    'extract',
    `creating temporary package.json at ${formatDisplayPath(pkgJsonPath, workDir)} for this extraction`,
  );

  fs.writeFileSync(
    pkgJsonPath,
    JSON.stringify({ name: 'filedist-tmp', version: '99.99.99', private: true }, undefined, 2),
  );

  // Ensure node_modules is ignored in .gitignore
  const gitignorePath = path.join(workDir, '.gitignore');
  const gitignoreEntry = 'node_modules';
  if (fs.existsSync(gitignorePath)) {
    const existing = fs.readFileSync(gitignorePath, 'utf8');
    const lines = existing.split('\n').map((l) => l.trim());
    if (!lines.includes(gitignoreEntry)) {
      fs.appendFileSync(gitignorePath, `\n${gitignoreEntry}\n`);
    }
  } else {
    fs.writeFileSync(gitignorePath, `${gitignoreEntry}\n`);
  }
}

export function cleanupTempPackageJson(cwd: string, onProgress?: OnProgress): void {
  const tempPkgJsonPath = path.join(cwd, 'package.json');
  if (!fs.existsSync(tempPkgJsonPath)) return;

  // verify if this package.json was created by us (filedist) by checking its name and version
  const tempPkgJsonContent = JSON.parse(fs.readFileSync(tempPkgJsonPath).toString()) as {
    name: string;
    version: string;
  };
  if (tempPkgJsonContent.name !== 'filedist-tmp' || tempPkgJsonContent.version !== '99.99.99')
    return;

  emitLog(
    onProgress,
    'extract',
    `removing temporary package.json and node_modules at ${formatDisplayPath(tempPkgJsonPath, cwd)} created for this extraction`,
  );
  // remove package.json
  fs.unlinkSync(tempPkgJsonPath);
  // remove node_modules
  const tempNodeModulesPath = path.join(cwd, 'node_modules');
  if (fs.existsSync(tempNodeModulesPath)) {
    fs.rmSync(tempNodeModulesPath, { recursive: true, force: true });
  }
  for (const lockFileName of PACKAGE_MANAGER_LOCK_FILES) {
    const lockFilePath = path.join(cwd, lockFileName);
    if (fs.existsSync(lockFilePath)) {
      fs.rmSync(lockFilePath, { force: true });
    }
  }
  // cleanup .gitignore if it only contains node_modules (optional, can be left as is)
  const gitignorePath = path.join(cwd, '.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const existing = fs.readFileSync(gitignorePath, 'utf8');
    const lines = existing.split('\n').map((l) => l.trim());
    if (lines.length === 1 && lines[0] === 'node_modules') {
      emitLog(onProgress, '', `Removing .gitignore entries`);
      fs.unlinkSync(gitignorePath);
    }
  }
}

export function spawnWithLog(
  command: string,
  args: string[],
  workDir: string,
  onProgress: OnProgress,
  failOnError: boolean,
): ReturnType<typeof spawnSync> {
  const scriptCmd = [command, ...args]
    .map((part) => (/\s/.test(part) ? JSON.stringify(part) : part))
    .join(' ');
  emitLog(
    onProgress,
    '',
    `Running command: ${scriptCmd} in ${formatDisplayPath(workDir, workDir)}`,
  );
  const result = spawnSync(command, args, {
    cwd: workDir,
    stdio: 'pipe',
    encoding: 'utf8',
  });

  // command output is a diagnostic detail, unless the command failed: then it explains the failure
  const failed = result.status !== 0;
  const stdout = (result.stdout ?? '').toString();
  const stderr = (result.stderr ?? '').toString();
  if (stdout.length > 0) emitLog(onProgress, '', stdout, failed ? 'error' : 'debug');
  if (stderr.length > 0) emitLog(onProgress, '', stderr, failed ? 'error' : 'debug');

  if (result.error) {
    emitLog(onProgress, '', `Error: ${result.error.message}`);
    if (failOnError) {
      throw result.error;
    }
  }

  if (failed && failOnError) {
    throw new Error(`Command "${scriptCmd}" failed with exit code ${result.status}`);
  }

  return result;
}
