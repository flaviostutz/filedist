# cli-config

This example demonstrates using **filedist** via a local configuration file rather than passing
`--packages` on every command. It shows that `filedist install`, `filedist check`, and `filedist purge`
all work without `--packages` when a configuration is detected automatically.

## How it works

When `--packages` is omitted from an `extract`, `check`, or `purge` command, the `filedist` CLI
searches for a configuration using [cosmiconfig](https://github.com/cosmiconfig/cosmiconfig) in the
following order (starting from the current working directory):

| Location | Format |
|---|---|
| `package.json` → `"filedist"` key | JSON object with `"sets"` array |
| `.filedistrc` | JSON or YAML object with `"sets"` array |
| `.filedistrc.json` | JSON object with `"sets"` array |
| `.filedistrc.yaml` / `.filedist.yml` | YAML object with `"sets"` array |
| `filedist.config.js` | CommonJS module exporting object with `sets` array |

Each entry in the `sets` array supports the same fields as a data-package `"filedist.sets"` array entry.

## Configuration approaches

### Option A – package.json

```json
{
  "name": "my-project",
  "filedist": {
    "defaultPresets": ["basic"],
    "postInstallCmd": [["node", "myPostExtract.js"]],
    "sets": [
      {
        "package": "mypackage",
        "outputDir": "output",
        "files": ["docs/**", "data/**"]
      }
    ]
  }
}
```

### Option B – .filedistrc

```json
{
  "defaultPresets": ["basic"],
  "postInstallCmd": [["node", "myPostExtract.js"]],
  "sets": [
    {
      "package": "mypackage",
      "outputDir": "output",
      "files": ["docs/**", "data/**"]
    }
  ]
}
```

## Running the example

```bash
# installs dependencies (requires mypackage/ to be built first)
make install

# extracts files – no --packages argument needed; defaultPresets=["basic"] is applied
pnpm exec filedist install

# verifies local files are in sync
pnpm exec filedist check

# removes all managed files
pnpm exec filedist purge

# lists all preset tags defined in the configuration
pnpm exec filedist presets
```

This example also configures `postInstallCmd` so every successful non-dry-run install runs
`node myPostExtract.js` (no shell, no extra arguments) and writes `output/lastUpdated`.
Commands can also be added from the CLI, e.g. `filedist install --post-cmd "node --version"`,
which runs the command and saves it to `postInstallCmd` and `postUpdateCmd` in `.filedist.yml`.

## Presets

Entries can be tagged with `presets` so that only a subset is processed when `--presets` is given:

```json
{
  "defaultPresets": ["basic"],
  "sets": [
    { "package": "mypackage", "presets": ["basic"], "output": { "path": "output" } },
    { "package": "eslint@8",              "presets": ["extra"],  "output": { "path": "output/eslint", "managed": false } }
  ]
}
```

```bash
# list available preset tags
pnpm exec filedist presets
# → basic
# → extra

# extract using the configured default preset set (same effect as --presets basic)
pnpm exec filedist install

# override the configured default and run a different preset set
pnpm exec filedist install --presets extra

# ignore the configured default and process all configured entries
pnpm exec filedist install --all

# check using the configured default preset set
pnpm exec filedist check
```

When `defaultPresets` is defined at the root of the config, `extract`, `check`, and `purge`
behave as if those tags had been passed via `--presets`. Passing `--presets` explicitly overrides
the configured default for that one invocation. Passing `--all` bypasses `defaultPresets`
entirely for that command.

> **`presets` vs `selector.presets`**
>
> - **`sets[].presets`** — tags **this entry**. When a consumer runs `--presets basic`, only entries
>   tagged `basic` are processed. This is what `filedist presets` lists.
>
> - **`sets[].selector.presets`** — filters which of the **target package's own** `filedist.sets` are
>   recursively extracted. If `mypackage` itself has an `filedist.sets` array with its own
>   preset tags, you can control which of those inner sets are pulled by setting `selector.presets` on
>   the entry that references it.

## Running the integration test

This `make` target is a maintainer integration workflow and requires a bash-compatible environment such as macOS, Linux, or WSL/Git Bash on Windows.

```bash
make test
```

This runs the full test cycle twice – once reading the configuration from `package.json` and once
from a temporary `.filedistrc` file – to verify that both configuration sources work correctly.

## Entry format reference

Each entry supports the same fields as a data-package `"filedist.sets"` array entry:

| Field | Type | Description |
|---|---|---|
| `defaultPresets` | `string[]` | Root-level preset fallback used by `extract`, `check`, and `purge` when `--presets` is omitted |
| `postInstallCmd` | `string[][]` | Root-level commands (each an argv array) run in order after a successful non-dry-run `install` |
| `postUpdateCmd` | `string[][]` | Root-level commands (each an argv array) run in order after a successful non-dry-run `update` |
| `package` | `string` | Package name/spec to extract from (e.g. `"my-pkg"` or `"my-pkg@^1.0.0"`) |
| `output.path` | `string` | Directory to extract files into (relative to cwd) |
| `selector.files` | `string[]` | Glob patterns to filter which files are extracted |
| `presets` | `string[]` | Optional preset tags for filtering with `--presets` |
| `output.force` | `boolean` | Overwrite existing files |
| `output.mutable` | `boolean` | Skip files that already exist; mark extracted files as mutable (check ignores content changes) |
| `output.gitignore` | `boolean` | Manage `.gitignore` (default: `true`) |
| `output.managed` | `boolean` | Write with `.filedist` marker (default: `true`). Set to `false` to skip tracking |
| `output.readonly` | `boolean` | Set extracted files to read-only on disk (default: `false`) |
| `output.dryRun` | `boolean` | Simulate without writing |
| `silent` | `boolean` | Suppress per-file output |
| `verbose` | `boolean` | Print detailed progress |
