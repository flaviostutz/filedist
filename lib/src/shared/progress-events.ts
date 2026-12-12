/**
 * Event emitted by extract/check/purge for UI progress reporting.
 */
export type FileProgressEvent = {
  type: 'file-added' | 'file-modified' | 'file-deleted' | 'file-skipped';
  packageName: string;
  file: string;
  managed: boolean;
  gitignore: boolean;
};

/**
 * Common fields of the events emitted while a package source is being fetched
 * (git clone, git file download, npm install).
 */
type SourceFetchEventBase = {
  /** Source as written by the user (credentials redacted), e.g. `git:github.com/org/repo@main`. */
  source: string;
  /** `fetch` = clone or install; `files` = download of the files matched by the sparse patterns. */
  phase: 'fetch' | 'files';
  /** 1-based position of this source among the sources fetched in this run. */
  index: number;
  /** Number of sources expected in this run; grows when nested configs add sources. */
  total: number;
  /** True when the same source was already fetched with a different set of patterns. */
  additional?: boolean;
};

export type SourceFetchStartEvent = SourceFetchEventBase & { type: 'source-fetch-start' };

export type SourceFetchEndEvent = SourceFetchEventBase & {
  type: 'source-fetch-end';
  /** `cached` = nothing was fetched because a satisfying version is already installed. */
  status: 'ok' | 'failed' | 'cached';
  /** Resolved git revision or npm version, when known. */
  revision?: string;
  elapsedMs: number;
};

/** Emitted when the desired files start being compared against the local disk. */
export type LocalDiffStartEvent = {
  type: 'local-diff-start';
  /** Number of desired files being compared. */
  files: number;
};

/** Emitted when the comparison against the local disk finished successfully. */
export type LocalDiffEndEvent = {
  type: 'local-diff-end';
  elapsedMs: number;
};

/**
 * Diagnostic message. `debug` messages are meant for `--verbose` output only;
 * `error` messages (e.g. stderr of a failed command) must always reach the user.
 */
export type LogEvent = {
  type: 'log';
  level: 'debug' | 'error';
  /** Emitting component, e.g. `execute`. May be empty. */
  scope: string;
  message: string;
};

export type ProgressEvent =
  | { type: 'package-start'; packageName: string; packageVersion: string }
  | { type: 'package-end'; packageName: string; packageVersion: string }
  | SourceFetchStartEvent
  | SourceFetchEndEvent
  | LocalDiffStartEvent
  | LocalDiffEndEvent
  | LogEvent
  | FileProgressEvent;
