import path from 'node:path';
/* eslint-disable @typescript-eslint/no-empty-function */

import { actionList } from '../../../app/package/action-list';
import { FiledistConfig, ManagedFileMetadata } from '../../../shared/types';
import { printUsage } from '../usage';

import { runList } from './list';

jest.mock('../usage', () => ({ printUsage: jest.fn() }));
jest.mock('../../../app/package/action-list', () => ({
  actionList: jest.fn(),
}));

const mockPrintUsage = printUsage as jest.MockedFunction<typeof printUsage>;
const mockActionList = actionList as jest.MockedFunction<typeof actionList>;

const CONFIG: FiledistConfig = {
  sets: [{ package: 'my-pkg@1.0.0', output: { path: './out', gitignore: false } }],
};

const SAMPLE_FILES: ManagedFileMetadata[] = [
  {
    path: 'docs/guide.md',
    packageName: 'my-pkg',
    packageVersion: '1.0.0',
    kind: 'file',
    checksum: 'abc123',
    mutable: false,
  },
  {
    path: 'docs/api.md',
    packageName: 'my-pkg',
    packageVersion: '1.0.0',
    kind: 'file',
    checksum: 'abc123',
    mutable: false,
  },
];

beforeEach(() => {
  jest.clearAllMocks();
  delete process.exitCode;
  mockActionList.mockReturnValue([]);
});

afterEach(() => {
  delete process.exitCode;
});

describe('runList — --help', () => {
  it('prints usage and returns without calling actionList', async () => {
    await runList(CONFIG, ['--help'], '/cwd', path.join('/cwd', '.filedist.lock'));
    expect(mockPrintUsage).toHaveBeenCalledWith('list');
    expect(mockActionList).not.toHaveBeenCalled();
  });
});

describe('runList — file listing', () => {
  it('logs each managed file with path and package@version', async () => {
    mockActionList.mockReturnValue(SAMPLE_FILES);
    const logs: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.join(' '));
    });
    await runList(CONFIG, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    spy.mockRestore();
    expect(logs).toContain('docs/guide.md  my-pkg@1.0.0');
    expect(logs).toContain('docs/api.md  my-pkg@1.0.0');
  });

  it('logs "No managed files found." when result is empty', async () => {
    mockActionList.mockReturnValue([]);
    const logs: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      logs.push(args.join(' '));
    });
    await runList(CONFIG, ['--verbose'], '/cwd', path.join('/cwd', '.filedist.lock'));
    spy.mockRestore();
    expect(logs).toContain('No managed files found');
  });
});

describe('runList — exit code', () => {
  it('does not set exitCode on success (even with files)', async () => {
    mockActionList.mockReturnValue(SAMPLE_FILES);
    const spy = jest.spyOn(console, 'log').mockImplementation(() => {});
    await runList(CONFIG, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    spy.mockRestore();
    expect(process.exitCode).toBeUndefined();
  });

  it('does not set exitCode on success with empty result', async () => {
    mockActionList.mockReturnValue([]);
    await runList(CONFIG, [], '/cwd', path.join('/cwd', '.filedist.lock'));
    expect(process.exitCode).toBeUndefined();
  });
});

describe('runList — error handling', () => {
  it('propagates error when actionList throws', async () => {
    mockActionList.mockImplementation(() => {
      throw new Error('list failed');
    });
    await expect(runList(CONFIG, [], '/cwd', path.join('/cwd', '.filedist.lock'))).rejects.toThrow(
      'list failed',
    );
  });

  it('propagates error message when actionList throws', async () => {
    mockActionList.mockImplementation(() => {
      throw new Error('something went wrong');
    });
    await expect(runList(CONFIG, [], '/cwd', path.join('/cwd', '.filedist.lock'))).rejects.toThrow(
      'something went wrong',
    );
  });
});
