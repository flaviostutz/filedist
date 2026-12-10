import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type PostCmdOptions = {
  /** Process launch specs, run in order. First item is the executable. */
  commands: string[][];
  /** Working directory of every command. */
  cwd: string;
  /** Label printed with each step, e.g. "post-install". */
  label: string;
  verbose?: boolean;
  /** Receives progress lines (default: none). */
  log?: (message: string) => void;
  /** Platform override for tests (default: process.platform). */
  platform?: NodeJS.Platform;
  /** Environment used to find executables on win32 (default: process.env). */
  env?: { PATH?: string; Path?: string };
};

export type PostCmdResult =
  | { ok: true }
  | {
      ok: false;
      /** Exit code the CLI should exit with. */
      exitCode: number;
      /** 1-based position of the failing command. */
      index: number;
      total: number;
      command: string[];
      /** Human readable reason. */
      reason: string;
    };

/** Render a launch spec for display, quoting parts that contain whitespace. */
export function formatCommand(command: string[]): string {
  return command
    .map((part) => (part === '' || /\s/.test(part) ? JSON.stringify(part) : part))
    .join(' ');
}

/**
 * On win32, spawn cannot find `foo` when only `foo.exe` / `foo.cmd` exist, so look the
 * executable up on PATH trying the name, then `.exe`, then `.cmd`. Returns undefined when none exist.
 */
export function resolveWindowsExecutable(
  executable: string,
  cwd: string,
  env: { PATH?: string; Path?: string },
  exists: (file: string) => boolean = fs.existsSync,
): string | undefined {
  const names = [executable, `${executable}.exe`, `${executable}.cmd`];
  const hasDir = /[/\\]/.test(executable);
  const dirs = hasDir
    ? [cwd]
    : (env.PATH ?? env.Path ?? '').split(path.delimiter).filter((d) => d.length > 0);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.isAbsolute(name) ? name : path.join(dir, name);
      if (exists(candidate)) return hasDir && !path.isAbsolute(name) ? name : candidate;
    }
  }
  return;
}

function signalExitCode(signal: string): number {
  const num = (os.constants.signals as Record<string, number>)[signal];
  return 128 + (num ?? 0);
}

type Failure = { exitCode: number; reason: string };

const NO_SHELL_HINT = 'cannot be started without a shell; use a real executable such as node';

/** Translate a spawnSync outcome into the failure to report, or nothing when it succeeded. */
function failureOf(
  result: ReturnType<typeof spawnSync>,
  command: string[],
  executable: string,
  platform: NodeJS.Platform,
): Failure | undefined {
  const code = result.error ? (result.error as NodeJS.ErrnoException).code : '';
  if (code === 'ENOENT') return { exitCode: 127, reason: `executable "${command[0]}" not found` };
  if (code === 'EINVAL' && platform === 'win32') {
    return { exitCode: 127, reason: `"${executable}" ${NO_SHELL_HINT}` };
  }
  if (result.error) return { exitCode: 126, reason: result.error.message };
  if (result.signal) {
    return {
      exitCode: signalExitCode(result.signal),
      reason: `terminated by signal ${result.signal}`,
    };
  }
  if (result.status !== 0) {
    const status = result.status ?? 1;
    return { exitCode: status, reason: `exited with code ${status}` };
  }
  return;
}

/** Spawn one command; a throw (e.g. EINVAL for .cmd on win32) is reported as a failure. */
function runOne(
  command: string[],
  cwd: string,
  platform: NodeJS.Platform,
  env: { PATH?: string; Path?: string },
  verbose: boolean | undefined,
  log: (message: string) => void,
): Failure | undefined {
  let executable = command[0];
  if (platform === 'win32') {
    const resolved = resolveWindowsExecutable(executable, cwd, env);
    if (!resolved) {
      return {
        exitCode: 127,
        reason: `executable "${executable}" not found (tried .exe and .cmd)`,
      };
    }
    executable = resolved;
  }
  if (verbose) log(`[verbose] exec ${JSON.stringify([executable, ...command.slice(1)])} in ${cwd}`);

  try {
    const result = spawnSync(executable, command.slice(1), { cwd, stdio: 'inherit' });
    return failureOf(result, command, executable, platform);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EINVAL' && platform === 'win32') {
      return { exitCode: 127, reason: `"${executable}" ${NO_SHELL_HINT}` };
    }
    return { exitCode: 126, reason: (error as Error).message };
  }
}

function noop(): void {
  /* no output requested */
}

/**
 * Run post commands sequentially without a shell, with stdio inherited so the user sees
 * the output live. Stops at the first failure and reports the exit code to use:
 * the command's own code, 127 when it cannot be found, 126 when it cannot be executed,
 * 128+N when killed by signal N.
 */
export function runPostCommands(options: PostCmdOptions): PostCmdResult {
  const { commands, cwd, label, verbose } = options;
  const log = options.log ?? noop;
  const platform = options.platform ?? process.platform;
  // eslint-disable-next-line no-process-env
  const env = options.env ?? process.env;
  const total = commands.length;

  for (const [i, command] of commands.entries()) {
    const index = i + 1;
    log(`[${label} ${index}/${total}] running: ${formatCommand(command)}`);
    const failure = runOne(command, cwd, platform, env, verbose, log);
    if (failure) return { ok: false, ...failure, index, total, command };
    if (verbose) log(`[verbose] ${label} command ${index}/${total} completed with exit code 0`);
  }
  return { ok: true };
}

/** Message printed to stderr when a post command fails. */
export function describePostCmdFailure(
  label: string,
  result: Extract<PostCmdResult, { ok: false }>,
): string {
  return (
    `Error: installed files were kept, but ${label} command ${result.index}/${result.total} failed ` +
    `(exit ${result.exitCode}): ${formatCommand(result.command)} - ${result.reason}`
  );
}
