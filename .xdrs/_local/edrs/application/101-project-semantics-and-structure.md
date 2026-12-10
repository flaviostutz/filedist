---
name: _local-edr-policy-101-project-semantics-and-structure
description: Documents filedist domain concepts, folder layout, usage modes and coding standards. Use when implementing or reviewing filedist code.
apply-to: filedist source code and contributors
valid-from: 2026-01-01
---

# _local-edr-policy-101: Project semantics and structure

## Context and Problem Statement

filedist is a utility for publishing, extracting, and synchronising files via npm packages. It can be used as a library, as a standalone CLI, or as a self-installable data package. Developers and AI agents need a clear reference for the domain concepts, folder layout, and coding standards that govern this project.

What are the core concepts, folder structure, usage modes, and coding standards that must be followed?

## Decision Outcome

**Documented domain model, folder layout, usage modes, and coding standards**

A single authoritative reference ensures consistent implementation decisions across the codebase.

### Details

**Core concepts**

- **Package** - A source of data files intended to be extracted into a consumer's directory. A package may be an npm package or a git repository. It may include an `filedist` configuration (in `package.json` or `.filedistrc`) describing how its files should be extracted and which other data packages it depends on.
- **Fileset** - A combination of a package spec (name + optional semver constraint) and instructions that control which files are selected (glob patterns, content regexes, presets) and how they are written to disk (output path, force, mutable, managed, gitignore, symlinks, content replacements).
- **CLI** - The command-line interface (`npx filedist`) that orchestrates extract, check, list, purge, and init operations. It can be configured via `.filedistrc`, `package.json#filedist`, or direct command-line arguments.

**Usage modes**

1. **Library** - Embed filedist in another system by importing its public API (e.g. `extract()`, `check()`, `list()`, `purge()`).
2. **Standalone CLI** - Run `npx filedist` with flags or a `.filedistrc` config file to extract data from any npm package or supported git repository.
3. **Self-installable package** - Use `filedist init` to scaffold a publishable package that bundles its own CLI entry-point so consumers run `npx <your-package>` to extract data, optionally filtered by `--presets`.

**Folder layout**

```
/lib/src                Follows agentme-edr-126 (adapters, app, shared)
  /adapters/cli/        Inbound CLI adapter (argument parsing, help text, config loading, bin entry-point)
  /adapters/connectors/ Outbound adapters: config-file, lockfile, package-source (npm/git/local), symlinks
  /app/package/         Package-level actions (install, update, remove, check, list, init) and resolution
  /app/fileset/         File-level extraction, check, diff and sync logic
  /shared/              Infrastructure-agnostic types and utilities
  /index.ts             Public API surface

/examples
  /mypackage              Self-exportable data package example
  /mypackage-consumer     Consumer of the self-exportable package
  /cli-config             CLI usage with .filedistrc configuration
  /git-sources-config     Config-file mode with git repositories as sources, including nested git recursion
  /split-set-config       Split-set pattern: same package in two sets, excluding a file in one and including it with different output config in the other, using .filedistrc
```

**Coding standards**

- Files must not exceed 400 lines. When a file grows beyond this, split related functions into separate modules.
- Apply the Template Method pattern when a function's main logic has well-defined sections individually larger than 20 lines; extract each section into its own function.
- Always keep `README.md`, unit tests, and `examples` resources in sync with implementation changes.
- Keep test files near the tested resources, with similar file name as the file that has the resource being tested. For example, `app.test.ts` with tests for resources in `app.ts`.
- Types should be declared in the same file that they are used if those types are not reused anywhere else

**Tooling**

- Use make build, make lint-fix and make test (or `make all`) by default at the end of all changes to check if everything is ok
- We use PNPM in this repo, executed through `mise exec --` inside Makefiles (agentme-edr-303); never call pnpm directly in docs or CI
