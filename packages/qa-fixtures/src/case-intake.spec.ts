import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { CaseIntakeError, importGoldenCase, type GoldenCaseIntake } from './case-intake';
import { validateFixtureManifest, type GoldenFixtureManifest } from './fixture-manifest';

const CONFIRMED_AT = '2026-11-15T10:00:00Z';

async function workspace(): Promise<{ root: string; source: string; cases: string }> {
  const root = await mkdtemp(path.join(tmpdir(), 'taxsuite-intake-'));
  const source = path.join(root, 'quarantine');
  const cases = path.join(root, 'cases');
  await mkdir(source, { recursive: true });
  await mkdir(cases, { recursive: true });
  return { root, source, cases };
}

function intake(sourceDir: string, casesRoot: string, overrides: Partial<GoldenCaseIntake> = {}) {
  return {
    fixtureId: 'GOLD-AY2026-ITR-1-001',
    framework: 'ACT_1961' as const,
    periodCode: 'AY2026-27',
    itrForm: 'ITR-1' as const,
    assesseeClassification: 'INDIVIDUAL_RESIDENT',
    sourceDir,
    casesRoot,
    attestation: {
      sourceListRef: 'source-list-2026-11',
      mappingRef: 'mapping-2026-11',
      confirmedBy: 'CA Reviewer',
      confirmedAt: CONFIRMED_AT,
    },
    ...overrides,
  };
}

async function exists(target: string): Promise<boolean> {
  return stat(target).then(
    () => true,
    () => false,
  );
}

describe('golden case intake', () => {
  it('copies an attested folder and writes a valid anonymised manifest', async () => {
    const { source, cases } = await workspace();
    await writeFile(path.join(source, 'input.json'), JSON.stringify({ salaryGross: '1200000.00' }));
    await writeFile(path.join(source, 'Form16.pdf'), '%PDF-1.4 synthetic certificate');

    const result = await importGoldenCase(intake(source, cases));
    const manifest = parse(await readFile(result.manifestPath, 'utf8')) as GoldenFixtureManifest;

    expect(validateFixtureManifest(manifest)).toEqual([]);
    expect(manifest.status).toBe('ANONYMISED');
    expect(manifest.permission.internal_use_confirmed).toBe(true);
    expect(manifest.anonymisation.raw_pan_present).toBe(false);
    expect(manifest.input.path).toBe('sources/input.json');
    expect(manifest.sources.map((item) => item.kind)).toEqual(
      expect.arrayContaining(['OTHER', 'FORM_16']),
    );
    expect(manifest.expected.computation_path).toBeNull();
    expect(manifest.review.reviewer).toBeNull();

    for (const sourceFile of manifest.sources) {
      const content = await readFile(path.join(result.caseDir, sourceFile.ref));
      expect(createHash('sha256').update(content).digest('hex')).toBe(sourceFile.sha256);
    }
    expect(await exists(path.join(result.caseDir, 'sources', 'Form16.pdf'))).toBe(true);
  });

  it('rejects any file containing a PAN-like value and leaves no partial case', async () => {
    const { source, cases } = await workspace();
    await writeFile(path.join(source, 'input.json'), '{"pan":"ABCDE1234F"}');

    await expect(importGoldenCase(intake(source, cases))).rejects.toMatchObject({
      code: 'PAN_DETECTED',
    });
    expect(await exists(path.join(cases, 'GOLD-AY2026-ITR-1-001'))).toBe(false);
  });

  it('requires an input artefact to exist', async () => {
    const { source, cases } = await workspace();
    await writeFile(path.join(source, 'Form16.pdf'), '%PDF-1.4');

    await expect(importGoldenCase(intake(source, cases))).rejects.toMatchObject({
      code: 'INPUT_REQUIRED',
    });
  });

  it('rejects unsupported file types and unsafe names', async () => {
    const { source, cases } = await workspace();
    await writeFile(path.join(source, 'input.json'), '{}');
    await writeFile(path.join(source, 'payload.exe'), 'MZ');

    await expect(importGoldenCase(intake(source, cases))).rejects.toMatchObject({
      code: 'UNSUPPORTED_FILE',
    });
  });

  it('refuses to overwrite an existing case', async () => {
    const { source, cases } = await workspace();
    await writeFile(path.join(source, 'input.json'), '{}');
    await mkdir(path.join(cases, 'GOLD-AY2026-ITR-1-001'), { recursive: true });

    await expect(importGoldenCase(intake(source, cases))).rejects.toMatchObject({
      code: 'TARGET_EXISTS',
    });
  });

  it('refuses a source folder inside the fixture repository', async () => {
    const { cases } = await workspace();
    const inside = path.join(cases, 'incoming');
    await mkdir(inside, { recursive: true });
    await writeFile(path.join(inside, 'input.json'), '{}');

    await expect(importGoldenCase(intake(inside, cases))).rejects.toMatchObject({
      code: 'UNSAFE_SOURCE',
    });
  });

  it('requires named attestation references', async () => {
    const { source, cases } = await workspace();
    await writeFile(path.join(source, 'input.json'), '{}');

    await expect(
      importGoldenCase(
        intake(source, cases, {
          attestation: {
            sourceListRef: '',
            mappingRef: 'mapping',
            confirmedBy: 'CA Reviewer',
            confirmedAt: CONFIRMED_AT,
          },
        }),
      ),
    ).rejects.toBeInstanceOf(CaseIntakeError);
  });

  it.skipIf(process.platform === 'win32')(
    'rejects symbolic links in the source folder',
    async () => {
      const { root, source, cases } = await workspace();
      await writeFile(path.join(source, 'input.json'), '{}');
      await symlink(path.join(root, 'elsewhere'), path.join(source, 'linked'));

      await expect(importGoldenCase(intake(source, cases))).rejects.toMatchObject({
        code: 'UNSAFE_SOURCE',
      });
    },
  );
});
