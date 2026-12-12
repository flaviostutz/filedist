/* eslint-disable no-console */
import { formatDuration } from '../../shared/emit-log';
import {
  FileProgressEvent,
  LocalDiffEndEvent,
  LocalDiffStartEvent,
  LogEvent,
  ProgressEvent,
  SourceFetchEndEvent,
  SourceFetchStartEvent,
} from '../../shared/types';

/**
 * Render per-file progress labels with explicit managed and gitignore state.
 */
export function formatProgressFile(event: FileProgressEvent): string {
  const managedFlag = event.managed ? 'M' : 'U';
  const gitignoreFlag = event.gitignore ? 'I' : 'G';
  return `${event.file} (${managedFlag},${gitignoreFlag})`;
}

function counter(event: SourceFetchStartEvent | SourceFetchEndEvent): string {
  return `[${event.index}/${event.total}]`;
}

/** Line announcing that a source (or its files) is about to be fetched. */
export function formatSourceFetchStart(event: SourceFetchStartEvent): string {
  if (event.phase === 'files') {
    return `${counter(event)} Downloading files from ${event.source}…`;
  }
  const extra = event.additional ? ' (additional files)' : '';
  return `${counter(event)} Fetching ${event.source}${extra}…`;
}

/** Line reporting how a source fetch finished. */
export function formatSourceFetchEnd(event: SourceFetchEndEvent): string {
  const took = formatDuration(event.elapsedMs);
  const at = event.revision ? ` @ ${event.revision}` : '';
  if (event.status === 'failed') {
    return `${counter(event)} Failed ${event.source} (${took})`;
  }
  if (event.status === 'cached') {
    return `${counter(event)} Using ${event.source}${at} (cached)`;
  }
  if (event.phase === 'files') {
    return `${counter(event)} Downloaded files from ${event.source} (${took})`;
  }
  return `${counter(event)} Fetched ${event.source}${at} (${took})`;
}

/** Line announcing that desired files are being compared with the local disk. */
export function formatLocalDiffStart(event: LocalDiffStartEvent): string {
  const noun = event.files === 1 ? 'file' : 'files';
  return `Comparing ${event.files} ${noun} with local disk…`;
}

/** Line reporting that the local comparison finished. */
export function formatLocalDiffEnd(event: LocalDiffEndEvent): string {
  return `Compared with local disk (${formatDuration(event.elapsedMs)})`;
}

/** Diagnostic line as printed with --verbose. */
export function formatLog(event: LogEvent): string {
  const scope = event.scope ? `${event.scope}: ` : '';
  return `[verbose] ${scope}${event.message.replace(/\s+$/, '')}`;
}

export type ProgressPrinterOptions = {
  /** Print debug logs (and cached-source lines). */
  verbose?: boolean;
  /** Suppress file and fetch lines. Failures and errors are always printed. */
  silent?: boolean;
};

const FILE_MARKS: Record<string, string> = {
  'file-added': '+',
  'file-modified': '~',
  'file-deleted': '-',
};

/**
 * Create the single event handler that renders every ProgressEvent for the terminal.
 * - fetch lines and file lines go to stdout, unless silent;
 * - a failed fetch and error-level logs always go to stderr;
 * - debug logs only show with `verbose`.
 */
export function createProgressPrinter(
  options: ProgressPrinterOptions,
): (event: ProgressEvent) => void {
  const { verbose = false, silent = false } = options;

  const printFetchEnd = (event: SourceFetchEndEvent): void => {
    const line = formatSourceFetchEnd(event);
    if (event.status === 'failed') console.error(line);
    else if (event.status === 'cached' ? verbose && !silent : !silent) console.log(line);
  };

  const printLog = (event: LogEvent): void => {
    if (event.level === 'error') console.error(event.message.replace(/\s+$/, ''));
    else if (verbose) console.log(formatLog(event));
  };

  return (event) => {
    if (event.type === 'source-fetch-start') {
      if (!silent) console.log(formatSourceFetchStart(event));
    } else if (event.type === 'source-fetch-end') printFetchEnd(event);
    else if (event.type === 'local-diff-start') {
      if (!silent) console.log(formatLocalDiffStart(event));
    } else if (event.type === 'local-diff-end') {
      if (!silent) console.log(formatLocalDiffEnd(event));
    } else if (event.type === 'log') printLog(event);
    else if (event.type in FILE_MARKS && !silent) {
      console.log(`  ${FILE_MARKS[event.type]} ${formatProgressFile(event as FileProgressEvent)}`);
    }
  };
}
