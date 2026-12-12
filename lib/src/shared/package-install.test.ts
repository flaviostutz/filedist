/* eslint-disable unicorn/no-null */
/* eslint-disable @typescript-eslint/no-empty-function */
/* eslint-disable no-undefined */
import fs from 'node:fs';
import os from 'node:os';
import childProcess from 'node:child_process';
import path from 'node:path';

import { detect } from 'package-manager-detector/detect';

import {
  getInstalledPackagePath,
  getInstalledIfSatisfies,
  installOrUpgradePackage,
  initTempPackageJson,
  cleanupTempPackageJson,
} from './package-install';
import { ProgressEvent } from './progress-events';

jest.mock('package-manager-detector/detect');

describe('getInstalledPackagePath', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-installed-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns null when the package is not installed', () => {
    expect(getInstalledPackagePath('nonexistent-pkg', tmpDir)).toBeNull();
  });

  it('returns the package directory when package.json exists under node_modules', () => {
    const pkgDir = path.join(tmpDir, 'node_modules', 'my-pkg');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), '{"name":"my-pkg"}');
    expect(getInstalledPackagePath('my-pkg', tmpDir)).toBe(pkgDir);
  });
});

describe('getInstalledIfSatisfies', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-satisfies-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns null when package is not installed', () => {
    expect(getInstalledIfSatisfies('missing-pkg', '1.0.0', tmpDir)).toBeNull();
  });

  describe('integrated – real node_modules', () => {
    // projectRoot is the lib/ folder where node_modules actually lives
    const projectRoot = path.resolve(__dirname, '..', '..');

    it('finds semver when the installed version satisfies ^7.0.0', () => {
      const result = getInstalledIfSatisfies('semver', '^7.0.0', projectRoot);
      expect(result).toBe(path.join(projectRoot, 'node_modules', 'semver'));
    });

    it('finds semver with no version constraint', () => {
      const result = getInstalledIfSatisfies('semver', undefined, projectRoot);
      expect(result).toBe(path.join(projectRoot, 'node_modules', 'semver'));
    });

    it('returns null when requesting a version that the installed semver does not satisfy', () => {
      // semver 7.x is installed; require 6.x should not match
      const result = getInstalledIfSatisfies('semver', '^6.0.0', projectRoot);
      expect(result).toBeNull();
    });

    it('returns null for a package that is not in node_modules at all', () => {
      const result = getInstalledIfSatisfies('__definitely-not-installed__', '1.0.0', projectRoot);
      expect(result).toBeNull();
    });
  });
});

