import { createHash } from 'node:crypto';
import { copyFile, lstat, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { stringify } from 'yaml';
import {
  findPanLikeValues,
  validateFixtureManifest,
  type GoldenFixtureManifest,
} from './fixture-manifest';

const ALLOWED_EXTENSIONS = new Set([
  '.pdf',
  '.json',
  '.jsonl',
  '.csv',
  '.tsv',
  '.txt',
  '.xml',
  '.xlsx',
  '.yml',
  '.yaml',
]);
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

export type IntakeSourceKind = GoldenFixtureManifest['sources'][number]['kind'];

export interface IntakeAttestation {
  /** Reference to the access-restricted permission/source list. Never the list itself. */
  sourceListRef: string;
  confirmedBy: string;
  confirmedAt: string;
  mappingRef: string;
}

export interface GoldenCaseIntake {
  fixtureId: string;
  framework: GoldenFixtureManifest['framework'];
  periodCode: string;
  itrForm: GoldenFixtureManifest['itr_form'];
  assesseeClassification: string;
  sourceDir: string;
  casesRoot: string;
  /** Relative path of the artefact that becomes the case input. Defaults to input.json. */
  inputFile?: string;
  attestation: IntakeAttestation;
}

export interface IntakeResult {
  caseDir: string;
  manifestPath: string;
  files: Array<{ ref: string; sha256: string }>;
  warnings: string[];
}

export class CaseIntakeError extends Error {
  constructor(
    readonly code:
      | 'NO_FILES'
      | 'UNSAFE_SOURCE'
      | 'UNSUPPORTED_FILE'
      | 'FILE_TOO_LARGE'
      | 'PAN_DETECTED'
      | 'INVALID_ATTESTATION'
      | 'TARGET_EXISTS'
      | 'INPUT_REQUIRED'
      | 'INVALID_MANIFEST',
    message: string,
  ) {
    super(message);
    this.name = 'CaseIntakeError';
  }
}

interface CollectedFile {
  absolutePath: string;
  relativePath: string;
}

function assertAttestation(attestation: IntakeAttestation): void {
  for (const [field, value] of Object.entries(attestation)) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new CaseIntakeError('INVALID_ATTESTATION', `${field} must be a non-empty reference`);
    }
  }
  if (!ISO_UTC.test(attestation.confirmedAt) || Number.isNaN(Date.parse(attestation.confirmedAt))) {
    throw new CaseIntakeError(
      'INVALID_ATTESTATION',
      'confirmedAt must be an ISO-8601 UTC timestamp',
    );
  }
}

function assertSafeSegment(segment: string): void {
  if (!SAFE_SEGMENT.test(segment)) {
    throw new CaseIntakeError(
      'UNSAFE_SOURCE',
      `Source path segment "${segment}" is not a plain file or folder name`,
    );
  }
}

async function collectFiles(root: string): Promise<CollectedFile[]> {
  const collected: CollectedFile[] = [];
  let totalBytes = 0;

  async function walk(directory: string, relative: string): Promise<void> {
    const entries = await readdir(directory, { withFileTypes: true });
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      assertSafeSegment(entry.name);
      const absolutePath = path.join(directory, entry.name);
      const relativePath = relative ? `${relative}/${entry.name}` : entry.name;
      const stats = await lstat(absolutePath);

      if (stats.isSymbolicLink()) {
        throw new CaseIntakeError(
          'UNSAFE_SOURCE',
          `${relativePath} is a symbolic link; links are not accepted in case intake`,
        );
      }
      if (stats.isDirectory()) {
        await walk(absolutePath, relativePath);
        continue;
      }
      if (!stats.isFile()) {
        throw new CaseIntakeError('UNSAFE_SOURCE', `${relativePath} is not a regular file`);
      }

      const extension = path.extname(entry.name).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(extension)) {
        throw new CaseIntakeError(
          'UNSUPPORTED_FILE',
          `${relativePath} has unsupported extension ${extension || '(none)'}`,
        );
      }
      if (stats.size > MAX_FILE_BYTES) {
        throw new CaseIntakeError(
          'FILE_TOO_LARGE',
          `${relativePath} exceeds the ${MAX_FILE_BYTES}-byte per-file limit`,
        );
      }
      totalBytes += stats.size;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new CaseIntakeError(
          'FILE_TOO_LARGE',
          `Case intake exceeds the ${MAX_TOTAL_BYTES}-byte total limit`,
        );
      }

      collected.push({ absolutePath, relativePath });
    }
  }

  await walk(root, '');
  if (collected.length === 0) {
    throw new CaseIntakeError('NO_FILES', 'The case folder contains no importable files');
  }
  return collected;
}

