/* eslint-disable unicorn/no-null */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import yaml from 'js-yaml';

import {
  loadFiledistConfigFile,
  loadPackageConfig,
  upsertFiledistConfigEntries,
  upsertFiledistPostCmds,
} from './config';

describe('upsertFiledistConfigEntries', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-config-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true });
  });

  it('appends a new entry when the config file does not exist', async () => {
    await upsertFiledistConfigEntries(tmpDir, path.join(tmpDir, '.filedist.yml'), [
      { package: 'chalk@4', output: { path: 'output/chalk' } },
    ]);

    const saved = yaml.load(fs.readFileSync(path.join(tmpDir, '.filedist.yml'), 'utf8')) as {
      sets: unknown[];
    };
    expect(saved.sets).toHaveLength(1);
    expect(saved.sets[0]).toMatchObject({ package: 'chalk@4' });
  });

  it('replaces an existing entry with the same base name (exact version match)', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.filedist.yml'),
      yaml.dump({
        sets: [{ package: 'chalk@3', output: { path: 'output/chalk' } }],
      }),
    );

    await upsertFiledistConfigEntries(tmpDir, path.join(tmpDir, '.filedist.yml'), [
      { package: 'chalk@4', output: { path: 'output/chalk' } },
    ]);

    const saved = yaml.load(fs.readFileSync(path.join(tmpDir, '.filedist.yml'), 'utf8')) as {
      sets: unknown[];
    };
    expect(saved.sets).toHaveLength(1);
    expect(saved.sets[0]).toMatchObject({ package: 'chalk@4' });
  });

  it('removes all entries for the same base package and keeps only one', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.filedist.yml'),
      yaml.dump({
        sets: [
          { package: 'eslint@7', output: { path: 'output/eslint' } },
          { package: 'chalk@3', output: { path: 'output/chalk' } },
          { package: 'chalk@4', output: { path: 'output/chalk-v4' } },
          { package: 'prettier@2', output: { path: 'output/prettier' } },
        ],
      }),
    );

    await upsertFiledistConfigEntries(tmpDir, path.join(tmpDir, '.filedist.yml'), [
      { package: 'chalk@5', output: { path: 'output/chalk-v5' } },
    ]);

    const saved = yaml.load(fs.readFileSync(path.join(tmpDir, '.filedist.yml'), 'utf8')) as {
      sets: Array<{ package: string }>;
    };

    // Both chalk@3 and chalk@4 are gone; chalk@5 is the only chalk entry
    expect(saved.sets.filter((e) => e.package.startsWith('chalk'))).toHaveLength(1);
    expect(saved.sets.find((e) => e.package.startsWith('chalk'))).toMatchObject({
      package: 'chalk@5',
    });
    // Unrelated entries are untouched
    expect(saved.sets.some((e) => e.package === 'eslint@7')).toBe(true);
    expect(saved.sets.some((e) => e.package === 'prettier@2')).toBe(true);
    // Total count: eslint@7, chalk@5, prettier@2
    expect(saved.sets).toHaveLength(3);
  });

  it('inserts the replacement at the position of the first removed entry', async () => {
    fs.writeFileSync(
      path.join(tmpDir, '.filedist.yml'),
      yaml.dump({
        sets: [
          { package: 'a@1' },
          { package: 'chalk@3' },
          { package: 'chalk@4' },
          { package: 'z@1' },
        ],
      }),
    );

    await upsertFiledistConfigEntries(tmpDir, path.join(tmpDir, '.filedist.yml'), [
      { package: 'chalk@5' },
    ]);

    const saved = yaml.load(fs.readFileSync(path.join(tmpDir, '.filedist.yml'), 'utf8')) as {
      sets: Array<{ package: string }>;
    };

    expect(saved.sets.map((e) => e.package)).toEqual(['a@1', 'chalk@5', 'z@1']);
  });

  it('does not write file when the single entry is already identical', async () => {
    const filePath = path.join(tmpDir, '.filedist.yml');
    fs.writeFileSync(
      filePath,
      yaml.dump({
        sets: [{ package: 'chalk@4', output: { path: 'output/chalk' } }],
      }),
    );
    const mtimeBefore = fs.statSync(filePath).mtimeMs;

    await upsertFiledistConfigEntries(tmpDir, path.join(tmpDir, '.filedist.yml'), [
      { package: 'chalk@4', output: { path: 'output/chalk' } },
    ]);

    // mtime should be unchanged since nothing was written
    expect(fs.statSync(filePath).mtimeMs).toBe(mtimeBefore);
  });
});

