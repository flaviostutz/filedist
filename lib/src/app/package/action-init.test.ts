/* eslint-disable @typescript-eslint/no-empty-function */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

import yaml from 'js-yaml';

import { actionInit } from './action-init';

// Mock spawnSync globally so no real package manager commands run during tests
jest.mock('node:child_process', () => ({
  ...jest.requireActual('node:child_process'),
  spawnSync: jest.fn(() => ({
    pid: 0,
    output: [],
    stdout: '',
    stderr: '',
    status: 0,
  })),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports, import/no-commonjs
const { spawnSync: mockSpawnSync } = require('node:child_process') as {
  spawnSync: jest.Mock;
};

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-action-init-'));
  mockSpawnSync.mockClear();
  mockSpawnSync.mockReturnValue({
    pid: 0,
    output: [],
    stdout: '',
    stderr: '',
    status: 0,
  });
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

describe('actionInit', () => {
  it('creates package.json in a new directory', async () => {
    const outputDir = path.join(tmpDir, 'my-data-pkg');
    await actionInit(outputDir, void 0);

    const pkgJson = JSON.parse(fs.readFileSync(path.join(outputDir, 'package.json')).toString());
    expect(pkgJson.name).toBe('my-data-pkg');
    expect(pkgJson.version).toBe('1.0.0');
    expect(pkgJson.bin).toBe('bin/filedist.js');
  });

  it('creates bin/filedist.js shim', async () => {
    const outputDir = path.join(tmpDir, 'my-pkg');
    await actionInit(outputDir, void 0);

    const binPath = path.join(outputDir, 'bin', 'filedist.js');
    expect(fs.existsSync(binPath)).toBe(true);
    const content = fs.readFileSync(binPath, 'utf8');
    expect(content).toContain("require('filedist').binpkg(__dirname, process.argv.slice(2))");
  });

  it('updates existing package.json without throwing', async () => {
    const outputDir = path.join(tmpDir, 'existing-pkg');
    fs.mkdirSync(outputDir, { recursive: true });
    fs.writeFileSync(
      path.join(outputDir, 'package.json'),
      JSON.stringify({
        name: 'existing-pkg',
        version: '2.0.0',
        dependencies: { some: '1' },
      }),
    );

    await actionInit(outputDir, void 0);

    const pkgJson = JSON.parse(fs.readFileSync(path.join(outputDir, 'package.json')).toString());
    expect(pkgJson.name).toBe('existing-pkg');
    expect(pkgJson.version).toBe('2.0.0');
    expect(pkgJson.bin).toBe('bin/filedist.js');
    expect(pkgJson.dependencies.some).toBe('1');
  });

  it('skips creating bin/filedist.js when it already exists', async () => {
    const outputDir = path.join(tmpDir, 'existing-bin');
    fs.mkdirSync(path.join(outputDir, 'bin'), { recursive: true });
    fs.writeFileSync(
      path.join(outputDir, 'bin', 'filedist.js'),
      '#!/usr/bin/env node\n// existing',
    );

    await actionInit(outputDir, void 0);

    const content = fs.readFileSync(path.join(outputDir, 'bin', 'filedist.js'), 'utf8');
    expect(content).toContain('// existing');
  });

  it('emits log events for updated files (observability)', async () => {
    const outputDir = path.join(tmpDir, 'verbose-pkg');
    const messages: string[] = [];
    const consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

    await actionInit(outputDir, (e) => {
      if (e.type === 'log') messages.push(e.message);
    });

    expect(messages.join('\n')).toContain('package.json');
    expect(messages.join('\n')).toContain('filedist.js');
    expect(consoleSpy).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('adds --files patterns to package.json files list and filedist sets', async () => {
    const outputDir = path.join(tmpDir, 'files-pkg');
    await actionInit(outputDir, void 0, { files: ['docs/**', 'data/**'] });

    const pkgJson = JSON.parse(fs.readFileSync(path.join(outputDir, 'package.json')).toString());
    expect(pkgJson.files).toContain('docs/**');
    expect(pkgJson.files).toContain('data/**');
    expect(pkgJson.files).toContain('package.json');
    expect(pkgJson.files).toContain('bin/filedist.js');
    const pkgConfig = yaml.load(
      fs.readFileSync(path.join(outputDir, '.filedist-package.yml'), 'utf8'),
    ) as { sets: Array<{ selector?: { files: string[] } }> };
    expect(pkgConfig.sets[0].selector?.files).toEqual(['docs/**', 'data/**']);
  });

  it('runs package manager add for filedist after writing package.json', async () => {
    const outputDir = path.join(tmpDir, 'install-pkg');
    await actionInit(outputDir, void 0);

    expect(mockSpawnSync).toHaveBeenCalledTimes(1);
    expect(mockSpawnSync.mock.calls[0][0]).toBeTruthy();
    expect((mockSpawnSync.mock.calls[0][1] as string[]).join(' ')).toMatch(/filedist/);
  });
});
