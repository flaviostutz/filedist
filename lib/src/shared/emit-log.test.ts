/* eslint-disable no-undefined */
import { emitLog, formatDuration, redactUrl } from './emit-log';
import { ProgressEvent } from './types';

describe('redactUrl', () => {
  it('URL with token never appears in output (security)', () => {
    expect(redactUrl('cloning https://user:s3cret@github.com/org/repo.git now')).toBe(
      'cloning https://github.com/org/repo.git now',
    );
    expect(redactUrl('https://ghp_abc123@github.com/org/repo')).toBe('https://github.com/org/repo');
  });

  it('leaves scp-like addresses and plain urls untouched (edge case)', () => {
    expect(redactUrl('git@github.com:org/repo.git')).toBe('git@github.com:org/repo.git');
    expect(redactUrl('file:///tmp/repo and https://github.com/org/repo')).toBe(
      'file:///tmp/repo and https://github.com/org/repo',
    );
  });
});

describe('emitLog', () => {
  it('emits a debug log event with redacted message (happy flow)', () => {
    const events: ProgressEvent[] = [];
    emitLog((e) => events.push(e), 'source', 'cloning https://u:p@host/r');
    expect(events).toEqual([
      { type: 'log', level: 'debug', scope: 'source', message: 'cloning https://host/r' },
    ]);
  });

  it('supports the error level (observability)', () => {
    const events: ProgressEvent[] = [];
    emitLog((e) => events.push(e), '', 'boom', 'error');
    expect(events[0]).toMatchObject({ type: 'log', level: 'error', scope: '', message: 'boom' });
  });

  it('is a no-op without a listener (side-effect/isolation)', () => {
    expect(() => emitLog(undefined, 'x', 'y')).not.toThrow();
  });
});

describe('formatDuration', () => {
  it('sub-second duration renders as 0.4s (edge case)', () => {
    expect(formatDuration(400)).toBe('0.4s');
    expect(formatDuration(38_200)).toBe('38.2s');
    expect(formatDuration(-5)).toBe('0.0s');
  });
});
