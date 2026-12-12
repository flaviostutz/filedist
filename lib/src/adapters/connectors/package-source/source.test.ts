/* eslint-disable @typescript-eslint/no-empty-function */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ProgressEvent } from '../../../shared/types';

import { createSourceRuntime, parsePackageTarget } from './source';

describe('parsePackageTarget', () => {
  it('defaults to npm when no prefix is present', () => {
    expect(parsePackageTarget('my-pkg@^1.2.3')).toEqual({
      source: 'npm',
      packageName: 'my-pkg',
      requestedVersion: '^1.2.3',
    });
  });

  it('parses an explicit npm prefix', () => {
    expect(parsePackageTarget('npm:@scope/my-pkg@2.x')).toEqual({
      source: 'npm',
      packageName: '@scope/my-pkg',
      requestedVersion: '2.x',
    });
  });

  it('parses a git package with an https repository URL', () => {
    expect(parsePackageTarget('git:https://github.com/acme/repo.git@main')).toEqual({
      source: 'git',
      packageName: 'https://github.com/acme/repo.git',
      requestedVersion: 'main',
      repository: 'https://github.com/acme/repo.git',
    });
  });

  it('parses a git package with a host/path shorthand', () => {
    expect(parsePackageTarget('git:github.com/acme/repo.git@main')).toEqual({
      source: 'git',
      packageName: 'https://github.com/acme/repo.git',
      requestedVersion: 'main',
      repository: 'https://github.com/acme/repo.git',
    });
  });

  it('throws when a git repository spec is missing the git prefix', () => {
    expect(() => parsePackageTarget('https://github.com/acme/repo.git@main')).toThrow(
      'Git repository specs must use the "git:" prefix.',
    );
  });
});

describe('parsePackageTarget — local (file://) source', () => {
  it('parses a relative path', () => {
    expect(parsePackageTarget('file://./relative/dir')).toEqual({
      source: 'local',
      packageName: './relative/dir',
    });
  });

  it('parses an absolute path', () => {
    expect(parsePackageTarget('file:///absolute/path')).toEqual({
      source: 'local',
      packageName: '/absolute/path',
    });
  });

  it('parses a relative path without leading dot-slash', () => {
    expect(parsePackageTarget('file://relative/path')).toEqual({
      source: 'local',
      packageName: 'relative/path',
    });
  });

  it('throws when the path is missing after file://', () => {
    expect(() => parsePackageTarget('file://')).toThrow(
      'Package spec is missing a path after the "file://" prefix.',
    );
  });
});

describe('createSourceRuntime — local (file://) resolution', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-source-local-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('resolves an absolute path and returns packageVersion "0"', async () => {
    const pkgDir = path.join(tmpDir, 'mypkg');
    fs.mkdirSync(pkgDir);

    const runtime = createSourceRuntime(tmpDir);
    const result = await runtime.resolvePackage({ package: `file://${pkgDir}` }, false);

    expect(result.source).toBe('local');
    expect(result.packagePath).toBe(pkgDir);
    expect(result.packageVersion).toBe('0');
  });

  it('resolves a relative path against cwd', async () => {
    const pkgDir = path.join(tmpDir, 'relative-pkg');
    fs.mkdirSync(pkgDir);

    const runtime = createSourceRuntime(tmpDir);
    const result = await runtime.resolvePackage({ package: 'file://./relative-pkg' }, false);

    expect(result.source).toBe('local');
    expect(result.packagePath).toBe(pkgDir);
    expect(result.packageVersion).toBe('0');
  });

  it('records the spec in getResolvedPackages with version "0"', async () => {
    const pkgDir = path.join(tmpDir, 'tracked-pkg');
    fs.mkdirSync(pkgDir);

    const runtime = createSourceRuntime(tmpDir);
    await runtime.resolvePackage({ package: `file://${pkgDir}` }, false);

    const resolved = runtime.getResolvedPackages();
    expect(resolved.get(`file://${pkgDir}`)).toEqual({
      source: 'local',
      resolvedVersion: '0',
    });
  });

  it('throws when the directory does not exist', async () => {
    const runtime = createSourceRuntime(tmpDir);
    await expect(
      runtime.resolvePackage({ package: 'file:///nonexistent/path/that/does/not/exist' }, false),
    ).rejects.toThrow('Local package directory not found');
  });

  it('throws when the path exists but is a file, not a directory', async () => {
    const filePath = path.join(tmpDir, 'not-a-dir.txt');
    fs.writeFileSync(filePath, 'content');

    const runtime = createSourceRuntime(tmpDir);
    await expect(runtime.resolvePackage({ package: `file://${filePath}` }, false)).rejects.toThrow(
      'Local package path is not a directory',
    );
  });
});

