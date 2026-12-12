import path from 'node:path';
/* eslint-disable @typescript-eslint/no-empty-function */
/* eslint-disable unicorn/no-null */

import { actionInstall } from '../../../app/package/action-install';
import { FiledistConfig, ProgressEvent } from '../../../shared/types';
import { printUsage } from '../usage';

import { runInstall } from './install';

jest.mock('../usage', () => ({ printUsage: jest.fn() }));
jest.mock('node:child_process', () => ({
  ...jest.requireActual('node:child_process'),
  spawnSync: jest.fn().mockReturnValue({
    status: 0,
    stdout: Buffer.from(''),
    stderr: Buffer.from(''),
    // eslint-disable-next-line no-undefined
    error: undefined,
  }),
}));

// eslint-disable-next-line import/no-commonjs, @typescript-eslint/no-require-imports
const { spawnSync: mockSpawnSync } = require('node:child_process') as {
  spawnSync: jest.MockedFunction<typeof import('node:child_process').spawnSync>;
};

const mockPrintUsage = printUsage as jest.MockedFunction<typeof printUsage>;

jest.mock('../../../app/package/action-install', () => ({
  actionInstall: jest.fn(),
}));
const mockActionInstall = actionInstall as jest.MockedFunction<typeof actionInstall>;

const DEFAULT_RESULT = { added: 1, modified: 0, deleted: 0, skipped: 0 };

const CONFIG_WITH_SETS: FiledistConfig = {
  sets: [
    {
      package: 'config-pkg@1.0.0',
      output: { path: './config-out', force: false, gitignore: true },
      selector: {},
    },
  ],
};

beforeEach(() => {
  jest.clearAllMocks();
  delete process.exitCode;
  mockActionInstall.mockResolvedValue(DEFAULT_RESULT);
  mockSpawnSync.mockReturnValue({
    pid: 0,
    output: [],
    // eslint-disable-next-line no-undefined
    error: undefined,
    status: 0,
    signal: null,
    stdout: Buffer.from(''),
    stderr: Buffer.from(''),
  });
});

afterEach(() => {
  delete process.exitCode;
});

describe('runInstall — source selection', () => {
  it('uses CLI --packages entries when provided, ignoring config sets', async () => {
    await runInstall(
      CONFIG_WITH_SETS,
      ['--packages', 'cli-pkg@2.0.0', '--output', './cli-out', '--gitignore=false'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries).toHaveLength(1);
    expect(entries[0].package).toBe('cli-pkg@2.0.0');
    expect(entries[0].output!.path).toBe('./cli-out');
  });

  it('uses config sets when --packages is not provided', async () => {
    await runInstall(CONFIG_WITH_SETS, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries).toHaveLength(1);
    expect(entries[0].package).toBe('config-pkg@1.0.0');
  });

  it('throws when no --packages and config is null', async () => {
    await expect(runInstall(null, [], '/cwd', path.join('/cwd', '.filedist.lock'))).rejects.toThrow(
      'No packages specified',
    );
    expect(mockActionInstall).not.toHaveBeenCalled();
  });

  it('throws when no --packages and config has empty sets', async () => {
    await expect(
      runInstall({ sets: [] }, [], '/cwd', path.join('/cwd', '.filedist.lock')),
    ).rejects.toThrow('No packages specified');
    expect(mockActionInstall).not.toHaveBeenCalled();
  });

  it('passes multiple config sets when defined', async () => {
    const multiConfig: FiledistConfig = {
      sets: [
        { package: 'pkg-a@1.0.0', output: { path: './a' } },
        { package: 'pkg-b@2.0.0', output: { path: './b' } },
      ],
    };
    await runInstall(multiConfig, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries).toHaveLength(2);
    expect(entries[0].package).toBe('pkg-a@1.0.0');
    expect(entries[1].package).toBe('pkg-b@2.0.0');
  });
});

describe('runInstall — CLI overrides applied to config entries', () => {
  it('overrides output path with --output', async () => {
    await runInstall(
      CONFIG_WITH_SETS,
      ['--output', './override-out'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.path).toBe('./override-out');
  });

  it('overrides force with --force', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--force'], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.force).toBe(true);
  });

  it('overrides dryRun with --dry-run', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--dry-run'], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.dryRun).toBe(true);
  });

  it('overrides gitignore with --gitignore=false', async () => {
    // Config entry has gitignore: true — CLI flag should override to false
    await runInstall(
      CONFIG_WITH_SETS,
      ['--gitignore=false'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.gitignore).toBe(false);
  });

  it('overrides mutable with --mutable', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--mutable'], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.mutable).toBe(true);
  });

  it('overrides noSync with --nosync', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--nosync'], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.noSync).toBe(true);
  });

  it('overrides silent with --silent', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--silent'], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].silent).toBe(true);
  });

  it('preserves config entry values when no overriding CLI flag given', async () => {
    await runInstall(CONFIG_WITH_SETS, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.path).toBe('./config-out');
    expect(entries[0].output!.force).toBe(false);
    expect(entries[0].output!.gitignore).toBe(true);
  });

  it('applies CLI overrides to all config entries', async () => {
    const multiConfig: FiledistConfig = {
      sets: [
        { package: 'pkg-a@1.0.0', output: { path: './a' } },
        { package: 'pkg-b@2.0.0', output: { path: './b' } },
      ],
    };
    await runInstall(
      multiConfig,
      ['--dry-run', '--silent'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.dryRun).toBe(true);
    expect(entries[0].silent).toBe(true);
    expect(entries[1].output!.dryRun).toBe(true);
    expect(entries[1].silent).toBe(true);
  });
});

