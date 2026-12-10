SHELL := /bin/bash

all: clean build test
	@echo ">>> cli-config: all"

lint:
	@echo ">>> cli-config: lint"
	@echo "cli-config has no lint. Ignoring."

build: install
	@echo ">>> cli-config: build"

install:
	@echo ">>> cli-config: install"
	# copy local relative dependencies (required by local filedist package)
	mkdir -p ../lib/dist
	cp ../../lib/dist/filedist-0.0.1.tgz ../lib/dist/
	cp -f package.json.orig package.json

	mise exec -- pnpm add filedist@file:../lib/dist/filedist-0.0.1.tgz
	mise exec -- pnpm install --no-frozen-lockfile

test:
	@echo ">>> cli-config: test"
	@echo ""
	@echo ">>>> cli-config"
	@rm -rf output
	cp -f .filedist.yml.orig .filedist.yml

	# --- Test 1: config from .filedist.yml ---
	# extract entries from .filedist.yml
	# and applies defaultPresets=["basic"]
	mise exec -- pnpm exec filedist install
	mise exec -- node ../../.github/scripts/check-cli-config-symlinks.cjs
	test ! -e output/eslint/conf/globals.js
	test -e output/lastUpdated

	# check without --packages: reads entries from .filedist.yml
	mise exec -- pnpm exec filedist check

	# check detects symlink drift and extract repairs it
	@retarget_symlink() { \
		link_path="$$1"; \
		target_path="$$2"; \
		rm -f "$$link_path"; \
		ln -s "$$(cd "$$(dirname "$$target_path")" && pwd -P)/$$(basename "$$target_path")" "$$link_path"; \
	}; \
	retarget_symlink output/data-symlink/user1.json output/docs/README.md
	! mise exec -- pnpm exec filedist check
	mise exec -- pnpm exec filedist install
	mise exec -- node ../../.github/scripts/check-cli-config-symlinks.cjs

	# remove entries from lockfile
	mise exec -- pnpm exec filedist remove --all
	test ! -e output/docs/README.md
	test ! -e output/data/users-dataset/user1.json
	test ! -e output/data-symlink/user1.json
	test ! -e output/data-symlink/users-dataset
	test -e output/lastUpdated
	test ! -e .filedist.yml
	test ! -e .filedist.lock

	# --- Test 2: explicit --presets overrides defaultPresets ---
	cp -f .filedist.yml.orig .filedist.yml
	rm -rf output
	mise exec -- pnpm exec filedist install --presets "nested-eslint"
	test -e output/nested-eslint/conf/globals.js
	test ! -e output/docs/adrs/adr-001-sample1.md
	test ! -e output/data/users-dataset/user1.json
	test -e output/lastUpdated
	mise exec -- pnpm exec filedist check --presets "nested-eslint"
	mise exec -- pnpm exec filedist remove --all
	test ! -e output/nested-eslint/conf/globals.js
	test ! -e .filedist.yml
	test ! -e .filedist.lock

	# --- Test 3: presets command lists all preset tags ---
	cp -f .filedist.yml.orig .filedist.yml
	rm -rf output
	mise exec -- pnpm exec filedist presets | grep -x "basic"
	mise exec -- pnpm exec filedist presets | grep -x "extra"
	mise exec -- pnpm exec filedist presets | grep -x "nested-eslint"

	# --- Test 4: --all ignores defaultPresets and processes every configured entry ---
	cp -f .filedist.yml.orig .filedist.yml
	rm -f .filedist.lock
	rm -rf output
	mise exec -- pnpm exec filedist install --all
	mise exec -- node ../../.github/scripts/check-cli-config-symlinks.cjs
	test -e output/eslint/conf/globals.js
	test -e output/nested-eslint/conf/globals.js
	mise exec -- pnpm exec filedist check --all
	mise exec -- pnpm exec filedist remove --all
	test ! -e output/docs/README.md
	test ! -e output/data/users-dataset/user1.json
	test ! -e output/data-symlink/user1.json
	test ! -e output/data-symlink/users-dataset
	test ! -e output/nested-eslint/conf/globals.js
	test ! -e .filedist.yml
	test ! -e .filedist.lock

	# --- Test 5: remove only a specific package leaves other packages' files intact ---
	cp -f .filedist.yml.orig .filedist.yml
	rm -f .filedist.lock
	rm -rf output
	mise exec -- pnpm exec filedist install --all
	test -e output/eslint/conf/globals.js
	test -e output/docs/README.md
	test -e output/data/users-dataset/user1.json
	test -e output/nested-eslint/conf/globals.js
	# remove only mypackage sets; eslint@8 files must survive
	mise exec -- pnpm exec filedist remove mypackage
	test ! -e output/docs/README.md
	test ! -e output/data/users-dataset/user1.json
	test ! -e output/nested-eslint/conf/globals.js
	test -e output/eslint/conf/globals.js

	# --- Test 6: selector.basedir scopes file extraction to a subdirectory ---
	# With basedir: 'conf' on eslint@8, files are enumerated from <pkg>/conf/
	# and placed in the output WITHOUT the 'conf/' prefix.
	rm -f .filedist.lock
	rm -rf output
	printf 'sets:\n  - package: eslint@8\n    selector:\n      basedir: conf\n      files:\n        - "**"\n    output:\n      path: output/basedir-test\n      gitignore: false\n' > .filedist.yml
	mise exec -- pnpm exec filedist install
	test -e output/basedir-test/globals.js
	test ! -e output/basedir-test/conf/globals.js
	mise exec -- pnpm exec filedist check
	mise exec -- pnpm exec filedist remove --all
	test ! -e output/basedir-test/globals.js
	test ! -e .filedist.yml
	test ! -e .filedist.lock

	# --- Test 7: --post-cmd runs, is saved to the yml, and a failing command sets the exit code ---
	rm -f .filedist.lock
	rm -rf output
	printf 'sets:\n  - package: eslint@8\n    output:\n      path: output/post-test\n      gitignore: false\n' > .filedist.yml
	mise exec -- pnpm exec filedist install --post-cmd "node --version"
	grep -q -e '--version' .filedist.yml
	grep -q 'postInstallCmd' .filedist.yml
	grep -q 'postUpdateCmd' .filedist.yml
	# the same command again does not add a duplicate entry (one per list)
	mise exec -- pnpm exec filedist install --post-cmd "node --version"
	test "$$(grep -c -e '--version' .filedist.yml)" = "2"
	# a command saved by install runs on a later plain update, read back from .filedist.yml
	@rm -f output/post-test/update-ran.txt
	mise exec -- pnpm exec filedist install --post-cmd "node -e \"require('fs').writeFileSync('output/post-test/update-ran.txt','x')\""
	@rm -f output/post-test/update-ran.txt
	mise exec -- pnpm exec filedist update --upgrade=false
	test -e output/post-test/update-ran.txt
	# a failing post command exits with its own code and the installed files are kept
	@code=0; mise exec -- pnpm exec filedist install --post-cmd 'node -e "process.exit(3)"' || code=$$?; \
		test "$$code" -eq 3
	test -d output/post-test
	# shell syntax is rejected
	! mise exec -- pnpm exec filedist install --post-cmd "node --version && node --version"
	mise exec -- pnpm exec filedist remove --all
	test ! -e .filedist.yml
	test ! -e .filedist.lock

	@echo "All config-file mode tests passed"

# Smoke test for CI on Windows: install, symlink and check only
test-windows:
	@echo ">>> cli-config: test-windows"
	cp -f package.json.orig package.json
	cp -f .filedist.yml.orig .filedist.yml
	mise exec -- pnpm add filedist@file:../../lib/dist/filedist-0.0.1.tgz
	mise exec -- pnpm add mypackage@file:../mypackage/dist/mypackage-1.0.0.tgz
	mise exec -- pnpm install --no-frozen-lockfile
	mise exec -- pnpm exec filedist install
	mise exec -- node ../../.github/scripts/check-cli-config-symlinks.cjs
	mise exec -- pnpm exec filedist check

clean:
	@echo ">>> cli-config: clean"
	@rm -rf node_modules
	@rm -rf output
	@rm -f package.json
	@rm -f pnpm-lock.yaml
	@rm -f .filedist.lock
	@rm -f .filedist.yml
