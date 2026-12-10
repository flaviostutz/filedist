/* eslint-disable no-console */

import { FiledistConfig, ProgressEvent } from '../../../shared/types';
import { parseArgv, resolveEntriesFromConfigAndArgs } from '../argv';
import { printUsage } from '../usage';
import { formatProgressFile } from '../progress';
import { actionInstall } from '../../../app/package/action-install';
import { mergeCommands } from '../../../shared/utils';
import { describePostCmdFailure, runPostCommands } from '../../../app/package/action-post-cmd';

/**
 * `install` CLI action handler.
 * Parses argv, merges with config, calls actionInstall, prints summary, then runs the
 * post-install commands (config `postInstallCmd` plus any given with --post-* flags).
 * Returns the process exit code: 0, or the failing post command's exit code.
 */
export async function runInstall(
  config: FiledistConfig | null,
  argv: string[],
  cwd: string,
  lockfilePath: string,
): Promise<number> {
  if (argv.includes('--help')) {
    printUsage('install');
    return 0;
  }
  const parsed = parseArgv(argv);
  const entries = resolveEntriesFromConfigAndArgs(config, argv);

  if (entries.length === 0) {
    if (parsed.verbose) {
      console.log('[verbose] No packages match the specified preset filter. Nothing to install.');
    }
    return 0;
  }

  if (parsed.verbose) {
    console.log(
      `[verbose] Running CLI install with entries: ${entries.map((e) => e.package + ' ' + JSON.stringify(e.selector)).join(', ')}`,
    );
  }

  const result = await actionInstall({
    entries,
    cwd,
    verbose: parsed.verbose,
    lockfilePath,
    frozenLockfile: parsed.frozenLockfile,
    onProgress: (event: ProgressEvent) => {
      if (entries[0]?.silent) return;
      if (event.type === 'file-added') console.log(`  + ${formatProgressFile(event)}`);
      else if (event.type === 'file-modified') console.log(`  ~ ${formatProgressFile(event)}`);
      else if (event.type === 'file-deleted') console.log(`  - ${formatProgressFile(event)}`);
    },
  });

  console.log(
    `Install complete: ${result.added} added, ${result.modified} modified, ` +
      `${result.deleted} deleted, ${result.skipped} skipped.`,
  );

  const isDryRun = entries.some((e) => e.output?.dryRun);
  const commands = mergeCommands(config?.postInstallCmd, parsed.postInstallCmds);
  if (isDryRun || commands.length === 0) return 0;

  const post = runPostCommands({
    commands,
    cwd,
    label: 'post-install',
    verbose: parsed.verbose,
    log: (message) => console.log(message),
  });
  if (!post.ok) {
    console.error(describePostCmdFailure('post-install', post));
    return post.exitCode;
  }
  return 0;
}