describe('runInstall — CLI --packages does not apply applyArgvOverrides redundantly', () => {
  it('embeds CLI flags directly in entries built from --packages', async () => {
    // When --packages is used, flags are already baked in by buildEntriesFromArgv
    await runInstall(
      null,
      ['--packages', 'cli-pkg', '--force', '--dry-run', '--silent', '--gitignore=false'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries[0].output!.force).toBe(true);
    expect(entries[0].output!.dryRun).toBe(true);
    expect(entries[0].output!.gitignore).toBe(false);
    expect(entries[0].silent).toBe(true);
  });
});

describe('runInstall — preset filtering', () => {
  const configWithPresets: FiledistConfig = {
    sets: [
      {
        package: 'pkg-docs@1.0.0',
        output: { path: '.' },
        selector: { presets: ['docs'] },
      },
      {
        package: 'pkg-api@1.0.0',
        output: { path: '.' },
        selector: { presets: ['api'] },
      },
    ],
  };

  it('passes all config entries when no presets specified', async () => {
    await runInstall(configWithPresets, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries).toHaveLength(2);
  });

  it('filters config entries to matching preset', async () => {
    await runInstall(
      configWithPresets,
      ['--presets', 'docs'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    const { entries } = mockActionInstall.mock.calls[0][0];
    expect(entries).toHaveLength(1);
    expect(entries[0].package).toBe('pkg-docs@1.0.0');
  });

  it('does not call actionInstall when no entries match preset', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await runInstall(
      configWithPresets,
      ['--presets', 'nonexistent'],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    spy.mockRestore();
    expect(mockActionInstall).not.toHaveBeenCalled();
  });
});

describe('runInstall — error handling', () => {
  it('throws on invalid argv and skips actionInstall', async () => {
    await expect(
      runInstall(
        CONFIG_WITH_SETS,
        ['--force', '--mutable'],
        '/cwd',
        path.join('/cwd', '.filedist.lock'),
      ),
    ).rejects.toThrow('--force and --mutable are mutually exclusive');
    expect(mockActionInstall).not.toHaveBeenCalled();
  });

  it('propagates error when actionInstall throws', async () => {
    mockActionInstall.mockRejectedValue(new Error('extract failed'));
    await expect(
      runInstall(CONFIG_WITH_SETS, [], '/cwd', path.join('/cwd', '.filedist.lock')),
    ).rejects.toThrow('extract failed');
  });
});

describe('runInstall — --help', () => {
  it('prints usage and returns without calling actionInstall', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--help'], '/cwd', path.join('/cwd', '.filedist.lock'));
    expect(mockPrintUsage).toHaveBeenCalledWith('install');
    expect(mockActionInstall).not.toHaveBeenCalled();
  });
});

describe('runInstall — summary output', () => {
  it('prints correct summary line after successful extract', async () => {
    mockActionInstall.mockResolvedValue({
      added: 3,
      modified: 1,
      deleted: 2,
      skipped: 4,
    });
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await runInstall(CONFIG_WITH_SETS, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    expect(spy).toHaveBeenCalledWith(
      expect.stringMatching(
        /^Install complete: 3 added, 1 modified, 2 deleted, 4 skipped \(took \d+\.\ds\)\.$/,
      ),
    );
    spy.mockRestore();
  });

  it('passes cwd and config through to actionInstall', async () => {
    await runInstall(CONFIG_WITH_SETS, [], '/my/cwd', path.join('/my/cwd', '.filedist.lock'));
    const callArg = mockActionInstall.mock.calls[0][0];
    expect(callArg.cwd).toBe('/my/cwd');
  });
});

describe('runInstall — onProgress handler', () => {
  // Helper: capture onProgress, call it with a fake event, check console output
  const runWithEvent = async (event: ProgressEvent, silent = false): Promise<string[]> => {
    let capturedOnProgress: ((e: ProgressEvent) => void) | undefined;
    mockActionInstall.mockImplementation(async ({ onProgress }) => {
      capturedOnProgress = onProgress;
      return DEFAULT_RESULT;
    });

    const config: FiledistConfig = {
      sets: [{ package: 'pkg@1.0.0', output: { path: '.' }, silent }],
    };
    const logs: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.join(' '));
    });

    await runInstall(config, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    capturedOnProgress!(event);
    spy.mockRestore();
    return logs;
  };

  it('logs file-added event with + prefix', async () => {
    const logs = await runWithEvent({
      type: 'file-added',
      packageName: 'pkg',
      file: 'docs/a.md',
      managed: true,
      gitignore: true,
    });
    expect(logs.includes('  + docs/a.md (M,I)')).toBe(true);
  });

  it('logs file-modified event with ~ prefix', async () => {
    const logs = await runWithEvent({
      type: 'file-modified',
      packageName: 'pkg',
      file: 'docs/b.md',
      managed: false,
      gitignore: true,
    });
    expect(logs.includes('  ~ docs/b.md (U,I)')).toBe(true);
  });

  it('logs file-deleted event with - prefix', async () => {
    const logs = await runWithEvent({
      type: 'file-deleted',
      packageName: 'pkg',
      file: 'docs/c.md',
      managed: true,
      gitignore: false,
    });
    expect(logs.includes('  - docs/c.md (M,G)')).toBe(true);
  });

  it('mixed silent entries print non-silent file lines (regression)', async () => {
    let capturedOnProgress: ((e: ProgressEvent) => void) | undefined;
    mockActionInstall.mockImplementation(async ({ onProgress }) => {
      capturedOnProgress = onProgress;
      return DEFAULT_RESULT;
    });
    const logs: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.join(' '));
    });

    await runInstall(
      {
        sets: [
          { package: 'a@1.0.0', output: { path: '.' }, silent: true },
          { package: 'b@1.0.0', output: { path: '.' }, silent: false },
        ],
      },
      [],
      '/cwd',
      path.join('/cwd', '.filedist.lock'),
    );
    capturedOnProgress!({
      type: 'file-added',
      packageName: 'b',
      file: 'b.md',
      managed: true,
      gitignore: true,
    });
    spy.mockRestore();
    expect(logs).toContain('  + b.md (M,I)');
  });

  it('prints fetch lines and hides them when every entry is silent (edge case)', async () => {
    const fetchStart: ProgressEvent = {
      type: 'source-fetch-start',
      source: 'pkg@1.0.0',
      phase: 'fetch',
      index: 1,
      total: 1,
    };
    expect(await runWithEvent(fetchStart)).toContain('[1/1] Fetching pkg@1.0.0…');
    expect(await runWithEvent(fetchStart, true)).not.toContain('[1/1] Fetching pkg@1.0.0…');
  });

  it('suppresses progress output when entry is silent', async () => {
    const logs = await runWithEvent(
      {
        type: 'file-added',
        packageName: 'pkg',
        file: 'x.md',
        managed: true,
        gitignore: true,
      },
      true,
    );
    // Only the summary line should appear, not a progress line
    expect(logs.every((l) => !l.startsWith('  +'))).toBe(true);
  });

  it('ignores file-skipped events (no log)', async () => {
    const logs = await runWithEvent({
      type: 'file-skipped',
      packageName: 'pkg',
      file: 'docs/d.md',
      managed: true,
      gitignore: true,
    });
    expect(logs.every((l) => !l.includes('docs/d.md'))).toBe(true);
  });

  it('renders managed and tracked suffix when gitignore is false', async () => {
    const logs = await runWithEvent({
      type: 'file-added',
      packageName: 'pkg',
      file: 'docs/e.md',
      managed: true,
      gitignore: false,
    });
    expect(logs.includes('  + docs/e.md (M,G)')).toBe(true);
    expect(logs.every((l) => !l.includes('docs/e.md (M,I)'))).toBe(true);
  });

  it('renders unmanaged and gitignored suffix when only gitignore is true', async () => {
    const logs = await runWithEvent({
      type: 'file-added',
      packageName: 'pkg',
      file: 'docs/f.md',
      managed: false,
      gitignore: true,
    });
    expect(logs.includes('  + docs/f.md (U,I)')).toBe(true);
  });

  it('renders unmanaged and tracked suffix when neither flag is true', async () => {
    const logs = await runWithEvent({
      type: 'file-added',
      packageName: 'pkg',
      file: 'docs/g.md',
      managed: false,
      gitignore: false,
    });
    expect(logs.includes('  + docs/g.md (U,G)')).toBe(true);
  });
});