describe('installPackage', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-installpkg-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('returns cached path when package already installed and upgrade is false', async () => {
    const pkgDir = path.join(tmpDir, 'node_modules', 'cached-pkg');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), '{"name":"cached-pkg","version":"1.0.0"}');
    const result = await installOrUpgradePackage('cached-pkg', '1.0.0', false, tmpDir);
    expect(result).toBe(pkgDir);
  });

  it('throws an Error with detail when spawnSync fails', async () => {
    // Simulate spawnSync returning an error object (e.g. ENOENT)
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
      pid: 0,
      output: [],
      stdout: '',
      stderr: '',
      status: 1,
      signal: null,
      error: new Error('spawn error'),
    });
    try {
      await expect(
        installOrUpgradePackage('__nonexistent_pkg_xyz_abc__', '0.0.1', true, tmpDir),
      ).rejects.toThrow(/spawn error/);
    } finally {
      spy.mockRestore();
    }
  });

  it('throws when spawnSync exits with non-zero status but no error object (e.g. pnpm workspace conflict)', async () => {
    // This is the real-world case: pnpm exits with code 1 but no system-level error.
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
      pid: 0,
      output: [],
      stdout: '',
      stderr: 'ERR_PNPM_ADDING_TO_ROOT',
      status: 1,
      signal: null,
    });
    try {
      await expect(
        installOrUpgradePackage('__nonexistent_pkg_xyz_abc__', '0.0.1', true, tmpDir),
      ).rejects.toThrow(/exit code 1/);
    } finally {
      spy.mockRestore();
    }
  });

  it('throws a clear error when install succeeds but package not found in node_modules', async () => {
    // Simulate a scenario where spawnSync ran fine but no node_modules/<pkg> was created.
    // We spy on spawnSync to be a no-op for all calls (self-install + main install).
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
      pid: 0,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
    });
    try {
      await expect(installOrUpgradePackage('ghost-pkg', '1.0.0', true, tmpDir)).rejects.toThrow(
        /was not found.*after installation.*package\.json/i,
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('creates package.json when it does not exist before installing', async () => {
    // No package.json in tmpDir initially
    expect(fs.existsSync(path.join(tmpDir, 'package.json'))).toBe(false);
    // Spy captures whether package.json already exists when spawnSync is first called (self-install).
    // A second call is made for the main package install – both are no-ops.
    let pkgJsonExistedDuringInstall = false;
    const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
      if (!pkgJsonExistedDuringInstall) {
        pkgJsonExistedDuringInstall = fs.existsSync(path.join(tmpDir, 'package.json'));
      }
      return {
        pid: 0,
        output: [],
        stdout: '',
        stderr: '',
        status: 0,
        signal: null,
      };
    });
    try {
      // upgrade=true skips cache; spawnSync no-op means node_modules/<pkg> won't appear → throws
      await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow(
        /was not found.*after installation/i,
      );
      expect(pkgJsonExistedDuringInstall).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, 'package.json'))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it('creates .gitignore with node_modules when package.json is auto-created and no .gitignore exists', async () => {
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
      pid: 0,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
    });
    try {
      await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
      const gitignorePath = path.join(tmpDir, '.gitignore');
      expect(fs.existsSync(gitignorePath)).toBe(true);
      expect(fs.readFileSync(gitignorePath, 'utf8')).toContain('node_modules');
    } finally {
      spy.mockRestore();
    }
  });

  it('appends node_modules to existing .gitignore when not already present', async () => {
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'dist\n');
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
      pid: 0,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
    });
    try {
      await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
      const content = fs.readFileSync(path.join(tmpDir, '.gitignore'), 'utf8');
      expect(content).toContain('dist');
      expect(content).toContain('node_modules');
    } finally {
      spy.mockRestore();
    }
  });

  it('does not duplicate node_modules in .gitignore when already present', async () => {
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'node_modules\n');
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
      pid: 0,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
    });
    try {
      await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
      const content = fs.readFileSync(path.join(tmpDir, '.gitignore'), 'utf8');
      const occurrences = content.split('node_modules').length - 1;
      expect(occurrences).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('does not create .gitignore when package.json already exists', async () => {
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
    );
    const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValueOnce({
      pid: 0,
      output: [],
      stdout: '',
      stderr: '',
      status: 0,
      signal: null,
    });
    try {
      await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
      expect(fs.existsSync(path.join(tmpDir, '.gitignore'))).toBe(false);
    } finally {
      spy.mockRestore();
    }
  });

  describe('new project setup (no package.json)', () => {
    it('auto-created package.json has expected content', async () => {
      const spy = jest.spyOn(childProcess, 'spawnSync').mockReturnValue({
        pid: 0,
        output: [],
        stdout: '',
        stderr: '',
        status: 0,
        signal: null,
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        const pkgJson = JSON.parse(
          fs.readFileSync(path.join(tmpDir, 'package.json')).toString(),
        ) as Record<string, unknown>;
        expect(pkgJson.name).toBe('filedist-tmp');
        expect(pkgJson.version).toBe('99.99.99');
        expect(pkgJson.private).toBe(true);
      } finally {
        spy.mockRestore();
      }
    });

    it('makes three spawnSync calls: self-install first, then add and upgrade the target package', async () => {
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls).toHaveLength(3);
        expect(calls[0].args.join(' ')).not.toContain('some-pkg');
        // Second call: add of the target package
        expect(calls[1].args.join(' ')).toContain('some-pkg');
        // Third call: upgrade of the target package
        expect(calls[2].args.join(' ')).toContain('some-pkg');
      } finally {
        spy.mockRestore();
      }
    });

    it('self-install uses add (not upgrade) command', async () => {
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls[0].args.join(' ')).not.toMatch(/update/i);
      } finally {
        spy.mockRestore();
      }
    });

    it('makes two spawnSync calls (add + upgrade) when package.json already exists', async () => {
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
      );
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls).toHaveLength(2);
        expect(calls[0].args.join(' ')).toContain('some-pkg');
        expect(calls[1].args.join(' ')).toContain('some-pkg');
      } finally {
        spy.mockRestore();
      }
    });

    it('propagates error from self-install step', async () => {
      let callCount = 0;
      const selfInstallError = new Error('self-install network error');
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation(() => {
        callCount += 1;
        if (callCount === 1) {
          // Simulate self-install failure via result.error
          return {
            pid: 0,
            output: [],
            stdout: '',
            stderr: '',
            status: 1,
            signal: null,
            error: selfInstallError,
          };
        }
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow(
          /self-install network error/i,
        );
      } finally {
        spy.mockRestore();
      }
    });
  });

  describe('dev dependency flag', () => {
    it('adds -D to add command args for non-Deno package managers', async () => {
      jest.mocked(detect).mockResolvedValue({ agent: 'npm', name: 'npm', version: null } as any);
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
      );
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        // The add call should carry -D; the upgrade call should not
        expect(calls[0].args).toContain('-D');
        expect(calls[1].args).not.toContain('-D');
      } finally {
        spy.mockRestore();
        jest.mocked(detect).mockReset();
      }
    });

    it('adds -d (not -D) to add command args for Deno', async () => {
      jest.mocked(detect).mockResolvedValue({
        agent: 'deno',
        name: 'deno',
        version: null,
      } as any);
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
      );
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls[0].args).toContain('-d');
        expect(calls[0].args).not.toContain('-D');
      } finally {
        spy.mockRestore();
        jest.mocked(detect).mockReset();
      }
    });
  });

  describe('pnpm workspace root', () => {
    it('adds --workspace-root when pnpm is detected and pnpm-workspace.yaml exists', async () => {
      jest.mocked(detect).mockResolvedValue({
        agent: 'pnpm',
        name: 'pnpm',
        version: null,
      } as any);
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
      );
      fs.writeFileSync(path.join(tmpDir, 'pnpm-workspace.yaml'), 'packages:\n  - .\n');
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls[0].args).toContain('--workspace-root');
      } finally {
        spy.mockRestore();
        jest.mocked(detect).mockReset();
      }
    });

    it('does not add --workspace-root when pnpm-workspace.yaml is absent', async () => {
      jest.mocked(detect).mockResolvedValue({
        agent: 'pnpm',
        name: 'pnpm',
        version: null,
      } as any);
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
      );
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls[0].args).not.toContain('--workspace-root');
      } finally {
        spy.mockRestore();
        jest.mocked(detect).mockReset();
      }
    });

    it('does not add --workspace-root when npm is used even if pnpm-workspace.yaml exists', async () => {
      jest.mocked(detect).mockResolvedValue({ agent: 'npm', name: 'npm', version: null } as any);
      fs.writeFileSync(
        path.join(tmpDir, 'package.json'),
        JSON.stringify({ name: 'existing', version: '1.0.0', private: true }),
      );
      fs.writeFileSync(path.join(tmpDir, 'pnpm-workspace.yaml'), 'packages:\n  - .\n');
      const calls: { command: string; args: string[] }[] = [];
      const spy = jest.spyOn(childProcess, 'spawnSync').mockImplementation((cmd, args) => {
        calls.push({
          command: cmd as string,
          args: (args ?? []) as string[],
        });
        return {
          pid: 0,
          output: [],
          stdout: '',
          stderr: '',
          status: 0,
          signal: null,
        };
      });
      try {
        await expect(installOrUpgradePackage('some-pkg', '1.0.0', true, tmpDir)).rejects.toThrow();
        expect(calls[0].args).not.toContain('--workspace-root');
      } finally {
        spy.mockRestore();
        jest.mocked(detect).mockReset();
      }
    });
  });
});

