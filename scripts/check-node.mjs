#!/usr/bin/env node
/**
 * Fails when the running Node.js is older than the root package.json `engines.node`
 * floor, and prints the runtime versions that verification will be recorded against.
 *
 *   pnpm check:node
 */
import { spawnSync } from 'node:child_process';
import { assertSupportedNode } from './lib/node-support.mjs';

const { current, minimum } = assertSupportedNode();
const pnpm = spawnSync('pnpm --version', { shell: true, encoding: 'utf8' });
console.log(
  `node ${current} (requires >= ${minimum}); pnpm ${(pnpm.stdout ?? '').trim() || 'unknown'}`,
);
