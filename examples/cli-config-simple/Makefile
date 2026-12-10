SHELL := /bin/bash

all: clean build test
	@echo ">>> cli-config-simple: all"

lint:
	@echo ">>> cli-config-simple: lint"
	@echo "cli-config-simple has no lint. Ignoring."

build: install
	@echo ">>> cli-config-simple: build"

install:
	@echo ">>> cli-config-simple: install"
	# copy local relative dependencies (required by local filedist package)
	mkdir -p ../lib/dist
	cp ../../lib/dist/filedist-0.0.1.tgz ../lib/dist/
	cp package.json.orig package.json

	mise exec -- pnpm add filedist@file:../lib/dist/filedist-0.0.1.tgz
	mise exec -- pnpm install --no-frozen-lockfile

test:
	@echo ">>> cli-config-simple: test"
	@echo ""
	@echo ">>>> cli-config-simple"
	@rm -rf output
	@rm -f .filedist.lock
	@rm -f .filedist.yml
	@rm -f .mytest.lock
	@rm -f .mytest.yml

	# Nothing will be installed (no config file yet and no package in cli args)
	! mise exec -- pnpm exec filedist install

	# install eslint with pinned version 8.0.0
	test ! -e .filedist.yml
	test ! -e .filedist.lock
	test ! -e output/eslint/README.md
	mise exec -- pnpm exec filedist install eslint@8.0.0 --files README.md,package.json --output output/eslint
	test -e .filedist.yml
	test -e .filedist.lock
	test -e output/eslint/README.md
	grep "8.0.0" output/eslint/package.json

	# change eslint to version range ^8.0.0
	mise exec -- pnpm exec filedist install eslint@^8.0.0 --files README.md,package.json --output output/eslint
	grep "eslint@^8.0.0" .filedist.yml
	grep "8.0.0" output/eslint/package.json

	# bump package to latest version possible 8.5.7
	mise exec -- pnpm exec filedist update
	grep "eslint@^8.0.0: 8.57.1" .filedist.lock
	grep "8.57.1" output/eslint/package.json

	# install chalk package
	mise exec -- pnpm exec filedist install chalk@4 --files README.md,package.json --output output/chalk
	grep "eslint@^8.0.0" .filedist.yml
	grep "chalk@4" .filedist.yml
	grep "eslint@^8.0.0: 8.57.1" .filedist.lock
	grep "chalk@4: 4.1.2" .filedist.lock
	grep "8.57.1" output/eslint/package.json
	grep "4.1.2" output/chalk/package.json

	# remove eslint
	mise exec -- pnpm exec filedist remove eslint
	! grep "eslint@^8.0.0" .filedist.yml
	! grep "eslint@^8.0.0: 8.57.1" .filedist.lock
	! grep "8.57.1" output/eslint/package.json
	test ! -e output/eslint/package.json
	grep "chalk@4" .filedist.yml
	grep "4.1.2" output/chalk/package.json

	mise exec -- pnpm exec filedist update
	grep "chalk@4" .filedist.yml
	grep "4.1.2" output/chalk/package.json

	# use a second parallel file config
	rm -f .mytest.lock
	rm -f .mytest.yml
	mise exec -- pnpm exec filedist install eslint@^8.0.0 --config .mytest.yml --files README.md,package.json --output output/eslint2
	grep "eslint@^8.0.0" .mytest.yml
	grep "8.57.1" output/eslint2/package.json
	grep "eslint@^8.0.0: 8.57.1" .mytest.lock
	mise exec -- pnpm exec filedist check --config .mytest.yml

	# check if one config doesn't affect the other
	test -e output/chalk/package.json
	test -e output/eslint2/package.json
	mise exec -- pnpm exec filedist remove --config .mytest.yml --all
	test ! -e output/eslint2/package.json
	test -e output/chalk/package.json
	test ! -e .mytest.yml
	test ! -e .mytest.lock
	mise exec -- pnpm exec filedist check

	mise exec -- pnpm exec filedist remove --all
	test ! -e .filedist.yml
	test ! -e .filedist.lock
	! grep "8.57.1" output/eslint/package.json
	! grep "4.1.2" output/chalk/package.json
	test ! -e output/eslint/README.md
	test ! -e output/chalk/README.md

	# --- Test: update picks up new sets added to config after last install ---
	# Install only eslint; lockfile.sets = [eslint]
	mise exec -- pnpm exec filedist install eslint@^8.0.0 --files README.md,package.json --output output/eslint
	test -e output/eslint/README.md
	test ! -e output/chalk/package.json
	# Add chalk to the config WITHOUT running install (simulates user editing config)
	printf '\n  - package: chalk@4\n    selector:\n      files:\n        - README.md\n        - package.json\n    output:\n      path: output/chalk\n      gitignore: false\n' >> .filedist.yml
	grep "chalk@4" .filedist.yml
	# update should read entries from config (not lockfile) and install chalk too
	mise exec -- pnpm exec filedist update
	test -e output/chalk/package.json
	grep "chalk@4: 4.1.2" .filedist.lock
	mise exec -- pnpm exec filedist remove --all
	test ! -e .filedist.yml
	test ! -e .filedist.lock

	@echo "All cli-config-simple tests passed"

clean:
	@echo ">>> cli-config-simple: clean"
	@rm -rf node_modules
	@rm -rf output
	@rm -f package.json
	@rm -f pnpm-lock.yaml
	@rm -f .filedist.lock
	@rm -f .filedist.yml
	@rm -f .mytest.lock
	@rm -f .mytest.yml