describe('initTempPackageJson', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-inittmp-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates package.json with the expected filedist-tmp structure', () => {
    initTempPackageJson(tmpDir);
    const pkgJsonPath = path.join(tmpDir, 'package.json');
    expect(fs.existsSync(pkgJsonPath)).toBe(true);
    const content = JSON.parse(fs.readFileSync(pkgJsonPath).toString()) as Record<string, unknown>;
    expect(content.name).toBe('filedist-tmp');
    expect(content.version).toBe('99.99.99');
    expect(content.private).toBe(true);
  });

  it('creates .gitignore with node_modules when no .gitignore exists', () => {
    initTempPackageJson(tmpDir);
    const gitignorePath = path.join(tmpDir, '.gitignore');
    expect(fs.existsSync(gitignorePath)).toBe(true);
    expect(fs.readFileSync(gitignorePath, 'utf8')).toContain('node_modules');
  });

  it('appends node_modules to an existing .gitignore that does not have it', () => {
    const gitignorePath = path.join(tmpDir, '.gitignore');
    fs.writeFileSync(gitignorePath, 'dist\n');
    initTempPackageJson(tmpDir);
    const content = fs.readFileSync(gitignorePath, 'utf8');
    expect(content).toContain('dist');
    expect(content).toContain('node_modules');
  });

  it('does not duplicate node_modules in an existing .gitignore', () => {
    const gitignorePath = path.join(tmpDir, '.gitignore');
    fs.writeFileSync(gitignorePath, 'node_modules\n');
    initTempPackageJson(tmpDir);
    const content = fs.readFileSync(gitignorePath, 'utf8');
    const occurrences = content.split('node_modules').length - 1;
    expect(occurrences).toBe(1);
  });

  it('emits a debug log event describing the step (observability)', () => {
    const events: ProgressEvent[] = [];
    initTempPackageJson(tmpDir, (e) => events.push(e));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.type === 'log' && e.level === 'debug')).toBe(true);
  });

  it('library without onProgress writes nothing to console (side-effect/isolation)', () => {
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      initTempPackageJson(tmpDir);
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});

