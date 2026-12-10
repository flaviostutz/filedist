// Public library exports for filedist v2

export { actionInstall } from './app/package/action-install';
export type { InstallOptions, InstallResult } from './app/package/action-install';

export {
  readLockfile,
  writeLockfile,
  buildLockfileData,
  computeLockfileChecksum,
  readManagedFilesForDir,
  writeManagedFilesForDir,
  outputDirKey,
} from './adapters/connectors/lockfile/lockfile';
export type { LockfileData } from './adapters/connectors/lockfile/lockfile';

export { actionCheck } from './app/package/action-check';
export type { CheckOptions, CheckSummary } from './app/package/action-check';

export { actionList } from './app/package/action-list';
export type { ListOptions } from './app/package/action-list';

export { actionRemove } from './app/package/action-remove';
export type { RemoveOptions, RemoveSummary } from './app/package/action-remove';

export { runPostCommands } from './app/package/action-post-cmd';
export type { PostCmdOptions, PostCmdResult } from './app/package/action-post-cmd';

export { actionUpdate } from './app/package/action-update';
export type { UpdateOptions } from './app/package/action-update';

export { resolveFiles } from './app/package/resolve-files';
export type { ResolveOptions } from './app/package/resolve-files';

export { calculateDiff } from './app/package/calculate-diff';

export { binpkg } from './adapters/cli/binpkg';

export type {
  FiledistConfig,
  FiledistExtractEntry,
  PackageConfig,
  SelectorConfig,
  OutputConfig,
  SymlinkConfig,
  ContentReplacementConfig,
  ManagedFileMetadata,
  ProgressEvent,
  ExtractionMap,
  CheckResult,
  ExecuteResult,
  ResolvedFile,
  DiffStatus,
  DiffEntry,
  DiffResult,
} from './shared/types';
