#!/usr/bin/env node
/**
 * Example post-install script for the cli-config example.
 *
 * filedist runs this script (via postInstallCmd in .filedist.yml) after a successful
 * non-dry-run install. It is started exactly as written, without a shell and without
 * extra arguments, with its cwd set to the directory where filedist runs.
 *
 * It writes an "output/lastUpdated" file recording the ISO timestamp of the last
 * successful install.
 */

'use strict';

const fs = require('fs');
const path = require('path');

console.log('Post-install: running', path.basename(__filename));

const baseDir = process.cwd();
const outputDir = path.join(baseDir, 'output');
const file = path.join(outputDir, 'lastUpdated');

fs.mkdirSync(outputDir, { recursive: true });
fs.writeFileSync(file, new Date().toISOString() + '\n');

console.log(`Post-install: wrote ${path.relative(process.cwd(), file)}`);
