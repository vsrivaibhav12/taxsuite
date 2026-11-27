import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAy202627Bundle } from '@taxsuite/tax-engine';
import {
  bundleFingerprint,
  buildCodeReleaseLock,
  checkCodeReleaseLock,
  type CodeReleaseLock,
} from './code-release-lock';

const committed = JSON.parse(
  readFileSync(path.resolve(__dirname, '../releases/code-release-lock.json'), 'utf8'),
) as CodeReleaseLock;

describe('in-code release lock (R7)', () => {
  it('matches the committed lock: an edited release fails until it is re-locked', () => {
    expect(checkCodeReleaseLock(committed)).toEqual([]);
  });

  it('detects a changed parameter', () => {
    const edited = createAy202627Bundle({ 'HP.LOSS_CARRY_FORWARD_YEARS': '9' });
    expect(bundleFingerprint(edited)).not.toBe(bundleFingerprint(createAy202627Bundle()));
    expect(checkCodeReleaseLock(committed, [edited])[0]).toMatch(/changed after it was locked/);
  });

  it('is independent of key order', () => {
    const a = createAy202627Bundle();
    const b = { ...a, parameters: Object.fromEntries(Object.entries(a.parameters).reverse()) };
    expect(bundleFingerprint(b)).toBe(bundleFingerprint(a));
  });

  it('refuses to re-lock an owner-verified release with a different bundle', () => {
    const id = createAy202627Bundle().release.id;
    const verified: CodeReleaseLock = {
      version: 1,
      releases: { [id]: { ...committed.releases[id]!, owner_verified: true } },
    };
    const edited = createAy202627Bundle({ 'HP.LOSS_CARRY_FORWARD_YEARS': '9' });
    expect(buildCodeReleaseLock(verified, 'now', [edited]).problems).toHaveLength(1);
  });
});
