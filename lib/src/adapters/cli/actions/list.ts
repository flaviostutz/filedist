/* eslint-disable no-console */
import { FiledistConfig } from '../../../shared/types';
import { parseArgv } from '../argv';
import { printUsage } from '../usage';
import { actionList } from '../../../app/package/action-list';

/**
 * `list` CLI action handler.
 * Note: list always ignores --presets.
 */
export async function runList(
  config: FiledistConfig | null,
  argv: string[],
  cwd: string,
  lockfilePath: string,
): Promise<void> {
  if (argv.includes('--help')) {
    printUsage('list');
    return;
  }

  const parsed = parseArgv(argv);

  const files = actionList({
    cwd,
    outputDir: parsed.output ?? cwd,
    verbose: parsed.verbose,
    lockfilePath,
  });

  if (files.length === 0) {
    console.log('No managed files found');
  } else {
    for (const f of files) {
      console.log(`${f.path}  ${f.packageName}@${f.packageVersion}`);
    }
  }
}
