import { createHash } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import {
  findPanLikeValues,
  validateFixtureManifest,
  type GoldenFixtureManifest,
} from '../fixture-manifest';
import {
  createItrWalaFuzzScenarios,
  ITR_WALA_DIFFERENTIAL_SCENARIOS,
  type ItrWalaDifferentialScenario,
} from './itr-wala-scenarios';
import type { ItrWalaPin } from './itr-wala';

const EVIDENCE_KIND = 'ENGINEERING_CANDIDATE_NOT_GOLDEN_TRUTH';

export interface GoldenCandidateOptions {
  casesRoot: string;
  reference: Pick<ItrWalaPin, 'repository' | 'commit' | 'license'>;
  count?: number;
  startNumber?: number;
  generatedAt?: string;
}

export interface GeneratedGoldenCandidate {
  fixtureId: string;
  scenarioId: string;
  caseDir: string;
  manifestPath: string;
}

export class GoldenCandidateError extends Error {
  constructor(
    readonly code: 'TARGET_EXISTS' | 'INVALID_MANIFEST' | 'PAN_DETECTED' | 'INVALID_OPTIONS',
    message: string,
  ) {
    super(message);
    this.name = 'GoldenCandidateError';
  }
}

function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function json(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

function assertNoPan(label: string, content: string): void {
  if (findPanLikeValues(content).length > 0) {
    throw new GoldenCandidateError('PAN_DETECTED', `${label} contains a PAN-shaped value`);
  }
}

function candidateScenarios(count: number): ItrWalaDifferentialScenario[] {
  const staticMatches = ITR_WALA_DIFFERENTIAL_SCENARIOS.filter(
    (scenario) => !scenario.expectedMismatches || scenario.expectedMismatches.length === 0,
  );
  const fuzzCount = Math.max(0, count - staticMatches.length);
  const fuzz = fuzzCount > 0 ? createItrWalaFuzzScenarios(fuzzCount, 20261127) : [];
  return [...staticMatches, ...fuzz].slice(0, count);
}

function manifestFor(args: {
  fixtureId: string;
  scenario: ItrWalaDifferentialScenario;
  files: Array<{ ref: string; sha256: string }>;
}): GoldenFixtureManifest {
  const { fixtureId, scenario, files } = args;
  const input = files.find((file) => file.ref === 'sources/input.json');
  if (!input) throw new Error('candidate input file is missing');
  return {
    fixture_id: fixtureId,
    status: 'DRAFT',
    framework: 'ACT_1961',
    period_kind: 'ASSESSMENT_YEAR',
    period_code: 'AY2026-27',
    itr_form: 'ITR-1',
    assessee_classification: 'INDIVIDUAL_RESIDENT',
    permission: {
      internal_use_confirmed: false,
      source_list_ref: null,
      confirmed_by: null,
      confirmed_at: null,
    },
    anonymisation: {
      direct_identifiers_removed: true,
      raw_pan_present: false,
      source_refs_synthetic: true,
      mapping_ref: `synthetic://itr-wala-differential/${scenario.id}`,
    },
    sources: files.map((file) => ({ ref: file.ref, kind: 'OTHER', sha256: file.sha256 })),
    input: { path: input.ref, sha256: input.sha256 },
    releases: {
      rule_release_ids: [scenario.releaseCode],
      schema_release: null,
      schema_sha256: null,
      validation_release: null,
    },
    expected: {
      computation_path: null,
      computation_sha256: null,
      explanation: null,
      itr_json_path: null,
      itr_json_sha256: null,
      validation_outcome: null,
    },
    review: { reviewer: null, reviewed_at: null, sign_off_ref: null },
  };
}

function intakeNote(args: {
  fixtureId: string;
  scenario: ItrWalaDifferentialScenario;
  reference: GoldenCandidateOptions['reference'];
}): string {
  const { fixtureId, scenario, reference } = args;
  return `# ${fixtureId} — engineering golden-case candidate

Status: DRAFT. This is not a golden case and contains no owner-verified expected result.

- Scenario: ${scenario.id}
- Description: ${scenario.description}
- TaxSuite release: ${scenario.releaseCode}
- Reference: ${reference.repository}@${reference.commit} (${reference.license})
- Evidence kind: ${EVIDENCE_KIND}

Owner review needed:

1. Confirm the scenario is worth promoting into the golden set.
2. Independently derive the expected computation from primary law.
3. Replace the DRAFT manifest with the required permission, anonymisation, expected-result and review fields only after that review.
4. Run \`pnpm validate:fixtures\` after any manifest change.
`;
}

/**
 * Writes DRAFT golden-case candidates from synthetic differential scenarios.
 * It never writes expected results and never marks permission or review as complete.
 */
export async function generateGoldenCandidates(
  options: GoldenCandidateOptions,
): Promise<GeneratedGoldenCandidate[]> {
  const count = options.count ?? 10;
  const startNumber = options.startNumber ?? 2;
  if (!Number.isInteger(count) || count < 1 || count > 50) {
    throw new GoldenCandidateError('INVALID_OPTIONS', 'count must be an integer between 1 and 50');
  }
  if (!Number.isInteger(startNumber) || startNumber < 1 || startNumber + count - 1 > 999) {
    throw new GoldenCandidateError(
      'INVALID_OPTIONS',
      'startNumber must leave every fixture ID inside 001-999',
    );
  }
  const generatedAt = options.generatedAt ?? new Date().toISOString();
  if (Number.isNaN(Date.parse(generatedAt))) {
    throw new GoldenCandidateError('INVALID_OPTIONS', 'generatedAt must be an ISO date-time');
  }

  const scenarios = candidateScenarios(count);
  if (scenarios.length !== count) {
    throw new GoldenCandidateError(
      'INVALID_OPTIONS',
      `only ${scenarios.length} candidate scenario(s) are available`,
    );
  }

  const fixtureIds = scenarios.map(
    (_scenario, index) => `GOLD-AY2026-ITR-1-${String(startNumber + index).padStart(3, '0')}`,
  );
  const existing = new Set(await readdir(options.casesRoot).catch(() => [] as string[]));
  const conflicts = fixtureIds.filter((fixtureId) => existing.has(fixtureId));
  if (conflicts.length > 0) {
    throw new GoldenCandidateError(
      'TARGET_EXISTS',
      `candidate fixture(s) already exist: ${conflicts.join(', ')}`,
    );
  }

  const created: GeneratedGoldenCandidate[] = [];
  let currentCaseDir: string | undefined;
  try {
    for (const [index, scenario] of scenarios.entries()) {
      const fixtureId = fixtureIds[index] as string;
      const caseDir = path.join(options.casesRoot, fixtureId);
      currentCaseDir = caseDir;
      const sourcesDir = path.join(caseDir, 'sources');
      await mkdir(sourcesDir, { recursive: true });

      const files = [
        { ref: 'sources/input.json', content: json(scenario.taxSuiteInput) },
        { ref: 'sources/reference-input.json', content: json(scenario.referenceInput) },
        {
          ref: 'sources/candidate.json',
          content: json({
            evidenceKind: EVIDENCE_KIND,
            generatedAt,
            scenarioId: scenario.id,
            description: scenario.description,
            releaseCode: scenario.releaseCode,
            reference: options.reference,
            expectedResults: 'NONE_OWNER_REVIEW_REQUIRED',
          }),
        },
      ];
      for (const file of files) assertNoPan(`${fixtureId}/${file.ref}`, file.content);

      const manifest = manifestFor({
        fixtureId,
        scenario,
        files: files.map((file) => ({ ref: file.ref, sha256: sha256(file.content) })),
      });
      const issues = validateFixtureManifest(manifest);
      if (issues.length > 0) {
        throw new GoldenCandidateError(
          'INVALID_MANIFEST',
          issues.map((issue) => `${issue.path}: ${issue.message}`).join('; '),
        );
      }

      for (const file of files) {
        await writeFile(path.join(caseDir, file.ref), file.content, 'utf8');
      }
      const manifestContent = stringify(manifest);
      assertNoPan(`${fixtureId}/manifest.yml`, manifestContent);
      const manifestPath = path.join(caseDir, 'manifest.yml');
      await writeFile(manifestPath, manifestContent, 'utf8');
      await writeFile(
        path.join(caseDir, 'INTAKE.md'),
        intakeNote({ fixtureId, scenario, reference: options.reference }),
        'utf8',
      );

      created.push({ fixtureId, scenarioId: scenario.id, caseDir, manifestPath });
      currentCaseDir = undefined;
    }
    return created;
  } catch (error) {
    await Promise.all([
      ...created.map((candidate) => rm(candidate.caseDir, { recursive: true })),
      ...(currentCaseDir ? [rm(currentCaseDir, { recursive: true })] : []),
    ]);
    throw error;
  }
}
