import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { checkNode, compareVersions, parseVersion, requiredNodeRange } from './node-support.mjs';

function packageWith(engines) {
  const dir = mkdtempSync(path.join(tmpdir(), 'node-support-'));
  const file = path.join(dir, 'package.json');
  writeFileSync(file, JSON.stringify({ engines }));
  return file;
}

test('parses and compares versions numerically, not as text', () => {
  assert.deepEqual(parseVersion('v22.12.0'), [22, 12, 0]);
  assert.equal(compareVersions([22, 9, 0], [22, 12, 0]), -1);
  assert.equal(compareVersions([22, 12, 0], [22, 12, 0]), 0);
  assert.equal(compareVersions([100, 0, 0], [22, 12, 0]), 1);
  assert.throws(() => parseVersion('twenty'));
});

test('rejects versions below the floor and accepts the floor and above', () => {
  const file = packageWith({ node: '>=22.12.0' });
  assert.equal(checkNode('20.20.1', file).supported, false);
  assert.equal(checkNode('22.11.9', file).supported, false);
  assert.equal(checkNode('22.12.0', file).supported, true);
  assert.equal(checkNode('24.0.0', file).supported, true);
  assert.equal(checkNode('26.13.0', file).supported, true);
});

test('refuses an engines range it cannot interpret', () => {
  assert.throws(() => requiredNodeRange(packageWith({ node: '^22' })), /engines\.node/);
  assert.throws(() => requiredNodeRange(packageWith({})), /engines\.node/);
});

test('the repository declares a floor this script can read', () => {
  const { minimum } = requiredNodeRange();
  assert.match(minimum, /^\d+\.\d+\.\d+$/);
});
