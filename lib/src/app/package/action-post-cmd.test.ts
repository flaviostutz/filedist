/* eslint-disable unicorn/no-null */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  describePostCmdFailure,
  formatCommand,
  resolveWindowsExecutable,
  runPostCommands,
} from './action-post-cmd';

jest.mock('node:child_process', () => ({ spawnSync: jest.fn() }));
// eslint-disable-next-line import/no-commonjs, @typescript-eslint/no-require-imports
const { spawnSync } = require('node:child_process') as { spawnSync: jest.Mock };

describe('runPostCommands', () => {
  beforeEach(() => spawnSync.mockReset());

  it('runs commands in order with inherited stdio in cwd and logs each step (happy flow)', () => {
    spawnSync.mockReturnValue({ status: 0, signal: null });
    const log: string[] = [];
    const result = runPostCommands({
      commands: [['a', '1'], ['b']],
      cwd: '/w',
      label: 'post-install',
      log: (m) => log.push(m),
      platform: 'linux',
    });
    expect(result).toEqual({ ok: true });
    expect(spawnSync.mock.calls).toEqual([
      ['a', ['1'], { cwd: '/w', stdio: 'inherit' }],
      ['b', [], { cwd: '/w', stdio: 'inherit' }],
    ]);
    expect(log).toEqual(['[post-install 1/2] running: a 1', '[post-install 2/2] running: b']);
  });

  it('stops at the first failure and returns the command exit code (integration)', () => {
    spawnSync.mockReturnValueOnce({ status: 0 }).mockReturnValueOnce({ status: 9 });
    const result = runPostCommands({
      commands: [['a'], ['b'], ['c']],
      cwd: '/w',
      label: 'post-update',
      platform: 'linux',
    });
    expect(result).toMatchObject({
      ok: false,
      exitCode: 9,
      index: 2,
      total: 3,
      command: ['b'],
    });
    expect(spawnSync).toHaveBeenCalledTimes(2);
  });

  it('returns 127 when the executable is not found (adversarial/invalid)', () => {
    spawnSync.mockReturnValue({
      status: null,
      error: Object.assign(new Error('x'), { code: 'ENOENT' }),
    });
    expect(
      runPostCommands({
        commands: [['nope']],
        cwd: '/w',
        label: 'l',
        platform: 'linux',
      }),
    ).toMatchObject({
      ok: false,
      exitCode: 127,
    });
  });

  it('returns 126 for other spawn errors (adversarial/invalid)', () => {
    spawnSync.mockReturnValue({
      status: null,
      error: Object.assign(new Error('denied'), { code: 'EACCES' }),
    });
    expect(
      runPostCommands({
        commands: [['x']],
        cwd: '/w',
        label: 'l',
        platform: 'linux',
      }),
    ).toMatchObject({
      exitCode: 126,
      reason: 'denied',
    });
  });

  it('returns 128+N when killed by a signal (edge case)', () => {
    spawnSync.mockReturnValue({ status: null, signal: 'SIGTERM' });
    expect(
      runPostCommands({
        commands: [['x']],
        cwd: '/w',
        label: 'l',
        platform: 'linux',
      }),
    ).toMatchObject({
      exitCode: 143,
    });
  });

  it('treats a null status without signal or error as exit 1 (edge case)', () => {
    spawnSync.mockReturnValue({ status: null, signal: null });
    expect(
      runPostCommands({
        commands: [['x']],
        cwd: '/w',
        label: 'l',
        platform: 'linux',
      }),
    ).toMatchObject({
      exitCode: 1,
    });
  });

  it('returns 126 when spawnSync throws (edge case)', () => {
    spawnSync.mockImplementation(() => {
      throw new Error('boom');
    });
    expect(
      runPostCommands({
        commands: [['x']],
        cwd: '/w',
        label: 'l',
        platform: 'linux',
      }),
    ).toMatchObject({
      exitCode: 126,
      reason: 'boom',
    });
  });

  it('on win32 reports 127 when the executable is not on PATH and never spawns (integration)', () => {
    const result = runPostCommands({
      commands: [['definitely-missing']],
      cwd: '/w',
      label: 'l',
      platform: 'win32',
      env: { PATH: '/nowhere' },
    });
    expect(result).toMatchObject({ ok: false, exitCode: 127 });
    expect(spawnSync).not.toHaveBeenCalled();
  });

  it('on win32 reports 127 with a hint when spawn throws EINVAL for a .cmd (integration)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-win-'));
    fs.writeFileSync(path.join(dir, 'tool.cmd'), '');
    try {
      spawnSync.mockImplementation(() => {
        throw Object.assign(new Error('spawn EINVAL'), { code: 'EINVAL' });
      });
      const result = runPostCommands({
        commands: [['tool', 'x']],
        cwd: '/w',
        label: 'l',
        platform: 'win32',
        env: { PATH: dir },
      });
      expect(result).toMatchObject({ ok: false, exitCode: 127 });
      expect((result as { reason: string }).reason).toContain('without a shell');
      expect(spawnSync.mock.calls[0][0]).toBe(path.join(dir, 'tool.cmd'));
    } finally {
      fs.rmSync(dir, { recursive: true });
    }
  });

  it('prints verbose details when verbose (observability)', () => {
    spawnSync.mockReturnValue({ status: 0 });
    const log: string[] = [];
    runPostCommands({
      commands: [['a']],
      cwd: '/w',
      label: 'l',
      verbose: true,
      log: (m) => log.push(m),
      platform: 'linux',
    });
    expect(log.some((l) => l.includes('[verbose] exec ["a"] in /w'))).toBe(true);
  });
});

describe('resolveWindowsExecutable', () => {
  const env = { PATH: ['/a', '/b'].join(path.delimiter) };

  it('tries the name, then .exe, then .cmd on every PATH dir (integration)', () => {
    const existing = new Set([path.join('/b', 'npm.cmd')]);
    const tried: string[] = [];
    const found = resolveWindowsExecutable('npm', '/w', env, (f) => {
      tried.push(f);
      return existing.has(f);
    });
    expect(found).toBe(path.join('/b', 'npm.cmd'));
    expect(tried.slice(0, 3)).toEqual([
      path.join('/a', 'npm'),
      path.join('/a', 'npm.exe'),
      path.join('/a', 'npm.cmd'),
    ]);
  });

  it('prefers .exe over .cmd', () => {
    const existing = new Set([path.join('/a', 'tool.exe'), path.join('/a', 'tool.cmd')]);
    expect(resolveWindowsExecutable('tool', '/w', env, (f) => existing.has(f))).toBe(
      path.join('/a', 'tool.exe'),
    );
  });

  it('returns undefined when nothing exists', () => {
    expect(resolveWindowsExecutable('x', '/w', env, () => false)).toBeUndefined();
  });

  it('resolves relative paths against cwd', () => {
    const existing = new Set([path.join('/w', 'scripts/run.cmd')]);
    expect(resolveWindowsExecutable('scripts/run', '/w', env, (f) => existing.has(f))).toBe(
      'scripts/run.cmd',
    );
  });
});

describe('formatting', () => {
  it('quotes parts with whitespace', () => {
    expect(formatCommand(['grep', 'hello world', ''])).toBe('grep "hello world" ""');
  });

  it('describes a failure including the files-kept notice (observability)', () => {
    const text = describePostCmdFailure('post-install', {
      ok: false,
      exitCode: 3,
      index: 1,
      total: 2,
      command: ['node', 'v.js'],
      reason: 'exited with code 3',
    });
    expect(text).toBe(
      'Error: installed files were kept, but post-install command 1/2 failed (exit 3): node v.js - exited with code 3',
    );
  });
});
