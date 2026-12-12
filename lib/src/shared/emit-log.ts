import { ProgressEvent } from './progress-events';

/** Receiver of progress and log events. Undefined means "nobody is listening". */
export type OnProgress = ((event: ProgressEvent) => void) | undefined;

/**
 * Remove credentials (`user:token@`) from every URL found in the given text so that
 * they never reach logs. scp-like git addresses (`git@host:org/repo`) are left untouched.
 */
export function redactUrl(text: string): string {
  return text.replaceAll(/\b([a-z][\d+.a-z-]*:\/\/)[^\s/@]+@/gi, '$1');
}

/**
 * Emit a diagnostic message as a `log` event. No-op when nobody is listening.
 * URL credentials are always redacted.
 */
export function emitLog(
  onProgress: OnProgress,
  scope: string,
  message: string,
  level: 'debug' | 'error' = 'debug',
): void {
  onProgress?.({ type: 'log', level, scope, message: redactUrl(message) });
}

/** Format an elapsed time for humans, e.g. `0.4s`, `38.2s`. */
export function formatDuration(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(1)}s`;
}
