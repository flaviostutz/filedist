/* eslint-disable @typescript-eslint/no-empty-function */
/* eslint-disable unicorn/no-null */

import path from 'node:path';

import { actionInit } from '../../../app/package/action-init';
import { printUsage } from '../usage';

import { runInit } from './init';

jest.mock('../usage', () => ({ printUsage: jest.fn() }));
jest.mock('../../../app/package/action-init', () => ({
  actionInit: jest.fn(),
}));

const mockPrintUsage = printUsage as jest.MockedFunction<typeof printUsage>;
const mockActionInit = actionInit as jest.MockedFunction<typeof actionInit>;

beforeEach(() => {
  jest.clearAllMocks();
  delete process.exitCode;
  mockActionInit.mockResolvedValue();
});

afterEach(() => {
  delete process.exitCode;
});

describe('runInit — --help', () => {
  it('prints usage and returns without calling actionInit', async () => {
    await runInit(null, ['--help'], '/cwd');
    expect(mockPrintUsage).toHaveBeenCalledWith('init');
    expect(mockActionInit).not.toHaveBeenCalled();
  });
});

describe('runInit — output directory resolution', () => {
  it('uses resolved --output path as outputDir', async () => {
    await runInit(null, ['--output', 'my-pkg'], '/cwd');
    const expectedDir = path.resolve('/cwd', 'my-pkg');
    expect(mockActionInit).toHaveBeenCalledWith(
      expectedDir,
      expect.any(Function),
      expect.any(Object),
    );
  });

  it('defaults to cwd when --output is not given', async () => {
    await runInit(null, [], '/cwd');
    expect(mockActionInit).toHaveBeenCalledWith('/cwd', expect.any(Function), expect.any(Object));
  });

  it('resolves absolute --output path without prepending cwd', async () => {
    await runInit(null, ['--output', '/absolute/path'], '/cwd');
    expect(mockActionInit).toHaveBeenCalledWith(
      '/absolute/path',
      expect.any(Function),
      expect.any(Object),
    );
  });
});

describe('runInit — verbose flag', () => {
  const logEvent = { type: 'log', level: 'debug', scope: 'init', message: 'step' } as const;

  const printedWith = async (argv: string[]): Promise<boolean> => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await runInit(null, argv, '/cwd');
    mockActionInit.mock.calls[0][1]?.(logEvent);
    const printed = spy.mock.calls.some((c) => c[0] === '[verbose] init: step');
    spy.mockRestore();
    return printed;
  };

  it('prints debug logs when --verbose flag given (observability)', async () => {
    expect(await printedWith(['--verbose'])).toBe(true);
  });

  it('prints debug logs when -v flag given (observability)', async () => {
    expect(await printedWith(['-v'])).toBe(true);
  });

  it('hides debug logs when no verbose flag (observability)', async () => {
    expect(await printedWith([])).toBe(false);
  });
});

describe('runInit — --files and --packages forwarding', () => {
  it('forwards --files to initConfig.files', async () => {
    await runInit(null, ['--files', 'docs/**,data/**'], '/cwd');
    expect(mockActionInit).toHaveBeenCalledWith(
      '/cwd',
      expect.any(Function),
      expect.objectContaining({ files: ['docs/**', 'data/**'] }),
    );
  });
});

describe('runInit — success output', () => {
  it('logs success message after actionInit completes', async () => {
    const logs: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.join(' '));
    });
    await runInit(null, [], '/cwd');
    spy.mockRestore();
    expect(logs.some((l) => l.includes('Init complete'))).toBe(true);
  });

  it('does not set exitCode on success', async () => {
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await runInit(null, [], '/cwd');
    spy.mockRestore();
    expect(process.exitCode).toBeUndefined();
  });
});

describe('runInit — error handling', () => {
  it('propagates error when actionInit throws', async () => {
    mockActionInit.mockRejectedValue(new Error('init failed'));
    await expect(runInit(null, [], '/cwd')).rejects.toThrow('init failed');
  });

  it('propagates error message when actionInit throws', async () => {
    mockActionInit.mockRejectedValue(new Error('target already has package.json'));
    await expect(runInit(null, [], '/cwd')).rejects.toThrow('target already has package.json');
  });
});