describe('cleanupTempPackageJson', () => {
  let tmpDir: string;
  const packageManagerLockFiles = [
    'package-lock.json',
    'npm-shrinkwrap.json',
    'pnpm-lock.yaml',
    'yarn.lock',
    'bun.lock',
    'bun.lockb',
    'deno.lock',
  ];

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-cleanup-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const writeTempPkgJson = (dir: string): void => {
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({ name: 'filedist-tmp', version: '99.99.99', private: true }, undefined, 2),
    );
  };

  it('does nothing when package.json does not exist', () => {
    expect(() => cleanupTempPackageJson(tmpDir)).not.toThrow();
  });

  it('does nothing when package.json was not created by filedist (wrong name)', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({
        name: 'my-real-project',
        version: '99.99.99',
        private: true,
      }),
    );
    fs.writeFileSync(path.join(tmpDir, 'pnpm-lock.yaml'), 'lockfile');
    cleanupTempPackageJson(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'pnpm-lock.yaml'))).toBe(true);
  });

  it('does nothing when package.json was not created by filedist (wrong version)', () => {
    fs.writeFileSync(
      path.join(tmpDir, 'package.json'),
      JSON.stringify({ name: 'filedist-tmp', version: '1.0.0', private: true }),
    );
    cleanupTempPackageJson(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, 'package.json'))).toBe(true);
  });

  it('removes package.json when it is the temp one', () => {
    writeTempPkgJson(tmpDir);
    cleanupTempPackageJson(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, 'package.json'))).toBe(false);
  });

  it('removes node_modules directory when present', () => {
    writeTempPkgJson(tmpDir);
    const nodeModulesPath = path.join(tmpDir, 'node_modules', 'some-pkg');
    fs.mkdirSync(nodeModulesPath, { recursive: true });
    cleanupTempPackageJson(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, 'node_modules'))).toBe(false);
  });

  it('removes package-manager lockfiles when present', () => {
    writeTempPkgJson(tmpDir);
    for (const lockFileName of packageManagerLockFiles) {
      fs.writeFileSync(path.join(tmpDir, lockFileName), 'lockfile');
    }

    cleanupTempPackageJson(tmpDir);

    for (const lockFileName of packageManagerLockFiles) {
      expect(fs.existsSync(path.join(tmpDir, lockFileName))).toBe(false);
    }
  });

  it('does not throw when node_modules does not exist', () => {
    writeTempPkgJson(tmpDir);
    expect(() => cleanupTempPackageJson(tmpDir)).not.toThrow();
  });

  it('removes .gitignore when it contains only node_modules', () => {
    writeTempPkgJson(tmpDir);
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'node_modules');
    cleanupTempPackageJson(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, '.gitignore'))).toBe(false);
  });

  it('keeps .gitignore when it contains other entries besides node_modules', () => {
    writeTempPkgJson(tmpDir);
    fs.writeFileSync(path.join(tmpDir, '.gitignore'), 'dist\nnode_modules\n');
    cleanupTempPackageJson(tmpDir);
    expect(fs.existsSync(path.join(tmpDir, '.gitignore'))).toBe(true);
  });

  it('emits a debug log event describing the step (observability)', () => {
    writeTempPkgJson(tmpDir);
    const events: ProgressEvent[] = [];
    cleanupTempPackageJson(tmpDir, (e) => events.push(e));
    expect(events.length).toBeGreaterThan(0);
    expect(events.every((e) => e.type === 'log' && e.level === 'debug')).toBe(true);
  });

  it('library without onProgress writes nothing to console (side-effect/isolation)', () => {
    writeTempPkgJson(tmpDir);
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    try {
      cleanupTempPackageJson(tmpDir);
      expect(consoleSpy).not.toHaveBeenCalled();
    } finally {
      consoleSpy.mockRestore();
    }
  });
});
