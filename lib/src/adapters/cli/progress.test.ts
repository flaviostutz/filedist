import { ProgressEvent } from '../../shared/types';

import {
  createProgressPrinter,
  formatLocalDiffEnd,
  formatLocalDiffStart,
  formatSourceFetchEnd,
  formatSourceFetchStart,
} from './progress';

const base = { source: 'git:github.com/org/big-repo@main', index: 1, total: 2 } as const;

const run = (
  options: { verbose?: boolean; silent?: boolean },
  events: ProgressEvent[],
): { out: string[]; err: string[] } => {
  const out: string[] = [];
  const err: string[] = [];
  const logSpy = jest.spyOn(console, 'log').mockImplementation((m: string) => void out.push(m));
  const errSpy = jest.spyOn(console, 'error').mockImplementation((m: string) => void err.push(m));
  try {
    const print = createProgressPrinter(options);
    for (const event of events) print(event);
  } finally {
    logSpy.mockRestore();
    errSpy.mockRestore();
  }
  return { out, err };
};

const typical: ProgressEvent[] = [
  { type: 'source-fetch-start', ...base, phase: 'fetch' },
  {
    type: 'source-fetch-end',
    ...base,
    phase: 'fetch',
    status: 'ok',
    revision: 'a1b2c3d4e5f6',
    elapsedMs: 38_200,
  },
  { type: 'source-fetch-start', ...base, phase: 'files' },
  { type: 'source-fetch-end', ...base, phase: 'files', status: 'ok', elapsedMs: 12_400 },
  { type: 'source-fetch-start', source: 'npm:@org/pkg', index: 2, total: 2, phase: 'fetch' },
  {
    type: 'source-fetch-end',
    source: 'npm:@org/pkg',
    index: 2,
    total: 2,
    phase: 'fetch',
    status: 'ok',
    revision: '1.4.0',
    elapsedMs: 1100,
  },
  { type: 'file-added', packageName: 'p', file: 'docs/readme.md', managed: true, gitignore: false },
];

describe('createProgressPrinter — default output', () => {
  it('default output matches confirmed example (acceptance)', () => {
    const { out, err } = run({}, typical);
    expect(out).toEqual([
      '[1/2] Fetching git:github.com/org/big-repo@main…',
      '[1/2] Fetched git:github.com/org/big-repo@main @ a1b2c3d4e5f6 (38.2s)',
      '[1/2] Downloading files from git:github.com/org/big-repo@main…',
      '[1/2] Downloaded files from git:github.com/org/big-repo@main (12.4s)',
      '[2/2] Fetching npm:@org/pkg…',
      '[2/2] Fetched npm:@org/pkg @ 1.4.0 (1.1s)',
      '  + docs/readme.md (M,G)',
    ]);
    expect(err).toEqual([]);
  });

  it('second clone matches confirmed example (acceptance)', () => {
    expect(
      formatSourceFetchStart({
        type: 'source-fetch-start',
        source: 'git:github.com/org/big-repo@main',
        phase: 'fetch',
        index: 3,
        total: 4,
        additional: true,
      }),
    ).toBe('[3/4] Fetching git:github.com/org/big-repo@main (additional files)…');
  });

  it('failed line matches confirmed example and goes to stderr (acceptance)', () => {
    const failed: ProgressEvent = {
      type: 'source-fetch-end',
      source: 'git:github.com/org/missing',
      phase: 'fetch',
      index: 2,
      total: 2,
      status: 'failed',
      elapsedMs: 3100,
    };
    expect(formatSourceFetchEnd(failed)).toBe('[2/2] Failed git:github.com/org/missing (3.1s)');
    const { out, err } = run({}, [failed]);
    expect(out).toEqual([]);
    expect(err).toEqual(['[2/2] Failed git:github.com/org/missing (3.1s)']);
  });

  it('shows modified and deleted file lines (happy flow)', () => {
    const file = { packageName: 'p', file: 'a.md', managed: false, gitignore: true } as const;
    const { out } = run({}, [
      { type: 'file-modified', ...file },
      { type: 'file-deleted', ...file },
      { type: 'file-skipped', ...file },
    ]);
    expect(out).toEqual(['  ~ a.md (U,I)', '  - a.md (U,I)']);
  });
});

