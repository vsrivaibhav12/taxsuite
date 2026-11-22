import Ajv, { type ErrorObject } from 'ajv';
import addFormats from 'ajv-formats';
import { isEffectiveOn, parseIsoDate } from '@taxsuite/tax-engine';
import type { SVMDTaxSuiteRuleRelease as RuleRelease } from './rule-release.generated';
import schema from './rule-release.schema.json';

export type { SVMDTaxSuiteRuleRelease as RuleRelease } from './rule-release.generated';

export interface ReleaseIssue {
  path: string;
  message: string;
}

/**
 * Evidence gathered by the validator script. The pure validation function can
 * check internal consistency, but only the script can read archived bytes and
 * the rest of the repository, so those checks are opt-in.
 */
export interface ReleaseValidationContext {
  /** rule_id -> rule_release_id of the rule file on disk. */
  ruleReleaseIds?: Readonly<Record<string, string>>;
  /** rule_id -> approval status of the rule file on disk. */
  ruleStatuses?: Readonly<Record<string, string>>;
  /** Fixture ids that exist and are CA-approved in packages/qa-fixtures. */
  approvedGoldenFixtureIds?: readonly string[];
  /** source_id -> SHA-256 of archived bytes; null means the source is not archived. */
  archivedSourceHashes?: Readonly<Record<string, string | null>>;
}

const DECIMAL = /^-?\d+(\.\d+)?$/;
const INTEGER = /^-?\d+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const ajv = new Ajv({ allErrors: true, strict: true, allowUnionTypes: true });
addFormats(ajv);
const validateSchema = ajv.compile<RuleRelease>(schema);

const FRAMEWORK_PERIOD = {
  ACT_1961: { kind: 'ASSESSMENT_YEAR', prefix: 'AY', idPrefix: 'ACT1961' },
  ACT_2025: { kind: 'TAX_YEAR', prefix: 'TY', idPrefix: 'ACT2025' },
} as const;

/** Rules may enter a release only once their interpretation has been CA-reviewed. */
const RELEASABLE_RULE_STATUSES = new Set(['CA_REVIEWED', 'IMPLEMENTED', 'APPROVED', 'RELEASED']);

export function validateRuleRelease(
  value: unknown,
  context: ReleaseValidationContext = {},
): ReleaseIssue[] {
  if (!validateSchema(value)) {
    return (validateSchema.errors ?? [])
      .filter((error) => error.keyword !== 'if')
      .map(formatAjvError);
  }

  const release = value as RuleRelease;
  const issues: ReleaseIssue[] = [];
  const expected = FRAMEWORK_PERIOD[release.framework];

  if (release.period_kind !== expected.kind) {
    issues.push({
      path: '/period_kind',
      message: `${release.framework} requires period_kind ${expected.kind}`,
    });
  }
  if (!release.period_code.startsWith(expected.prefix)) {
    issues.push({
      path: '/period_code',
      message: `${expected.kind} requires a ${expected.prefix}YYYY-YY period code`,
    });
  }
  if (!release.release_id.startsWith(`${expected.idPrefix}.${release.period_code}.`)) {
    issues.push({
      path: '/release_id',
      message: `release_id must start with ${expected.idPrefix}.${release.period_code}.`,
    });
  }

  if (release.effective_to && release.effective_to < release.effective_from) {
    issues.push({
      path: '/effective_to',
      message: 'effective_to must not precede effective_from',
    });
  }

  const sources = new Map(release.legal_sources.map((source) => [source.source_id, source]));
  if (sources.size !== release.legal_sources.length) {
    issues.push({ path: '/legal_sources', message: 'source_id values must be unique' });
  }

  release.legal_sources.forEach((source, index) => {
    const path = `/legal_sources/${index}`;
    if (source.effective_to && source.effective_to < source.effective_from) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'source effective_to must not precede its effective_from',
      });
    }
    if (source.effective_to && source.effective_to < release.effective_from) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'legal source expired before the release takes effect',
      });
    }
    if (release.effective_to && source.effective_from > release.effective_to) {
      issues.push({
        path: `${path}/effective_from`,
        message: 'legal source takes effect after the release period ends',
      });
    }
    if (context.archivedSourceHashes) {
      const archived = context.archivedSourceHashes[source.source_id];
      if (archived === undefined || archived === null) {
        issues.push({
          path: `${path}/source_id`,
          message: `source ${source.source_id} is not archived; a release cannot cite unretrieved bytes`,
        });
      } else if (archived !== source.source_sha256) {
        issues.push({
          path: `${path}/source_sha256`,
          message: `recorded hash does not match the archived bytes of ${source.source_id}`,
        });
      }
    }
  });

  for (const ruleId of release.rule_ids) {
    if (!ruleId.startsWith(`${expected.idPrefix}.${release.period_code}.`)) {
      issues.push({
        path: '/rule_ids',
        message: `${ruleId} does not belong to ${release.framework} ${release.period_code}`,
      });
    }
    if (context.ruleReleaseIds) {
      const ruleReleaseId = context.ruleReleaseIds[ruleId];
      if (ruleReleaseId === undefined) {
        issues.push({
          path: '/rule_ids',
          message: `rule ${ruleId} has no rule file in packages/tax-rules/rules`,
        });
      } else if (
        (release.status === 'APPROVED' || release.status === 'RELEASED') &&
        ruleReleaseId !== release.release_code
      ) {
        issues.push({
          path: '/rule_ids',
          message: `rule ${ruleId} records release ${ruleReleaseId}, not ${release.release_code}`,
        });
      }
    }
    if (context.ruleStatuses) {
      const status = context.ruleStatuses[ruleId];
      if (
        status !== undefined &&
        (release.status === 'APPROVED' || release.status === 'RELEASED') &&
        !RELEASABLE_RULE_STATUSES.has(status)
      ) {
        issues.push({
          path: '/rule_ids',
          message: `rule ${ruleId} is ${status}; only CA-reviewed or later rules may be released`,
        });
      }
    }
  }

  for (const [code, parameter] of Object.entries(release.parameters)) {
    const path = `/parameters/${code}`;
    const source = sources.get(parameter.source_id);
    if (!source) {
      issues.push({
        path: `${path}/source_id`,
        message: `parameter cites ${parameter.source_id}, which is not in legal_sources`,
      });
      continue;
    }
    if (parameter.effective_from < source.effective_from) {
      issues.push({
        path: `${path}/effective_from`,
        message: 'parameter takes effect before its legal source is in force',
      });
    }
    if (source.effective_to && !parameter.effective_to) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'parameter must end when its legal source expires',
      });
    } else if (
      parameter.effective_to &&
      source.effective_to &&
      parameter.effective_to > source.effective_to
    ) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'parameter outlives its legal source',
      });
    }
    if (parameter.effective_from < release.effective_from) {
      issues.push({
        path: `${path}/effective_from`,
        message: 'parameter takes effect before the release',
      });
    }
    if (release.effective_to && !parameter.effective_to) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'parameter must end when the release ends',
      });
    } else if (
      parameter.effective_to &&
      release.effective_to &&
      parameter.effective_to > release.effective_to
    ) {
      issues.push({
        path: `${path}/effective_to`,
        message: 'parameter outlives the release',
      });
    }
    for (const [field, date] of [
      ['effective_from', parameter.effective_from],
      ['effective_to', parameter.effective_to ?? ''],
    ] as const) {
      if (date && !DATE.test(date)) {
        issues.push({ path: `${path}/${field}`, message: `invalid date ${date}` });
      }
    }
    const valueIssue = checkParameterValue(parameter.kind, parameter.value);
    if (valueIssue) {
      issues.push({ path: `${path}/value`, message: valueIssue });
    }
  }

  if (release.status === 'RELEASED') {
    const scopes = new Set(release.review.approvals.map((approval) => approval.scope));
    for (const required of ['LEGAL_SOURCE', 'RULE_INTERPRETATION', 'EXPECTED_RESULTS'] as const) {
      if (!scopes.has(required)) {
        issues.push({
          path: '/review/approvals',
          message: `a released bundle needs a CA approval covering ${required}`,
        });
      }
    }
    if (context.approvedGoldenFixtureIds) {
      for (const fixtureId of release.golden_fixture_ids ?? []) {
        if (!context.approvedGoldenFixtureIds.includes(fixtureId)) {
          issues.push({
            path: '/golden_fixture_ids',
            message: `${fixtureId} is not a CA-approved fixture in packages/qa-fixtures`,
          });
        }
      }
    }
  }

  return issues;
}

