---
name: _local
description: Project-local decisions for filedist: domain model and folder layout, supported platforms, extraction algorithm and growth plan. Audience is filedist contributors and AI agents.
scope-type: _local
apply-to: The filedist repository only.
valid-from: 2026-01-01
---

# _local Scope Overview

## Overview

Workspace-local decisions for filedist, a tool to publish, extract and synchronise files through npm packages or git repositories. Nothing here is shared with other contexts. Scopes listed before this one in the root index (`_core`, `agentme`) apply too, and this scope overrides them when it addresses the same topic.

## Content

- **Engineering:** the domain concepts, usage modes and source layout of filedist, and the rule that Windows, macOS and Linux are all first-class platforms.
- **Business:** the two-phase recursive extraction algorithm that every command relies on, and the market plan to grow GitHub stars by targeting AI-coder asset distribution.

## Type Indexes

- [EDRs Index](edrs/index.md) - Engineering decisions for filedist
- [BDRs Index](bdrs/index.md) - Business decisions for filedist
