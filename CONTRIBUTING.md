# CONTRIBUTING

Thank you for being interested in helping with filedist!

## Contribution workflow

1. **Bugs** — report them as a new [Issue](https://github.com/flaviostutz/filedist/issues) describing the problem and how to reproduce it.
2. **Feature ideas and discussions** — open an Issue and explain your use case **before** starting the implementation, so the design is discussed first. Discuss design details of a specific feature in the comments of its Issue.
3. **Fixes and features** are contributed through pull requests.
4. Pull requests come from **feature branches** (from a fork or from this repository) and target `main`.
5. Keep pull requests **small** so review and discussion stay focused.
6. Reviewers and contributors use [Conventional Comments](https://conventionalcomments.org/) for review feedback (e.g. `suggestion:`, `issue:`, `question:`, `nitpick:`).

More generic questions can also be asked in a new Issue.

## Prepare your development environment

- Install [mise](https://mise.jdx.dev/) and `make` on your machine
- Git clone this repo
- Run `make setup` to install the pinned Node.js and pnpm versions
- Run `make build` to build the project
- Use preferably VSCode with the ESLint plugin installed so linting with auto fix is available

## Common tasks

Use make targets for all tasks (they are the same that are run in the pipelines). Never call `pnpm`/`npm` scripts directly.

```sh
make build
make lint
make test
make all        # build + lint + test
```

Before opening a PR make sure `make all` passes, and keep `README.md`, unit tests and `examples/` in sync with your change.

## Pipeline and publishing to NPM

- Every PR and every push to `main` runs build, lint and tests (see `.github/workflows/ci.yml`)
- Your PR will only be analysed after a successful pipeline run
- When a new tag is created a GitHub pipeline publishes a release to the NPM registry