export function assertRuleRelease(value: unknown, context?: ReleaseValidationContext): RuleRelease {
  const issues = validateRuleRelease(value, context);
  if (issues.length > 0) {
    throw new Error(
      `Invalid rule release:\n${issues.map((issue) => `${issue.path}: ${issue.message}`).join('\n')}`,
    );
  }
  return value as RuleRelease;
}

/** True when the period of the release covers the supplied date. */
export function releaseCovers(release: RuleRelease, asOf: string): boolean {
  return isEffectiveOn(asOf, release.effective_from, release.effective_to ?? undefined);
}

export function assertReleaseDate(release: RuleRelease, asOf: string): void {
  parseIsoDate(asOf, 'asOf');
  if (!releaseCovers(release, asOf)) {
    throw new Error(`Release ${release.release_code} is not effective on ${asOf}`);
  }
}

function checkParameterValue(kind: string, value: unknown): string | undefined {
  switch (kind) {
    case 'DECIMAL':
      if (typeof value !== 'string' || !DECIMAL.test(value)) {
        return 'DECIMAL parameters must be plain decimal strings (no JSON numbers or exponents)';
      }
      return undefined;
    case 'INTEGER':
      if (typeof value === 'string' ? !INTEGER.test(value) : !Number.isSafeInteger(value)) {
        return 'INTEGER parameters must be integer strings or safe integers';
      }
      return undefined;
    case 'BOOLEAN':
      return typeof value === 'boolean' ? undefined : 'BOOLEAN parameters must be true or false';
    case 'STRING':
    case 'ENUM':
      return typeof value === 'string' ? undefined : `${kind} parameters must be strings`;
    case 'DECIMAL_LIST':
      return Array.isArray(value) &&
        value.every((item) => typeof item === 'string' && DECIMAL.test(item))
        ? undefined
        : 'DECIMAL_LIST parameters must be arrays of plain decimal strings';
    case 'OBJECT_LIST':
      return Array.isArray(value) &&
        value.every((item) => item !== null && typeof item === 'object')
        ? undefined
        : 'OBJECT_LIST parameters must be arrays of objects';
    default:
      return `unknown parameter kind ${kind}`;
  }
}

function formatAjvError(error: ErrorObject): ReleaseIssue {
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
    case 'contains':
      return { path, message: 'must contain the required approval entry' };
    default:
      return { path, message: error.message ?? 'invalid value' };
  }
}