describe('createSourceRuntime — fetch progress events', () => {
  let tmpDir: string;
  let repoDir: string;
  let events: ProgressEvent[];
  const fetchEvents = (): ProgressEvent[] => events.filter((e) => e.type.startsWith('source-'));

  const git = (cwd: string, ...args: string[]): void => {
    execFileSync(
      'git',
      [
        '-c',
        'user.email=t@example.com',
        '-c',
        'user.name=t',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd, stdio: 'pipe' },
    );
  };

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-fetch-events-'));
    repoDir = path.join(tmpDir, 'repo');
    fs.mkdirSync(path.join(repoDir, 'docs'), { recursive: true });
    fs.writeFileSync(path.join(repoDir, '.filedist-package.yml'), 'sets: []\n');
    fs.writeFileSync(path.join(repoDir, 'docs', 'a.md'), '# a');
    git(repoDir, 'init', '-q', '-b', 'main');
    git(repoDir, 'add', '.');
    git(repoDir, 'commit', '-q', '-m', 'init');
    events = [];
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  const gitSpec = (): string => `git:file://${repoDir}@main`;

  it('cloned git source emits start and end with revision (happy flow)', async () => {
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));
    runtime.expectSources([{ package: gitSpec() }, { package: 'file://./local' }]);
    try {
      await runtime.resolvePackage({ package: gitSpec() }, false);

      const [start, end] = fetchEvents();
      expect(start).toMatchObject({
        type: 'source-fetch-start',
        source: gitSpec(),
        phase: 'fetch',
        index: 1,
        total: 1,
      });
      expect(end).toMatchObject({ type: 'source-fetch-end', status: 'ok', index: 1, total: 1 });
      expect((end as { revision: string }).revision).toMatch(/^[\da-f]{12}$/);
      expect((end as { elapsedMs: number }).elapsedMs).toBeGreaterThanOrEqual(0);
      expect(fetchEvents()).toHaveLength(2);
    } finally {
      runtime.cleanup();
    }
  });

  it('files phase emitted only when patterns are non-empty (edge case)', async () => {
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));
    try {
      const resolved = await runtime.resolvePackage({ package: gitSpec() }, false);
      events.length = 0;

      runtime.expandGitSparseCheckout(resolved.packagePath, []);
      expect(fetchEvents()).toHaveLength(0);

      runtime.expandGitSparseCheckout(resolved.packagePath, ['docs/**']);
      expect(fetchEvents().map((e) => [e.type, (e as { phase: string }).phase])).toEqual([
        ['source-fetch-start', 'files'],
        ['source-fetch-end', 'files'],
      ]);
      expect(fs.existsSync(path.join(resolved.packagePath, 'docs', 'a.md'))).toBe(true);
    } finally {
      runtime.cleanup();
    }
  });

  it('second clone of the same repo is flagged as additional (edge case)', async () => {
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));
    try {
      await runtime.resolvePackage({ package: gitSpec() }, false);
      await runtime.resolvePackage({ package: gitSpec(), selector: { files: ['docs/**'] } }, false);

      const starts = fetchEvents().filter((e) => e.type === 'source-fetch-start');
      expect(starts).toHaveLength(2);
      expect(starts[0]).not.toHaveProperty('additional');
      expect(starts[1]).toMatchObject({ additional: true, index: 2 });
    } finally {
      runtime.cleanup();
    }
  });

  it('failed clone emits failed end then throws (adversarial/invalid)', async () => {
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));
    try {
      await expect(
        runtime.resolvePackage({ package: `git:file://${tmpDir}/missing-repo@main` }, false),
      ).rejects.toThrow('failed with exit code');

      expect(fetchEvents().map((e) => e.type)).toEqual(['source-fetch-start', 'source-fetch-end']);
      expect(fetchEvents()[1]).toMatchObject({ status: 'failed' });
      // git's own explanation is reported as an error-level log
      expect(events.some((e) => e.type === 'log' && e.level === 'error')).toBe(true);
    } finally {
      runtime.cleanup();
    }
  });

  it('URL with token never appears in events (security)', async () => {
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));
    try {
      await expect(
        runtime.resolvePackage(
          { package: 'git:https://user:s3cr3t-token@127.0.0.1:1/x.git' },
          false,
        ),
      ).rejects.toThrow();
      expect(JSON.stringify(events)).not.toContain('s3cr3t-token');
      expect(fetchEvents().length).toBeGreaterThan(0);
    } finally {
      runtime.cleanup();
    }
  });

  it('cached npm package emits only a cached end event (edge case)', async () => {
    const pkgDir = path.join(tmpDir, 'node_modules', 'cached-pkg');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(
      path.join(pkgDir, 'package.json'),
      JSON.stringify({ name: 'cached-pkg', version: '1.2.3' }),
    );
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));

    await runtime.resolvePackage({ package: 'cached-pkg@1.2.3' }, false);

    expect(fetchEvents()).toHaveLength(1);
    expect(fetchEvents()[0]).toMatchObject({
      type: 'source-fetch-end',
      status: 'cached',
      revision: '1.2.3',
      source: 'cached-pkg@1.2.3',
    });
  });

  it('local source emits no fetch events (edge case)', async () => {
    const localDir = path.join(tmpDir, 'local-pkg');
    fs.mkdirSync(localDir);
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));

    await runtime.resolvePackage({ package: `file://${localDir}` }, false);

    expect(fetchEvents()).toHaveLength(0);
  });

  it('total grows when nested sources are announced later (complex flow)', async () => {
    const runtime = createSourceRuntime(tmpDir, (e) => events.push(e));
    try {
      runtime.expectSources([{ package: gitSpec() }]);
      await runtime.resolvePackage({ package: gitSpec() }, false);
      runtime.expectSources([{ package: gitSpec() }, { package: 'git:file:///nested/repo@main' }]);
      await expect(
        runtime.resolvePackage({ package: 'git:file:///nested/repo@main' }, false),
      ).rejects.toThrow();

      const starts = fetchEvents().filter((e) => e.type === 'source-fetch-start');
      expect(
        starts.map((e) => [(e as { index: number }).index, (e as { total: number }).total]),
      ).toEqual([
        [1, 1],
        [2, 2],
      ]);
    } finally {
      runtime.cleanup();
    }
  });

  it('library without onProgress writes nothing to console (side-effect/isolation)', async () => {
    const spies = [
      jest.spyOn(console, 'log').mockImplementation(() => {}),
      jest.spyOn(console, 'error').mockImplementation(() => {}),
    ];
    const runtime = createSourceRuntime(tmpDir);
    try {
      await runtime.resolvePackage({ package: gitSpec() }, false);
      await expect(
        runtime.resolvePackage({ package: `git:file://${tmpDir}/missing-repo@main` }, false),
      ).rejects.toThrow();
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      runtime.cleanup();
      for (const spy of spies) spy.mockRestore();
    }
  });
});
