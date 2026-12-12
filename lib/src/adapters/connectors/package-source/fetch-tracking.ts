import { OnProgress } from '../../../shared/emit-log';

export type FetchInfo = {
  /** Spec as written by the user, credentials redacted. */
  source: string;
  index: number;
  total: number;
  /** The same source was already fetched with other patterns. */
  additional: boolean;
};

/**
 * Run `fetchSource` reporting start/end events with elapsed time.
 * An already satisfied source (`cached`) reports a `cached` end event only.
 * The start event is emitted BEFORE the work because git/npm commands run synchronously.
 */
export async function trackFetch<T extends { packageVersion: string }>(
  info: FetchInfo,
  cached: boolean,
  onProgress: OnProgress,
  fetchSource: () => Promise<T>,
): Promise<T> {
  const base = {
    source: info.source,
    phase: 'fetch' as const,
    index: info.index,
    total: info.total,
    ...(info.additional ? { additional: true } : {}),
  };
  const startedAt = Date.now();
  if (!cached) onProgress?.({ type: 'source-fetch-start', ...base });
  try {
    const resolved = await fetchSource();
    onProgress?.({
      type: 'source-fetch-end',
      ...base,
      status: cached ? 'cached' : 'ok',
      revision: resolved.packageVersion,
      elapsedMs: Date.now() - startedAt,
    });
    return resolved;
  } catch (error) {
    onProgress?.({
      type: 'source-fetch-end',
      ...base,
      status: 'failed',
      elapsedMs: Date.now() - startedAt,
    });
    throw error;
  }
}