describe('config validation and post commands', () => {
  let dir: string;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'filedist-config-schema-'));
  });
  afterEach(() => fs.rmSync(dir, { recursive: true }));

  const write = (name: string, content: unknown): string => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, typeof content === 'string' ? content : yaml.dump(content));
    return file;
  };
  const load = (content: unknown): unknown =>
    loadFiledistConfigFile(write('.filedist.yml', content));
  const loadPackage = (content: unknown): unknown => {
    write('.filedist-package.yml', content);
    return loadPackageConfig(dir);
  };

  it('accepts a full valid config (happy flow)', () => {
    const config = {
      version: 1,
      defaultPresets: ['basic'],
      sets: [
        {
          package: 'pkg@1',
          presets: ['basic'],
          silent: true,
          verbose: false,
          selector: {
            basedir: 'a',
            files: ['**'],
            exclude: ['x'],
            contentRegexes: ['.*'],
            presets: ['p'],
            upgrade: true,
          },
          output: {
            path: 'out',
            force: false,
            mutable: false,
            gitignore: true,
            managed: true,
            readonly: false,
            noSync: false,
            dryRun: false,
            symlinks: [{ source: 'a/**', target: 'b' }],
            contentReplacements: [{ files: 'a', match: 'x', replace: 'y' }],
          },
        },
      ],
      postInstallCmd: [['cat', 'a.txt']],
      postUpdateCmd: [['node', 'x.js']],
    };
    expect(load(config)).toEqual(config);
  });

  it('accepts a config without version and with empty post lists (edge case)', () => {
    expect(load({ sets: [], postInstallCmd: [] })).toMatchObject({
      postInstallCmd: [],
    });
  });

  it('rejects postExtractCmd as an unknown key (regression)', () => {
    expect(() => load({ sets: [], postExtractCmd: ['node', 'a.js'] })).toThrow(
      'Invalid filedist config at',
    );
    expect(() => load({ sets: [], postExtractCmd: ['node', 'a.js'] })).toThrow(
      '"postExtractCmd" is not a valid key',
    );
  });

  it('rejects unknown nested keys with their path (regression)', () => {
    expect(() =>
      load({
        sets: [{ package: 'a' }, { package: 'b', output: { keepExisting: true } }],
      }),
    ).toThrow('"sets[1].output.keepExisting" is not a valid key');
    expect(() => load({ sets: [{ package: 'a', upgrade: true }] })).toThrow(
      '"sets[0].upgrade" is not a valid key',
    );
    expect(() =>
      load({
        sets: [{ package: 'a', output: { symlinks: [{ source: 'a', targt: 'b' }] } }],
      }),
    ).toThrow('"sets[0].output.symlinks[0].targt" is not a valid key');
  });

  it('rejects the internal filePatternGroups key', () => {
    expect(() => load({ sets: [{ package: 'a', selector: { filePatternGroups: [] } }] })).toThrow(
      'filePatternGroups',
    );
  });

  it('validates value types', () => {
    expect(() => load({ sets: [{ package: 1 }] })).toThrow('"sets[0].package" must be a string');
    expect(() => load({ sets: [{ package: 'a', output: { force: 'yes' } }] })).toThrow(
      'must be a boolean',
    );
    expect(() => load({ sets: [{ package: 'a', selector: { files: 'x' } }] })).toThrow(
      'array of strings',
    );
    expect(() => load({ sets: [{ package: 'a', output: null }] })).toThrow('must be an object');
    expect(() => load({ sets: 'x' })).toThrow('"sets" must be an array');
  });

  it('requires version to be 1 when present (edge case)', () => {
    expect(() => load({ version: 2, sets: [] })).toThrow('"version" must be 1');
    expect(() => load({ version: '1', sets: [] })).toThrow('"version" must be 1');
  });

  it('validates the post command shape (adversarial/invalid)', () => {
    expect(() => load({ sets: [], postInstallCmd: 'make' })).toThrow('array of commands');
    expect(() => load({ sets: [], postInstallCmd: ['make'] })).toThrow(
      'non-empty array of strings',
    );
    expect(() => load({ sets: [], postInstallCmd: [[]] })).toThrow('non-empty array of strings');
    expect(() => load({ sets: [], postInstallCmd: [['']] })).toThrow('must not be empty');
    expect(() => load({ sets: [], postInstallCmd: null })).toThrow('array of commands');
  });

  it('rejects YAML scalars in a command with a quoting hint (edge case)', () => {
    expect(() => load({ sets: [], postInstallCmd: [['echo', 1]] })).toThrow('quote it, e.g. "1"');
  });

  it('rejects unknown keys even when sets is missing (regression)', () => {
    expect(() => load({ postExtractCmd: ['x'] })).toThrow('not a valid key');
  });

  it('returns null for an empty or absent file', () => {
    expect(load('')).toBeNull();
    expect(loadFiledistConfigFile(path.join(dir, 'missing.yml'))).toBeNull();
  });

  it('rejects post commands in a package config (security)', () => {
    expect(() => loadPackage({ sets: [], postInstallCmd: [['rm', '-rf', 'x']] })).toThrow(
      '"postInstallCmd" is not allowed in package configs',
    );
    expect(() => loadPackage({ sets: [], postUpdateCmd: [['x']] })).toThrow(
      'not allowed in package configs',
    );
  });

  it('validates package configs recursively too', () => {
    expect(() => loadPackage({ sets: [{ output: { nope: 1 } }] })).toThrow(
      '"sets[0].output.nope" is not a valid key',
    );
    expect(loadPackage({ sets: [{ output: { path: '.' } }], defaultPresets: ['a'] })).toBeTruthy();
  });

  it('keeps root-level keys when upserting package entries (regression)', async () => {
    const file = write('.filedist.yml', {
      version: 1,
      defaultPresets: ['x'],
      sets: [],
      postInstallCmd: [['a']],
    });
    await upsertFiledistConfigEntries(dir, file, [{ package: 'p@1', output: { path: 'o' } }]);
    const saved = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(saved.defaultPresets).toEqual(['x']);
    expect(saved.postInstallCmd).toEqual([['a']]);
    expect(saved.sets).toHaveLength(1);
  });

  it('adds new post commands and skips duplicates (edge case)', () => {
    const file = write('.filedist.yml', {
      version: 1,
      sets: [],
      postInstallCmd: [['a', '1']],
    });
    expect(upsertFiledistPostCmds(file, [['a', '1'], ['b']], [['b']])).toBe(true);
    expect(upsertFiledistPostCmds(file, [['a', '1'], ['b']], [['b']])).toBe(false);
    const saved = yaml.load(fs.readFileSync(file, 'utf8')) as Record<string, unknown>;
    expect(saved.postInstallCmd).toEqual([['a', '1'], ['b']]);
    expect(saved.postUpdateCmd).toEqual([['b']]);
  });

  it('writes a command shared by both lists without YAML anchors (regression)', () => {
    const file = write('.filedist.yml', { sets: [{ package: 'p' }] });
    const shared = [['node', '--version']];
    upsertFiledistPostCmds(file, shared, shared);
    const text = fs.readFileSync(file, 'utf8');
    expect(text).not.toMatch(/[&*]ref_/);
    const saved = yaml.load(text) as Record<string, unknown>;
    expect(saved.postInstallCmd).toEqual(shared);
    expect(saved.postUpdateCmd).toEqual(shared);
  });

  it('never creates the config file (edge case)', () => {
    const file = path.join(dir, 'new.yml');
    expect(upsertFiledistPostCmds(file, [['a']], [])).toBe(false);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('the repo-level yml is written in a form the loader accepts again (integration)', () => {
    const file = write('.filedist.yml', { sets: [{ package: 'p' }] });
    upsertFiledistPostCmds(file, [['cat', 'my file.txt']], [['cat', 'my file.txt']]);
    expect(loadFiledistConfigFile(file)).toMatchObject({
      postInstallCmd: [['cat', 'my file.txt']],
    });
  });
});