describe('runInstall — post commands', () => {
  const lock = path.join('/cwd', '.filedist.lock');
  const configWithCmds: FiledistConfig = {
    sets: [{ package: 'pkg@1.0.0', output: { path: '.' } }],
    postInstallCmd: [
      ['cat', 'myfile.txt'],
      ['node', 'scripts/verify.js'],
    ],
  };

  let logSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;
  beforeEach(() => {
    logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    logSpy.mockRestore();
    errorSpy.mockRestore();
  });

  it('runs every postInstallCmd in order exactly as written, with inherited stdio (acceptance)', async () => {
    const code = await runInstall(configWithCmds, ['--silent'], '/cwd', lock);
    expect(code).toBe(0);
    expect(mockSpawnSync.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([
      ['cat', ['myfile.txt'], { cwd: '/cwd', stdio: 'inherit' }],
      ['node', ['scripts/verify.js'], { cwd: '/cwd', stdio: 'inherit' }],
    ]);
  });

  it('prints the summary before the post commands and names each one (observability)', async () => {
    await runInstall(configWithCmds, [], '/cwd', lock);
    const lines = logSpy.mock.calls.map((c) => String(c[0]));
    const summary = lines.findIndex((l) => l.startsWith('Install complete'));
    const first = lines.indexOf('[post-install 1/2] running: cat myfile.txt');
    const second = lines.indexOf('[post-install 2/2] running: node scripts/verify.js');
    expect(summary).toBeGreaterThanOrEqual(0);
    expect(first).toBeGreaterThan(summary);
    expect(second).toBeGreaterThan(first);
  });

  it('stops at the first failing command and returns its exit code (integration)', async () => {
    mockSpawnSync.mockReturnValueOnce({ status: 3, signal: null } as never);
    const code = await runInstall(configWithCmds, [], '/cwd', lock);
    expect(code).toBe(3);
    expect(mockSpawnSync).toHaveBeenCalledTimes(1);
  });

  it('says files were kept and writes the failure to stderr (observability)', async () => {
    mockSpawnSync.mockReturnValueOnce({ status: 3, signal: null } as never);
    await runInstall(configWithCmds, [], '/cwd', lock);
    const message = errorSpy.mock.calls.map((c) => String(c[0])).join('\n');
    expect(message).toContain('installed files were kept');
    expect(message).toContain('post-install command 1/2 failed (exit 3): cat myfile.txt');
  });

  it('returns 127 when the executable is not found (adversarial/invalid)', async () => {
    mockSpawnSync.mockReturnValueOnce({
      status: null,
      signal: null,
      error: Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' }),
    } as never);
    expect(await runInstall(configWithCmds, [], '/cwd', lock)).toBe(127);
  });

  it('runs yml commands first, then unsaved --post-cmd commands, without duplicates (edge case)', async () => {
    await runInstall(
      configWithCmds,
      ['--post-cmd', 'cat myfile.txt', '--post-cmd', 'echo done'],
      '/cwd',
      lock,
    );
    expect(mockSpawnSync.mock.calls.map((c) => c[0])).toEqual(['cat', 'node', 'echo']);
  });

  it('--post-update-cmd does not run on install (edge case)', async () => {
    await runInstall(CONFIG_WITH_SETS, ['--post-update-cmd', 'echo update'], '/cwd', lock);
    expect(mockSpawnSync).not.toHaveBeenCalled();
  });

  it('does not run post commands when --dry-run (side-effect/isolation)', async () => {
    await runInstall(configWithCmds, ['--dry-run'], '/cwd', lock);
    expect(mockSpawnSync).not.toHaveBeenCalled();
  });

  it('does not run post commands when the install itself fails (integration)', async () => {
    mockActionInstall.mockRejectedValueOnce(new Error('install failed'));
    await expect(runInstall(configWithCmds, [], '/cwd', lock)).rejects.toThrow('install failed');
    expect(mockSpawnSync).not.toHaveBeenCalled();
  });

  it('does nothing extra when no post command is configured', async () => {
    expect(await runInstall(CONFIG_WITH_SETS, [], '/cwd', lock)).toBe(0);
    expect(mockSpawnSync).not.toHaveBeenCalled();
  });
});
