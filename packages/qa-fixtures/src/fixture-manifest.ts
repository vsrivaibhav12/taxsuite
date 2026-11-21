import Ajv, { type ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';
import type { SVMDTaxSuiteGoldenFixtureManifest as GoldenFixtureManifest } from './fixture-manifest.generated';
import schema from './fixture-manifest.schema.json';

export type { SVMDTaxSuiteGoldenFixtureManifest as GoldenFixtureManifest } from './fixture-manifest.generated';

export interface FixtureManifestIssue {
  path: string;
  message: string;
}

const ajv = new Ajv({ allErrors: true, strict: true });
addFormats(ajv);
const validateSchema = ajv.compile<GoldenFixtureManifest>(schema);

const FRAMEWORK_PERIOD = {
  ACT_1961: { kind: 'ASSESSMENT_YEAR', prefix: 'AY' },
  ACT_2025: { kind: 'TAX_YEAR', prefix: 'TY' },
} satisfies Record<
  GoldenFixtureManifest['framework'],
  {
    kind: GoldenFixtureManifest['period_kind'];
    prefix: 'AY' | 'TY';
  }
>;

export function validateFixtureManifest(value: unknown): FixtureManifestIssue[] {
  if (!validateSchema(value)) {
    return (validateSchema.errors ?? [])
      .filter((error) => error.keyword !== 'if')
      .map(formatAjvError);
  }

  const manifest = value as GoldenFixtureManifest;
  const issues: FixtureManifestIssue[] = [];
  const expected = FRAMEWORK_PERIOD[manifest.framework];

  if (manifest.period_kind !== expected.kind) {
    issues.push({
      path: '/period_kind',
      message: `${manifest.framework} requires period_kind ${expected.kind}`,
    });
  }
  if (!manifest.period_code.startsWith(expected.prefix)) {
    issues.push({
      path: '/period_code',
      message: `${expected.kind} requires a ${expected.prefix}YYYY-YY period code`,
    });
  }

  const idPrefix = `GOLD-${manifest.period_code.slice(0, 6)}-${manifest.itr_form}-`;
  if (!manifest.fixture_id.startsWith(idPrefix)) {
    issues.push({
      path: '/fixture_id',
      message: `fixture_id must start with ${idPrefix}`,
    });
  }

  return issues;
}

const PAN_PATTERN = /\b[A-Z]{5}[0-9]{4}[A-Z]\b/g;

/** Heuristic scan for PAN-shaped values; never log the matched value. */
export function findPanLikeValues(text: string): string[] {
  return [...new Set(text.match(PAN_PATTERN) ?? [])];
}

export function isSafeRelativePath(value: string): boolean {
  return (
    value.length > 0 &&
    !value.startsWith('/') &&
    !value.includes('\\') &&
    !value.split('/').includes('..')
  );
}

function formatAjvError(error: ErrorObject): FixtureManifestIssue {
  const path = error.instancePath || '/';
  switch (error.keyword) {
    case 'additionalProperties':
      return {
        path,
        message: `unknown property "${String(error.params['additionalProperty'])}"`,
      };
    case 'enum':
      return {
        path,
        message: `must be one of: ${(error.params['allowedValues'] as unknown[]).join(', ')}`,
      };
    case 'required':
      return {
        path,
        message: `missing required property "${String(error.params['missingProperty'])}"`,
      };
    case 'const':
      return { path, message: `must equal ${JSON.stringify(error.params['allowedValue'])}` };
    default:
      return { path, message: error.message ?? 'invalid value' };
  }
}
