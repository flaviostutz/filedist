import {
  ContentReplacementConfig,
  FiledistConfig,
  FiledistExtractEntry,
  OutputConfig,
  SelectorConfig,
  SymlinkConfig,
} from '../../../shared/types';

/**
 * Declarative schema for .filedist.yml / .filedist-package.yml.
 * Every schema is typed against the corresponding type in types.ts, so adding or
 * removing an option there fails compilation until the schema is updated.
 */
type Rule =
  | { kind: 'string' }
  | { kind: 'boolean' }
  | { kind: 'stringArray' }
  | { kind: 'object'; props: Schema }
  | { kind: 'objectArray'; props: Schema }
  | { kind: 'postCmds' }
  | { kind: 'version' };

type Schema = Record<string, Rule>;

const STRING: Rule = { kind: 'string' };
const BOOLEAN: Rule = { kind: 'boolean' };
const STRING_ARRAY: Rule = { kind: 'stringArray' };

const SYMLINK_SCHEMA: Record<keyof SymlinkConfig, Rule> = {
  source: STRING,
  target: STRING,
};

const CONTENT_REPLACEMENT_SCHEMA: Record<keyof ContentReplacementConfig, Rule> = {
  files: STRING,
  match: STRING,
  replace: STRING,
};

const OUTPUT_SCHEMA: Record<keyof OutputConfig, Rule> = {
  path: STRING,
  force: BOOLEAN,
  mutable: BOOLEAN,
  gitignore: BOOLEAN,
  managed: BOOLEAN,
  readonly: BOOLEAN,
  noSync: BOOLEAN,
  dryRun: BOOLEAN,
  symlinks: { kind: 'objectArray', props: SYMLINK_SCHEMA },
  contentReplacements: {
    kind: 'objectArray',
    props: CONTENT_REPLACEMENT_SCHEMA,
  },
};

// filePatternGroups is internal (set during recursive merges) and not valid in a file.
const SELECTOR_SCHEMA: Record<Exclude<keyof SelectorConfig, 'filePatternGroups'>, Rule> = {
  basedir: STRING,
  files: STRING_ARRAY,
  exclude: STRING_ARRAY,
  contentRegexes: STRING_ARRAY,
  presets: STRING_ARRAY,
  upgrade: BOOLEAN,
};

const ENTRY_SCHEMA: Record<keyof FiledistExtractEntry, Rule> = {
  package: STRING,
  output: { kind: 'object', props: OUTPUT_SCHEMA },
  selector: { kind: 'object', props: SELECTOR_SCHEMA },
  presets: STRING_ARRAY,
  silent: BOOLEAN,
  verbose: BOOLEAN,
};

const CONSUMER_ROOT_SCHEMA: Record<keyof FiledistConfig, Rule> = {
  version: { kind: 'version' },
  sets: { kind: 'objectArray', props: ENTRY_SCHEMA },
  defaultPresets: STRING_ARRAY,
  postInstallCmd: { kind: 'postCmds' },
  postUpdateCmd: { kind: 'postCmds' },
};

const PACKAGE_ROOT_SCHEMA: Schema = Object.fromEntries(
  Object.entries(CONSUMER_ROOT_SCHEMA).filter(
    ([key]) => key !== 'postInstallCmd' && key !== 'postUpdateCmd',
  ),
);

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function checkObject(value: unknown, props: Schema, path: string, isPackage: boolean): void {
  if (!isObject(value)) throw new Error(`"${path || 'the file content'}" must be an object`);
  for (const [key, child] of Object.entries(value)) {
    const childPath = path ? `${path}.${key}` : key;
    const rule = props[key];
    if (!rule) {
      if (isPackage && path === '' && (key === 'postInstallCmd' || key === 'postUpdateCmd')) {
        throw new Error(
          `"${key}" is not allowed in package configs (.filedist-package.yml); ` +
            `post commands can only be set in the consuming project's .filedist.yml`,
        );
      }
      throw new Error(`"${childPath}" is not a valid key`);
    }
    checkValue(child, rule, childPath, isPackage);
  }
}

function checkPostCmds(value: unknown, path: string): void {
  if (!Array.isArray(value)) {
    throw new Error(
      `"${path}" must be an array of commands, each an array of strings, ` +
        `for example [["node", "scripts/verify.js"]]. Shell strings are not supported`,
    );
  }
  for (const [i, cmd] of value.entries()) {
    const cmdPath = `${path}[${i}]`;
    if (!Array.isArray(cmd) || cmd.length === 0) {
      throw new Error(
        `"${cmdPath}" must be a non-empty array of strings: the executable followed by its arguments`,
      );
    }
    for (const [j, part] of cmd.entries()) {
      if (typeof part !== 'string') {
        throw new Error(
          `"${cmdPath}[${j}]" must be a string (got ${JSON.stringify(part)}); ` +
            `quote it, e.g. "${String(part)}"`,
        );
      }
    }
    if (cmd[0] === '') throw new Error(`"${cmdPath}[0]" (the executable) must not be empty`);
  }
}

function checkValue(value: unknown, rule: Rule, path: string, isPackage: boolean): void {
  switch (rule.kind) {
    case 'string':
      if (typeof value !== 'string') throw new Error(`"${path}" must be a string`);
      return;
    case 'boolean':
      if (typeof value !== 'boolean') throw new Error(`"${path}" must be a boolean`);
      return;
    case 'version':
      if (value !== 1) throw new Error(`"${path}" must be 1`);
      return;
    case 'stringArray':
      if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) {
        throw new Error(`"${path}" must be an array of strings`);
      }
      return;
    case 'postCmds':
      checkPostCmds(value, path);
      return;
    case 'object':
      checkObject(value, rule.props, path, isPackage);
      return;
    case 'objectArray':
      if (!Array.isArray(value)) throw new Error(`"${path}" must be an array`);
      for (const [i, item] of value.entries())
        checkObject(item, rule.props, `${path}[${i}]`, isPackage);
  }
}

/**
 * Validate a parsed filedist config (first error only).
 * Throws Error("Invalid filedist config at <source>: <problem>").
 * @param isPackage true for .filedist-package.yml, which may not declare post commands.
 */
export function validateConfigSchema(
  parsed: unknown,
  sourceLabel: string,
  isPackage: boolean,
): void {
  try {
    checkObject(parsed, isPackage ? PACKAGE_ROOT_SCHEMA : CONSUMER_ROOT_SCHEMA, '', isPackage);
  } catch (error) {
    throw new Error(`Invalid filedist config at ${sourceLabel}: ${(error as Error).message}`);
  }
}
