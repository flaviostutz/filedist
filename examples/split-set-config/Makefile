SHELL := /bin/bash

all: clean build test
	@echo ">>> split-set-config: all"

lint:
	@echo ">>> split-set-config: lint"
	@echo "split-set-config has no lint. Ignoring."

build: install
	@echo ">>> split-set-config: build"

install:
	@echo ">>> split-set-config: install"
	# copy local relative dependencies (required by local filedist package)
	mkdir -p ../lib/dist
	cp ../../lib/dist/filedist-0.0.1.tgz ../lib/dist/
	cp -f package.json.orig package.json

	mise exec -- pnpm add filedist@file:../lib/dist/filedist-0.0.1.tgz
	mise exec -- pnpm add mypackage@file:../mypackage/dist/mypackage-1.0.0.tgz
	mise exec -- pnpm install --no-frozen-lockfile

test:
	@echo ">>> split-set-config: test"
	@echo ""
	@echo ">>>> split-set-config"
	@rm -rf output
	@cp -f myconfig.yml.orig myconfig.yml

	# --- Test 1: split-set extraction from myconfig.yml (no 'filedist' key in package.json) ---
	# Set 1 extracts .configs/** and docs/** but EXCLUDES .configs/database.config.json
	# Set 2 extracts ONLY .configs/database.config.json as managed=false with mutable
	mise exec -- pnpm exec filedist install --config myconfig.yml
	test -e output/.configs/app.config.json
	test -e output/docs/README.md
	test -e output/docs/adrs/adr-001-sample1.md
	# The separately-configured file is also extracted (from set 2)
	test -e output/.configs/database.config.json
	# check .gitignore
	grep -e ".configs/app.config.json" output/.gitignore
	! grep -e "output/.configs/database.config.json" output/.gitignore
	# check: all managed files should be in sync
	mise exec -- pnpm exec filedist check --config myconfig.yml

	# temper with managed file and check should fail
	chmod +w output/docs/adrs/adr-001-sample1.md
	echo "custom local content" > output/docs/adrs/adr-001-sample1.md
	! mise exec -- pnpm exec filedist check --config myconfig.yml

	# restore the file and check should pass again
	mise exec -- pnpm exec filedist install --config myconfig.yml
	mise exec -- pnpm exec filedist check --config myconfig.yml

	# --- Test 2: mutable prevents overwriting a pre-existing file ---
	# Overwrite the managed=false file with custom content (it is not read-only, being managed=false)
	echo "custom local content" > output/.configs/database.config.json
	# Re-extract (without purge): Set 2 sees the file already exists and skips it
	mise exec -- pnpm exec filedist install --config myconfig.yml
	# Custom content must be preserved — mutable skips extraction when file exists
	grep -q "custom local content" output/.configs/database.config.json

	# check: all managed files should be in sync (database.config.json is drifted, but is managed=false)
	mise exec -- pnpm exec filedist check --config myconfig.yml

	# --- Test 3: purge removes managed files but leaves the managed=false file behind ---
	mise exec -- pnpm exec filedist remove --all --config myconfig.yml
	# managed files are removed
	test ! -e output/.configs/app.config.json
	test ! -e output/docs/README.md
	test ! -e output/conf/globals.js
	# database.config.json is managed=false, so it survives purge
	test -e output/.configs/database.config.json
	# config and lock files are deleted after successful --all removal
	test ! -e myconfig.yml
	test ! -e myconfig.lock

	# restore config and re-install to verify round-trip
	cp -f myconfig.yml.orig myconfig.yml
	mise exec -- pnpm exec filedist install --config myconfig.yml
	mise exec -- pnpm exec filedist check --config myconfig.yml

	@echo "All split-set config tests passed"

clean:
	@echo ">>> split-set-config: clean"
	@rm -rf node_modules
	@rm -rf output
	@rm -f package.json
	@rm -f pnpm-lock.yaml
	@rm -f myconfig.yml
	@rm -f myconfig.lock
