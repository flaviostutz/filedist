SHELL := /bin/bash

all: build lint test

setup:
	@echo ">>> lib: setup tools"
	mise install

install:
	@echo ">>> lib: install dependencies"
	mise exec -- pnpm install --frozen-lockfile --config.dedupe-peer-dependents=false

build-module: install
	@echo ">>> lib: compile typescript"
	@# dist and the incremental build state must be removed together, otherwise tsc skips emitting
	@mise exec -- node -e "for (const d of ['dist', '.cache/tsbuildinfo']) require('node:fs').rmSync(d, { recursive: true, force: true })"

	@# Don't bundle so internal constructs continue working on clients
	mise exec -- pnpm exec tsc --outDir dist

	@# remove all tests from distribution
	@-find ./dist \( -regex '.*\.test\..*' -o -regex '.*__tests.*' \) -exec rm -rf {} \; 2> /dev/null

build: build-module
	@echo ">>> lib: pack for examples"
	@# Create pack to be used by examples app to simulate real usage of the lib
	mise exec -- pnpm pack --pack-destination dist

lint:
	@echo ">>> lib: lint"
	@# eslint 9 flat config has no cache option in the config file, so the location is set here
	mise exec -- pnpm exec eslint ./src --cache --cache-location .cache/eslint
	@# FIXME migrate to upgraded eslint rules and re-enable this check
	@# mise exec -- pnpm audit --audit-level high

lint-fix:
	@echo ">>> lib: lint and fix"
	mise exec -- pnpm exec eslint ./src --cache --cache-location .cache/eslint --fix

test:
	@echo ">>> lib: unit tests"
	mise exec -- pnpm exec jest --verbose --coverage

test-watch:
	@echo ">>> lib: watch tests"
	mise exec -- pnpm exec jest --watch

clean:
	@echo ">>> lib: clean"
	@mise exec -- node -e "for (const d of ['node_modules','dist','.cache']) require('node:fs').rmSync(d, { recursive: true, force: true })"

publish:
	@echo ">>> lib: publish to npm"
	mise exec -- npx -y monotag@1.26.0 current --bump-action=latest --prefix=
	@VERSION=$$(mise exec -- node -p "require('./package.json').version"); \
	if echo "$$VERSION" | grep -q '-'; then \
		TAG=$$(echo "$$VERSION" | sed 's/[0-9]*\.[0-9]*\.[0-9]*-\([a-zA-Z][a-zA-Z0-9]*\).*/\1/'); \
		echo "Prerelease version $$VERSION detected, publishing with --tag $$TAG to avoid it being 'latest'"; \
		mise exec -- npm publish --no-git-checks --provenance --tag "$$TAG" --access public; \
	else \
		mise exec -- npm publish --no-git-checks --provenance --access public; \
	fi
