SHELL := /bin/bash

all: clean build test
	@echo ">>> mypackage: all"

lint:
	@echo ">>> mypackage: lint"
	@echo "mypackage has no lint. Ignoring."

test:
	@echo ">>> mypackage: test"
	@echo "mypackage has no tests. Ignoring"

install:
	@echo ">>> mypackage: install"
	cp -f package.json.orig package.json
	# replace the dependency with the local package
	mise exec -- pnpm add filedist@file:../../lib/dist/filedist-0.0.1.tgz
	@# update local tar gz checksum
	mise exec -- pnpm install

build: install
	@echo ">>> mypackage: build"
	# initialize filedist package with local files to be shared
	mise exec -- pnpm exec filedist init --files ".configs/**/*,docs/**/*,data/**/*" --package-config mypackage.yml

	# use custom package sets
	cp -f .filedist-package.yml.orig .filedist-package.yml

	mise exec -- pnpm pack --pack-destination dist

# Smoke build for CI on Windows: only packs the already initialised data package
build-windows:
	@echo ">>> mypackage: build-windows"
	cp -f package.json.orig package.json
	mise exec -- pnpm install --no-frozen-lockfile
	mise exec -- pnpm exec filedist init --files ".configs/**/*,docs/**/*,data/**/*" --package-config mypackage.yml
	cp -f .filedist-package.yml.orig .filedist-package.yml
	mise exec -- node -e "require('node:fs').rmSync('dist', { recursive: true, force: true })"
	mise exec -- pnpm pack --pack-destination dist

clean:
	@echo ">>> mypackage: clean"
	@rm -rf node_modules
	@rm -rf dist
	@rm -rf lib
	@rm -rf bin
	@rm -f package.json
	@rm -f pnpm-lock.yaml
	@rm -f .filedist-package.yml