function inferKind(relativePath: string): IntakeSourceKind {
  const name = path
    .basename(relativePath)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (name.includes('form16')) return 'FORM_16';
  if (name.includes('26as')) return 'FORM_26AS';
  if (name.includes('ais')) return 'AIS';
  if (name.includes('bank')) return 'BANK_STATEMENT';
  if (name.includes('capitalgain')) return 'CAPITAL_GAINS_STATEMENT';
  if (name.includes('ack')) return 'ITR_ACK';
  if (name.includes('computation')) return 'COMPUTATION';
  return 'OTHER';
}

function sha256(content: Buffer): string {
  return createHash('sha256').update(content).digest('hex');
}

function scanForPan(content: Buffer, relativePath: string): void {
  if (findPanLikeValues(content.toString('latin1')).length > 0) {
    throw new CaseIntakeError(
      'PAN_DETECTED',
      `${relativePath} contains a PAN-like value; tokenise or remove it before import`,
    );
  }
}

/**
 * Copies an attestation-checked case folder into the fixture repository and
 * writes a draft manifest. It never creates expected results and never marks a
 * case CA-verified; that remains a reviewer action.
 */
export async function importGoldenCase(input: GoldenCaseIntake): Promise<IntakeResult> {
  assertAttestation(input.attestation);

  const caseDir = path.join(input.casesRoot, input.fixtureId);
  const caseDirStats = await lstat(caseDir).catch(() => null);
  if (caseDirStats) {
    throw new CaseIntakeError(
      'TARGET_EXISTS',
      `${input.fixtureId} already exists in the repository`,
    );
  }

  const sourceDir = path.resolve(input.sourceDir);
  const resolvedCases = path.resolve(input.casesRoot);
  if (sourceDir === resolvedCases || sourceDir.startsWith(`${resolvedCases}${path.sep}`)) {
    throw new CaseIntakeError(
      'UNSAFE_SOURCE',
      'The source folder must be outside the fixture repository',
    );
  }

  const files = await collectFiles(sourceDir);
  const warnings: string[] = [];
  const sources: GoldenFixtureManifest['sources'] = [];

  const inputFile = input.inputFile ?? 'input.json';
  if (!SAFE_SEGMENT.test(path.basename(inputFile)) || inputFile.includes('\\')) {
    throw new CaseIntakeError('UNSAFE_SOURCE', 'inputFile must be a plain relative path');
  }
  if (!files.some((file) => file.relativePath === inputFile)) {
    throw new CaseIntakeError(
      'INPUT_REQUIRED',
      `inputFile "${inputFile}" is not present in the source folder`,
    );
  }

  await mkdir(path.join(caseDir, 'sources'), { recursive: true });

  try {
    for (const file of files) {
      const content = await readFile(file.absolutePath);
      scanForPan(content, file.relativePath);
      if (/\.(xlsx|pdf)$/i.test(file.relativePath)) {
        warnings.push(
          `${file.relativePath} is a binary format; PAN scanning is best-effort and manual review is still required`,
        );
      }

      const destination = path.join(caseDir, 'sources', file.relativePath);
      await mkdir(path.dirname(destination), { recursive: true });
      await copyFile(file.absolutePath, destination);

      sources.push({
        ref: `sources/${file.relativePath}`,
        kind: inferKind(file.relativePath),
        sha256: sha256(content),
      });
    }

    const inputContent = await readFile(path.join(caseDir, 'sources', inputFile));
    const manifest: GoldenFixtureManifest = {
      fixture_id: input.fixtureId,
      status: 'ANONYMISED',
      framework: input.framework,
      period_kind: input.framework === 'ACT_1961' ? 'ASSESSMENT_YEAR' : 'TAX_YEAR',
      period_code: input.periodCode,
      itr_form: input.itrForm,
      assessee_classification: input.assesseeClassification,
      permission: {
        internal_use_confirmed: true,
        source_list_ref: input.attestation.sourceListRef,
        confirmed_by: input.attestation.confirmedBy,
        confirmed_at: input.attestation.confirmedAt,
      },
      anonymisation: {
        direct_identifiers_removed: true,
        raw_pan_present: false,
        source_refs_synthetic: true,
        mapping_ref: input.attestation.mappingRef,
      },
      sources,
      input: { path: `sources/${inputFile}`, sha256: sha256(inputContent) },
      releases: {
        rule_release_ids: [],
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

    const issues = validateFixtureManifest(manifest);
    if (issues.length > 0) {
      throw new CaseIntakeError(
        'INVALID_MANIFEST',
        issues.map((issue) => `${issue.path}: ${issue.message}`).join('; '),
      );
    }

    const manifestPath = path.join(caseDir, 'manifest.yml');
    await writeFile(manifestPath, stringify(manifest), 'utf8');

    return {
      caseDir,
      manifestPath,
      files: sources.map((source) => ({ ref: source.ref, sha256: source.sha256 })),
      warnings,
    };
  } catch (error) {
    await rm(caseDir, { recursive: true, force: true });
    throw error;
  }
}
