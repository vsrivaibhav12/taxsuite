#!/usr/bin/env node
/**
 * Fails when packages/api-client/src/schema.d.ts has drifted from
 * api/openapi.yaml. The committed types must be regenerated with
 * `pnpm generate:api`, never edited by hand.
 *
 *   pnpm check:api-client
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const committed = path.join(root, 'packages/api-client/src/schema.d.ts');
const generated = path.join(os.tmpdir(), `taxsuite-schema-${process.pid}.d.ts`);

const apiClientRequire = createRequire(path.join(root, 'packages/api-client/package.json'));
const cli = path.join(
  path.dirname(apiClientRequire.resolve('openapi-typescript/package.json')),
  'bin/cli.js',
);

let same = false;
try {
  const result = spawnSync(
    process.execPath,
    [cli, path.join(root, 'api/openapi.yaml'), '-o', generated],
    {
      cwd: root,
      stdio: 'inherit',
    },
  );
  if (result.status !== 0 || !existsSync(generated)) {
    console.error('api-client check: openapi-typescript failed');
    process.exit(1);
  }
  same = readFileSync(committed, 'utf8') === readFileSync(generated, 'utf8');
} finally {
  rmSync(generated, { force: true });
}

if (!same) {
  console.error(
    'api-client check: packages/api-client/src/schema.d.ts is stale. Run `pnpm generate:api` and commit the result.',
  );
  process.exit(1);
}

console.log('api-client check: generated schema matches api/openapi.yaml');
