SHELL := /bin/bash

# `all` (build, lint, test) is the default target
all: build lint test

setup:
	@echo ">>> root: setup tools"
	mise install

publish:
	@echo ">>> root: publish lib"
	make -C lib publish

prepare: setup

bump-xdrs:
	@echo ">>> root: update xdrs"
	mise exec -- npx -y filedist@latest update

# Delegate every other target to /lib then /examples
%:
	@echo ''
	@echo '>>> Running /lib:$@...'
	@make -C lib $@
	@echo ''

	@# Building /examples is important as it simulates the usage of the lib as external
	@# so that is get problems with Lambda bundling, which is sensitive when distributing libs
	@echo ''
	@echo '>>> Running /examples:$@...'
	@echo ''
	@STAGE=dev make -C examples $@