describe('createProgressPrinter — silent', () => {
  it('silent hides fetch and file lines but keeps failures (edge case)', () => {
    const failed: ProgressEvent = {
      type: 'source-fetch-end',
      ...base,
      phase: 'fetch',
      status: 'failed',
      elapsedMs: 100,
    };
    const { out, err } = run({ silent: true }, [...typical, failed]);
    expect(out).toEqual([]);
    expect(err).toEqual(['[1/2] Failed git:github.com/org/big-repo@main (0.1s)']);
  });

  it('error logs reach stderr even when silent (observability)', () => {
    const { out, err } = run({ silent: true }, [
      { type: 'log', level: 'error', scope: '', message: 'fatal: not found\n' },
    ]);
    expect(out).toEqual([]);
    expect(err).toEqual(['fatal: not found']);
  });
});

describe('createProgressPrinter — verbose', () => {
  it('error-level log reaches stderr without --verbose (observability)', () => {
    const { out, err } = run({}, [
      { type: 'log', level: 'error', scope: 'symlinks', message: 'Failed to create symlink' },
    ]);
    expect(out).toEqual([]);
    expect(err).toEqual(['Failed to create symlink']);
  });

  it('debug log hidden by default and printed with --verbose (regression)', () => {
    const log: ProgressEvent = {
      type: 'log',
      level: 'debug',
      scope: 'execute',
      message: 'adding file a.md',
    };
    expect(run({}, [log]).out).toEqual([]);
    // text is identical to the previous "[verbose] scope: message" format
    expect(run({ verbose: true }, [log]).out).toEqual(['[verbose] execute: adding file a.md']);
  });

  it('debug log without scope has no scope prefix (regression)', () => {
    const log: ProgressEvent = {
      type: 'log',
      level: 'debug',
      scope: '',
      message: 'Running command: git status',
    };
    expect(run({ verbose: true }, [log]).out).toEqual(['[verbose] Running command: git status']);
  });

  it('cached source silent by default, printed in verbose (edge case)', () => {
    const cached: ProgressEvent = {
      type: 'source-fetch-end',
      source: 'npm:@org/pkg',
      phase: 'fetch',
      index: 2,
      total: 3,
      status: 'cached',
      revision: '1.4.0',
      elapsedMs: 3,
    };
    expect(run({}, [cached]).out).toEqual([]);
    expect(run({ verbose: true }, [cached]).out).toEqual([
      '[2/3] Using npm:@org/pkg @ 1.4.0 (cached)',
    ]);
    expect(run({ verbose: true, silent: true }, [cached]).out).toEqual([]);
  });
});

describe('createProgressPrinter — local diff', () => {
  const diffEvents: ProgressEvent[] = [
    { type: 'local-diff-start', files: 12 },
    { type: 'local-diff-end', elapsedMs: 100 },
  ];

  it('prints start and end lines in default mode (acceptance)', () => {
    const { out, err } = run({}, diffEvents);
    expect(out).toEqual(['Comparing 12 files with local disk…', 'Compared with local disk (0.1s)']);
    expect(err).toEqual([]);
  });

  it('silent hides the diff lines (edge case)', () => {
    expect(run({ silent: true }, diffEvents).out).toEqual([]);
  });

  it('uses singular and zero wording correctly (edge case)', () => {
    expect(formatLocalDiffStart({ type: 'local-diff-start', files: 1 })).toBe(
      'Comparing 1 file with local disk…',
    );
    expect(formatLocalDiffStart({ type: 'local-diff-start', files: 0 })).toBe(
      'Comparing 0 files with local disk…',
    );
    expect(formatLocalDiffEnd({ type: 'local-diff-end', elapsedMs: 38_200 })).toBe(
      'Compared with local disk (38.2s)',
    );
  });

  it('prints only the start line when the diff never ends (adversarial/invalid)', () => {
    expect(run({}, [diffEvents[0]]).out).toEqual(['Comparing 12 files with local disk…']);
  });
});
