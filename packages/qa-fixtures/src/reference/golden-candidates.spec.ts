import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { findPanLikeValues, validateFixtureManifest } from '../fixture-manifest';
import { generateGoldenCandidates } from './golden-candidates';

const REFERENCE = {
  repository: 'https://github.com/karanb192/itr-wala.git',
  commit: '4aa32fbded6545c16b8da25f9f5f67246ceb03ca',
  license: 'MIT' as const,
};

async function casesRoot(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'taxsuite-golden-candidates-'));
  return path.join(root, 'cases');
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

describe('golden candidate generator', () => {
  it('creates ten valid DRAFT candidates without expected results or sign-off', async () => {
    const root = await casesRoot();
    const created = await generateGoldenCandidates({
      casesRoot: root,
      reference: REFERENCE,
      generatedAt: '2026-11-27T00:00:00Z',
    });

    expect(created).toHaveLength(10);
    expect(created.map((candidate) => candidate.fixtureId)).toEqual([
      'GOLD-AY2026-ITR-1-002',
      'GOLD-AY2026-ITR-1-003',
      'GOLD-AY2026-ITR-1-004',
      'GOLD-AY2026-ITR-1-005',
      'GOLD-AY2026-ITR-1-006',
      'GOLD-AY2026-ITR-1-007',
      'GOLD-AY2026-ITR-1-008',
      'GOLD-AY2026-ITR-1-009',
      'GOLD-AY2026-ITR-1-010',
      'GOLD-AY2026-ITR-1-011',
    ]);
    expect(created.map((candidate) => candidate.scenarioId)).not.toContain('AY2026-DEDUCTION-CAPS');

    for (const candidate of created) {
      const manifestText = await readFile(candidate.manifestPath, 'utf8');
      expect(findPanLikeValues(manifestText)).toEqual([]);
      const manifest = parse(manifestText) as Record<string, unknown>;
      expect(validateFixtureManifest(manifest)).toEqual([]);
      expect(manifest['status']).toBe('DRAFT');
      expect(manifest['permission']).toMatchObject({ internal_use_confirmed: false });
      expect(manifest['expected']).toMatchObject({
        computation_path: null,
        computation_sha256: null,
        itr_json_path: null,
        itr_json_sha256: null,
      });
      expect(manifest['review']).toEqual({
        reviewer: null,
        reviewed_at: null,
        sign_off_ref: null,
      });

      const input = manifest['input'] as { path: string; sha256: string };
      const inputContent = await readFile(path.join(candidate.caseDir, input.path), 'utf8');
      expect(createHash('sha256').update(inputContent, 'utf8').digest('hex')).toBe(input.sha256);
      expect(findPanLikeValues(inputContent)).toEqual([]);
    }
  });

  it('refuses to overwrite an existing candidate set', async () => {
    const root = await casesRoot();
    await generateGoldenCandidates({
      casesRoot: root,
      reference: REFERENCE,
      generatedAt: '2026-11-27T00:00:00Z',
    });

    await expect(
      generateGoldenCandidates({
        casesRoot: root,
        reference: REFERENCE,
        generatedAt: '2026-11-27T00:00:00Z',
      }),
    ).rejects.toMatchObject({ code: 'TARGET_EXISTS' });
  });

  it('leaves no partial candidate behind when the target already exists', async () => {
    const root = await casesRoot();
    await generateGoldenCandidates({ casesRoot: root, reference: REFERENCE, count: 1 });
    const before = await readdir(root);
    await mkdir(path.join(root, 'GOLD-AY2026-ITR-1-003'), { recursive: true });
    await writeFile(path.join(root, 'GOLD-AY2026-ITR-1-003', 'marker.txt'), 'keep', 'utf8');

    await expect(
      generateGoldenCandidates({ casesRoot: root, reference: REFERENCE, count: 2, startNumber: 3 }),
    ).rejects.toMatchObject({ code: 'TARGET_EXISTS' });
    expect(await exists(path.join(root, 'GOLD-AY2026-ITR-1-003', 'marker.txt'))).toBe(true);
    expect(await readdir(root)).toEqual(expect.arrayContaining(before));
  });
});
