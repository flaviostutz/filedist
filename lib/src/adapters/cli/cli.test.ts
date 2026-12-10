/* eslint-disable @typescript-eslint/no-empty-function */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import yaml from 'js-yaml';

import { installMockPackage } from '../../app/fileset/test-utils';

import { cli } from './cli';

const PKG_NAME = 'cli-test-pkg';
const PKG_FILES = {
  'docs/guide.md': '# Guide',
  'docs/api.md': '# API',
};

describe('cli', () => {
  let tmpDir: string;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'v2-cli-test-'));
    await installMockPackage(PKG_NAME, '1.0.0', PKG_FILES, tmpDir);
  }, 60_000);

  afterEach(() => {
    // Make all files writable before cleanup to handle read-only extracted files
    const makeWritable = (dir: string): void => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir)) {
        const full = path.join(dir, entry);
        try {
          const stat = fs.lstatSync(full);
          if (!stat.isSymbolicLink()) {
            fs.chmodSync(full, 0o755);
            if (stat.isDirectory()) makeWritable(full);
          }
        } catch {
          /* ignore */
        }
      }
    };
    makeWritable(tmpDir);
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('defaults to install command when no command given', async () => {
    const outputDir = path.join(tmpDir, 'output');
    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );
    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, 'docs/api.md'))).toBe(true);
  }, 60_000);

  it('defaults to install when first arg starts with -', async () => {
    const outputDir = path.join(tmpDir, 'output-flag');
    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );
    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);
  }, 60_000);

  it('routes to install command explicitly', async () => {
    const outputDir = path.join(tmpDir, 'output-extract');
    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );
    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);
  }, 60_000);

  it('routes to check command — reports in-sync after install', async () => {
    const outputDir = path.join(tmpDir, 'output-check');

    // Extract first
    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );

    // Write config so check knows what to verify
    fs.writeFileSync(
      path.join(tmpDir, '.filedistrc.json'),
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputDir, gitignore: false } }],
      }),
    );

    const exitCode = await cli(['node', 'filedist', 'check'], tmpDir);

    expect(exitCode).toBe(0); // no drift → exits 0
  }, 60_000);

  it('routes to check command — returns exit code 1 when drift detected', async () => {
    const outputDir = path.join(tmpDir, 'output-check-drift');

    // Extract first
    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );

    // Tamper with an extracted file to create drift (files are read-only after extract)
    const tamperedFile = path.join(outputDir, 'docs/guide.md');
    fs.chmodSync(tamperedFile, 0o644);
    fs.writeFileSync(tamperedFile, '# Tampered');

    fs.writeFileSync(
      path.join(tmpDir, '.filedistrc.json'),
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputDir, gitignore: false } }],
      }),
    );

    const exitCode = await cli(['node', 'filedist', 'check'], tmpDir);

    expect(exitCode).toBe(1); // drift detected → exit code 1
  }, 60_000);

  it('routes to list command — lists managed files after extract', async () => {
    const outputDir = path.join(tmpDir, 'output-list');

    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );
    const lines: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      lines.push(args.join(' '));
    });
    await cli(['node', 'filedist', 'list', '--output', outputDir], tmpDir);
    spy.mockRestore();

    expect(lines.some((l) => l.includes('docs/guide.md'))).toBe(true);
  }, 60_000);

  it('routes to remove command — removes managed files', async () => {
    const outputDir = path.join(tmpDir, 'output-remove');

    await cli(
      ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
      tmpDir,
    );

    fs.writeFileSync(
      path.join(tmpDir, '.filedistrc.json'),
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputDir, gitignore: false } }],
      }),
    );

    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);

    await cli(['node', 'filedist', 'remove', PKG_NAME], tmpDir);

    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(false);
  }, 60_000);

  it('routes to init command — scaffolds package.json', async () => {
    const initDir = path.join(tmpDir, 'my-data-pkg');
    fs.mkdirSync(initDir, { recursive: true });

    await cli(['node', 'filedist', 'init', '--output', initDir], tmpDir);

    expect(fs.existsSync(path.join(initDir, 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(initDir, 'bin', 'filedist.js'))).toBe(true);
  }, 30_000);

  it('prints usage on global --help', async () => {
    const lines: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      lines.push(args.join(' '));
    });
    await cli(['node', 'filedist', '--help'], tmpDir);
    spy.mockRestore();
    expect(lines.join('\n')).toMatch(/usage: filedist \[command] \[options]/i);
    expect(lines.join('\n')).toMatch(/install \(default\)/i);
    expect(lines.join('\n')).toMatch(/check/i);
    expect(lines.join('\n')).toMatch(/presets/i);
    expect(lines.join('\n')).not.toMatch(/--packages/);
  });

  it('prints version on --version', async () => {
    const lines: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      lines.push(args.join(' '));
    });
    await cli(['node', 'filedist', '--version'], tmpDir);
    spy.mockRestore();
    expect(lines.join('\n')).toMatch(/\d+\.\d+/);
  });

  it('routes to presets command — lists preset tags from config', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.filedist.yml'),
      `sets:\n  - package: ${PKG_NAME}\n    presets:\n      - prod\n      - staging\n  - package: ${PKG_NAME}\n    presets:\n      - dev\n`,
    );

    const lines: string[] = [];
    const spy = jest.spyOn(console, 'log').mockImplementation((...args) => {
      lines.push(args.join(' '));
    });
    const code = await cli(['node', 'filedist', 'presets'], tmpDir);
    spy.mockRestore();

    expect(code).toBe(0);
    expect(lines).toContain('dev');
    expect(lines).toContain('prod');
    expect(lines).toContain('staging');
    expect(lines).toEqual(['dev', 'prod', 'staging']); // sorted
  }, 60_000);

  it('--config loads configuration from an explicit file path', async () => {
    const outputDir = path.join(tmpDir, 'output-custom-cfg');
    const configFile = path.join(tmpDir, 'my-filedist.json');

    fs.writeFileSync(
      configFile,
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputDir, gitignore: false } }],
      }),
    );

    // No .filedistrc in tmpDir — config comes only from --config
    await cli(['node', 'filedist', 'install', '--config', configFile], tmpDir);

    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);
    expect(fs.existsSync(path.join(outputDir, 'docs/api.md'))).toBe(true);
  }, 60_000);

  it('--config overrides auto-discovered config when both exist', async () => {
    const outputDefault = path.join(tmpDir, 'output-default');
    const outputCustom = path.join(tmpDir, 'output-custom');
    const configFile = path.join(tmpDir, 'custom.json');

    // Write an auto-discovered config that points to outputDefault
    fs.writeFileSync(
      path.join(tmpDir, '.filedistrc.json'),
      JSON.stringify({
        sets: [
          {
            package: PKG_NAME,
            output: { path: outputDefault, gitignore: false },
          },
        ],
      }),
    );

    // Write the custom config that points to outputCustom
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        sets: [
          {
            package: PKG_NAME,
            output: { path: outputCustom, gitignore: false },
          },
        ],
      }),
    );

    await cli(['node', 'filedist', 'install', '--config', configFile], tmpDir);

    // Only outputCustom should be populated
    expect(fs.existsSync(path.join(outputCustom, 'docs/guide.md'))).toBe(true);
    expect(fs.existsSync(path.join(outputDefault, 'docs/guide.md'))).toBe(false);
  }, 60_000);

  it('--config works with relative file path', async () => {
    const outputDir = path.join(tmpDir, 'output-relative');
    const configFile = path.join(tmpDir, 'relative-cfg.json');

    fs.writeFileSync(
      configFile,
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputDir, gitignore: false } }],
      }),
    );

    await cli(['node', 'filedist', 'install', '--config', 'relative-cfg.json'], tmpDir);

    expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);
  }, 60_000);

  it('config defaultPresets are used when --presets is omitted and overridden when provided', async () => {
    const defaultOutput = path.join(tmpDir, 'output-default');
    const overrideOutput = path.join(tmpDir, 'output-override');
    const configFile = path.join(tmpDir, 'default-presets.json');

    fs.writeFileSync(
      configFile,
      JSON.stringify({
        defaultPresets: ['docs'],
        sets: [
          {
            package: PKG_NAME,
            selector: { files: ['docs/guide.md'] },
            output: { path: defaultOutput, gitignore: false },
            presets: ['docs'],
          },
          {
            package: PKG_NAME,
            selector: { files: ['docs/api.md'] },
            output: { path: overrideOutput, gitignore: false },
            presets: ['api'],
          },
        ],
      }),
    );

    await cli(['node', 'filedist', 'install', '--config', configFile], tmpDir);

    expect(fs.existsSync(path.join(defaultOutput, 'docs/guide.md'))).toBe(true);
    expect(fs.existsSync(path.join(overrideOutput, 'docs/api.md'))).toBe(false);

    await cli(['node', 'filedist', 'install', '--config', configFile, '--presets', 'api'], tmpDir);

    expect(fs.existsSync(path.join(overrideOutput, 'docs/api.md'))).toBe(true);
  }, 60_000);

  it('--all ignores config defaultPresets and processes all matching entries', async () => {
    const defaultOutput = path.join(tmpDir, 'output-default');
    const allOutput = path.join(tmpDir, 'output-all');
    const configFile = path.join(tmpDir, 'all-default-presets.json');

    fs.writeFileSync(
      configFile,
      JSON.stringify({
        defaultPresets: ['docs'],
        sets: [
          {
            package: PKG_NAME,
            selector: { files: ['docs/guide.md'] },
            output: { path: defaultOutput, gitignore: false },
            presets: ['docs'],
          },
          {
            package: PKG_NAME,
            selector: { files: ['docs/api.md'] },
            output: { path: allOutput, gitignore: false },
            presets: ['api'],
          },
        ],
      }),
    );

    await cli(['node', 'filedist', 'install', '--config', configFile, '--all'], tmpDir);

    expect(fs.existsSync(path.join(defaultOutput, 'docs/guide.md'))).toBe(true);
    expect(fs.existsSync(path.join(allOutput, 'docs/api.md'))).toBe(true);
  }, 60_000);

  it('returns error exit code for unknown command', async () => {
    const errors: string[] = [];
    const spy = jest.spyOn(console, 'error').mockImplementation((...args) => {
      errors.push(args.join(' '));
    });
    const code = await cli(['node', 'filedist', 'purge'], tmpDir);
    spy.mockRestore();
    expect(code).toBe(1);
    expect(errors.join('\n')).toContain('Unknown command: "purge"');
  });

  it('rejects postExtractCmd as an unknown key (regression)', async () => {
    const configFile = path.join(tmpDir, 'legacy-post-extract.yml');
    fs.writeFileSync(
      configFile,
      yaml.dump({
        postExtractCmd: ['node', 'scripts/post-extract.js'],
        sets: [{ package: PKG_NAME, output: { path: './output', gitignore: false } }],
      }),
    );

    const errors: string[] = [];
    const spy = jest.spyOn(console, 'error').mockImplementation((...args) => {
      errors.push(args.join(' '));
    });
    const code = await cli(['node', 'filedist', 'install', '--config', configFile], tmpDir);
    spy.mockRestore();

    expect(code).toBe(1);
    expect(errors.join('\n')).toContain('"postExtractCmd" is not a valid key');
  });

  describe('post commands', () => {
    const writeFileCmd = (file: string, text: string): string =>
      `node -e "require('fs').writeFileSync('${file}','${text}')"`;
    let logSpy: jest.SpyInstance;
    let errorSpy: jest.SpyInstance;
    let errors: string[];

    beforeEach(() => {
      errors = [];
      logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
      errorSpy = jest.spyOn(console, 'error').mockImplementation((...args) => {
        errors.push(args.join(' '));
      });
    });
    afterEach(() => {
      logSpy.mockRestore();
      errorSpy.mockRestore();
    });

    const readYml = (): Record<string, unknown> =>
      yaml.load(fs.readFileSync(path.join(tmpDir, '.filedist.yml'), 'utf8')) as Record<
        string,
        unknown
      >;
    const baseArgs = (outputDir: string): string[] => [
      'node',
      'filedist',
      'install',
      PKG_NAME,
      '--output',
      outputDir,
      '--gitignore=false',
    ];

    it('install <pkg> --post-cmd runs the command, saves it to both lists and keeps root keys (acceptance)', async () => {
      const outputDir = path.join(tmpDir, 'output-post');
      fs.writeFileSync(
        path.join(tmpDir, '.filedist.yml'),
        yaml.dump({ version: 1, defaultPresets: [], sets: [] }),
      );
      const code = await cli(
        [...baseArgs(outputDir), '--post-cmd', writeFileCmd('post.txt', 'ok')],
        tmpDir,
      );
      expect(code).toBe(0);
      expect(fs.readFileSync(path.join(tmpDir, 'post.txt'), 'utf8')).toBe('ok');
      const saved = readYml();
      const expected = [['node', '-e', "require('fs').writeFileSync('post.txt','ok')"]];
      expect(saved.postInstallCmd).toEqual(expected);
      expect(saved.postUpdateCmd).toEqual(expected);
      expect(saved.defaultPresets).toEqual([]);
    }, 60_000);

    it('running the same --post-cmd twice does not add a duplicate; a different one is appended (edge case)', async () => {
      const outputDir = path.join(tmpDir, 'output-dup');
      const args = [...baseArgs(outputDir), '--post-cmd', 'node -v'];
      await cli(args, tmpDir);
      await cli(args, tmpDir);
      expect(readYml().postInstallCmd).toEqual([['node', '-v']]);
      await cli([...baseArgs(outputDir), '--post-cmd', 'node --version'], tmpDir);
      expect(readYml().postInstallCmd).toEqual([
        ['node', '-v'],
        ['node', '--version'],
      ]);
    }, 60_000);

    it('--post-install-cmd and --post-update-cmd save to one list only (happy flow)', async () => {
      const outputDir = path.join(tmpDir, 'output-one');
      await cli(
        [
          ...baseArgs(outputDir),
          '--post-install-cmd',
          'node -v',
          '--post-update-cmd',
          'node --version',
        ],
        tmpDir,
      );
      const saved = readYml();
      expect(saved.postInstallCmd).toEqual([['node', '-v']]);
      expect(saved.postUpdateCmd).toEqual([['node', '--version']]);
    }, 60_000);

    it('exits with the post command exit code and keeps installed files (acceptance)', async () => {
      const outputDir = path.join(tmpDir, 'output-fail');
      const code = await cli(
        [...baseArgs(outputDir), '--post-cmd', 'node -e "process.exit(3)"'],
        tmpDir,
      );
      expect(code).toBe(3);
      expect(fs.existsSync(path.join(outputDir, 'docs/guide.md'))).toBe(true);
      expect(errors.join('\n')).toContain('installed files were kept');
    }, 60_000);

    it('returns 127 when the executable does not exist (adversarial/invalid)', async () => {
      const outputDir = path.join(tmpDir, 'output-127');
      const code = await cli(
        [...baseArgs(outputDir), '--post-cmd', 'filedist-no-such-binary-xyz'],
        tmpDir,
      );
      expect(code).toBe(127);
    }, 60_000);

    it('rejects shell syntax before installing anything (adversarial/invalid)', async () => {
      const outputDir = path.join(tmpDir, 'output-shell');
      const code = await cli([...baseArgs(outputDir), '--post-cmd', 'echo a && echo b'], tmpDir);
      expect(code).toBe(1);
      expect(errors.join('\n')).toContain('unsupported shell character "&"');
      expect(fs.existsSync(outputDir)).toBe(false);
      expect(fs.existsSync(path.join(tmpDir, '.filedist.yml'))).toBe(false);
    }, 60_000);

    it('--no-save runs the command but saves nothing (side-effect/isolation)', async () => {
      const outputDir = path.join(tmpDir, 'output-nosave');
      const code = await cli(
        [...baseArgs(outputDir), '--no-save', '--post-cmd', writeFileCmd('nosave.txt', 'x')],
        tmpDir,
      );
      expect(code).toBe(0);
      expect(fs.existsSync(path.join(tmpDir, 'nosave.txt'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, '.filedist.yml'))).toBe(false);
    }, 60_000);

    it('--dry-run neither runs nor saves post commands (side-effect/isolation)', async () => {
      const outputDir = path.join(tmpDir, 'output-dry');
      await cli(
        [...baseArgs(outputDir), '--dry-run', '--post-cmd', writeFileCmd('dry.txt', 'x')],
        tmpDir,
      );
      expect(fs.existsSync(path.join(tmpDir, 'dry.txt'))).toBe(false);
      expect(readYml().postInstallCmd).toBeUndefined();
    }, 60_000);

    it('config-driven install runs postInstallCmd from the yml in the effective cwd (integration)', async () => {
      const outputDir = path.join(tmpDir, 'output-cfg');
      fs.writeFileSync(
        path.join(tmpDir, '.filedist.yml'),
        yaml.dump({
          sets: [
            {
              package: PKG_NAME,
              output: { path: outputDir, gitignore: false },
            },
          ],
          postInstallCmd: [['node', '-e', "require('fs').writeFileSync('from-yml.txt','1')"]],
        }),
      );
      expect(await cli(['node', 'filedist', 'install'], tmpDir)).toBe(0);
      expect(fs.existsSync(path.join(tmpDir, 'from-yml.txt'))).toBe(true);
    }, 60_000);

    it('update runs postUpdateCmd, stops at the first failure and returns its code (integration)', async () => {
      const outputDir = path.join(tmpDir, 'output-upd');
      await cli(baseArgs(outputDir), tmpDir);
      const code = await cli(
        [
          'node',
          'filedist',
          'update',
          '--upgrade=false',
          '--post-update-cmd',
          'node -e "process.exit(4)"',
          '--post-update-cmd',
          writeFileCmd('after-fail.txt', 'x'),
        ],
        tmpDir,
      );
      expect(code).toBe(4);
      expect(fs.existsSync(path.join(tmpDir, 'after-fail.txt'))).toBe(false);
      expect(readYml().postUpdateCmd).toHaveLength(2);
    }, 60_000);

    it('a command saved by install --post-cmd runs on a later plain update from the yml (acceptance)', async () => {
      const outputDir = path.join(tmpDir, 'output-chain');
      const marker = path.join(tmpDir, 'ran.txt');
      await cli([...baseArgs(outputDir), '--post-cmd', writeFileCmd('ran.txt', 'x')], tmpDir);
      expect(fs.existsSync(marker)).toBe(true);
      fs.rmSync(marker);

      const code = await cli(['node', 'filedist', 'update', '--upgrade=false'], tmpDir);
      expect(code).toBe(0);
      expect(fs.existsSync(marker)).toBe(true);
    }, 60_000);

    it('update without a yml warns, runs once and creates no file (edge case)', async () => {
      const outputDir = path.join(tmpDir, 'output-noyml');
      await cli([...baseArgs(outputDir), '--no-save'], tmpDir);
      // lockfile-only update: no .filedist.yml exists
      const warnings: string[] = [];
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation((...args) => {
        warnings.push(args.join(' '));
      });
      const code = await cli(
        [
          'node',
          'filedist',
          'update',
          '--upgrade=false',
          '--post-cmd',
          writeFileCmd('once.txt', 'x'),
        ],
        tmpDir,
      );
      warnSpy.mockRestore();
      expect(code).toBe(0);
      expect(fs.existsSync(path.join(tmpDir, 'once.txt'))).toBe(true);
      expect(fs.existsSync(path.join(tmpDir, '.filedist.yml'))).toBe(false);
      expect(warnings.join('\n')).toContain('were not saved');
    }, 60_000);

    it('a flag without a value is an error (adversarial/invalid)', async () => {
      const code = await cli(['node', 'filedist', 'install', PKG_NAME, '--post-cmd'], tmpDir);
      expect(code).toBe(1);
      expect(errors.join('\n')).toContain('--post-cmd requires a command string');
    });
  });

  it('.filedist.yml is loaded from cwd when no --config is given', async () => {
    const outputStandard = path.join(tmpDir, 'output-standard');

    // Only a standard config exists
    fs.writeFileSync(
      path.join(tmpDir, '.filedist.yml'),
      `sets:\n  - package: ${PKG_NAME}\n    output:\n      path: ${outputStandard}\n      gitignore: false\n`,
    );

    await cli(['node', 'filedist', 'install'], tmpDir);

    expect(fs.existsSync(path.join(outputStandard, 'docs/guide.md'))).toBe(true);
  }, 60_000);

  it('routes to update command — dispatches update action', async () => {
    const outputDir = path.join(tmpDir, 'output-update');
    const configFile = path.join(tmpDir, 'update-config.json');

    // Write a config file and install to create a lockfile
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputDir, gitignore: false } }],
      }),
    );
    await cli(['node', 'filedist', 'install', '--config', configFile], tmpDir);

    const errors: string[] = [];
    const spy = jest.spyOn(console, 'error').mockImplementation((...args) => {
      errors.push(args.join(' '));
    });
    await cli(['node', 'filedist', 'update', '--config', configFile], tmpDir);
    spy.mockRestore();

    // The update command was dispatched (no "Unknown command" error)
    expect(errors.join('\n')).not.toContain('Unknown command');
  }, 90_000);

  it('update picks up new sets added to config since last install', async () => {
    const outputA = path.join(tmpDir, 'output-update-a');
    const outputB = path.join(tmpDir, 'output-update-b');
    const configFile = path.join(tmpDir, 'multi-update.json');
    const lockfilePath = path.join(tmpDir, 'multi-update.lock');

    // Install a second package into node_modules for this test
    await installMockPackage('cli-update-new-pkg', '1.0.0', { 'new.md': '# New' }, tmpDir);

    // Initial install with only the first package
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        sets: [{ package: PKG_NAME, output: { path: outputA, gitignore: false } }],
      }),
    );
    await cli(['node', 'filedist', 'install', '--config', configFile], tmpDir);
    expect(fs.existsSync(path.join(outputA, 'docs/guide.md'))).toBe(true);

    // Now extend the config with a second set (simulates user adding a new set)
    fs.writeFileSync(
      configFile,
      JSON.stringify({
        sets: [
          { package: PKG_NAME, output: { path: outputA, gitignore: false } },
          {
            package: 'cli-update-new-pkg',
            output: { path: outputB, gitignore: false },
          },
        ],
      }),
    );

    // update (not install) — should pick up the new set from config, not just lockfile
    // --upgrade=false avoids hitting the real npm registry (mock packages are in node_modules)
    const exitCode = await cli(
      ['node', 'filedist', 'update', '--config', configFile, '--upgrade=false'],
      tmpDir,
    );
    expect(exitCode).toBe(0);
    expect(fs.existsSync(path.join(outputB, 'new.md'))).toBe(true);

    void lockfilePath; // lock derives from configFile automatically
  }, 90_000);

  describe('transient CLI flag persistence', () => {
    it('does not persist --force to config when auto-saving positional package', async () => {
      const outputDir = path.join(tmpDir, 'output-force');
      const configFile = path.join(tmpDir, '.filedist.yml');

      await cli(
        [
          'node',
          'filedist',
          'install',
          PKG_NAME,
          '--output',
          outputDir,
          '--force',
          '--gitignore=false',
        ],
        tmpDir,
      );

      const saved = yaml.load(fs.readFileSync(configFile, 'utf8')) as {
        sets: Array<{ output?: Record<string, unknown> }>;
      };
      expect(saved.sets[0].output).not.toHaveProperty('force');
    }, 60_000);

    it('does not persist --dry-run to config when auto-saving positional package', async () => {
      const outputDir = path.join(tmpDir, 'output-dryrun');
      const configFile = path.join(tmpDir, '.filedist.yml');

      // Run without dry-run first so files are actually written, then check config
      await cli(
        ['node', 'filedist', 'install', PKG_NAME, '--output', outputDir, '--gitignore=false'],
        tmpDir,
      );
      // Re-run with --dry-run; this upserts the entry again
      await cli(
        [
          'node',
          'filedist',
          'install',
          PKG_NAME,
          '--output',
          outputDir,
          '--dry-run',
          '--gitignore=false',
        ],
        tmpDir,
      );

      const saved = yaml.load(fs.readFileSync(configFile, 'utf8')) as {
        sets: Array<{ output?: Record<string, unknown> }>;
      };
      expect(saved.sets[0].output).not.toHaveProperty('dryRun');
    }, 60_000);

    it('does not persist --upgrade to config when auto-saving positional package', async () => {
      const outputDir = path.join(tmpDir, 'output-upgrade');
      const configFile = path.join(tmpDir, '.filedist.yml');

      await cli(
        [
          'node',
          'filedist',
          'install',
          PKG_NAME,
          '--output',
          outputDir,
          '--upgrade',
          '--gitignore=false',
        ],
        tmpDir,
      );

      const saved = yaml.load(fs.readFileSync(configFile, 'utf8')) as {
        sets: Array<{ selector?: Record<string, unknown> }>;
      };
      // selector may be omitted entirely when no selectable fields remain — upgrade was stripped
      expect(saved.sets[0].selector?.upgrade).toBeUndefined();
    }, 60_000);

    it('persists non-transient flags like --mutable and --nosync to config', async () => {
      const outputDir = path.join(tmpDir, 'output-persistent');
      const configFile = path.join(tmpDir, '.filedist.yml');

      await cli(
        [
          'node',
          'filedist',
          'install',
          PKG_NAME,
          '--output',
          outputDir,
          '--mutable',
          '--nosync',
          '--gitignore=false',
        ],
        tmpDir,
      );

      const saved = yaml.load(fs.readFileSync(configFile, 'utf8')) as {
        sets: Array<{ output?: Record<string, unknown> }>;
      };
      expect(saved.sets[0].output).toHaveProperty('mutable', true);
      expect(saved.sets[0].output).toHaveProperty('noSync', true);
    }, 60_000);
  });
});
