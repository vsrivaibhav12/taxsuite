import type { LawFramework } from '@taxsuite/domain';
import type { RuleReleaseSummary } from './computations';
import { ServiceError } from './errors';

/**
 * Validation of an election declaration against the release definitions the
 * server itself resolves for the case framework and period. It proves only that
 * the recorded value is one the release declares. Whether the taxpayer is
 * statutorily entitled to exercise the election is an engine/legal concern and
 * is deliberately not decided here.
 */
export interface ElectionDeclarationInput {
  electionCode: string;
  selectedValue: unknown;
  effectiveFrom: string | null;
  effectiveTo: string | null;
}

export interface ElectionValidationContext {
  framework: LawFramework;
  periodStart: string;
  periodEnd: string;
  /** Releases already resolved by the application for the framework. */
  releases: readonly RuleReleaseSummary[];
}

export interface ValidatedElectionDeclaration {
  electionCode: string;
  selectedValue: string;
  regimeCode: string;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  releaseCode: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function reject(path: string, code: string, message: string): never {
  throw new ServiceError('VALIDATION_FAILED', message, [{ path, code, message }]);
}

function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function coversPeriod(
  release: RuleReleaseSummary,
  framework: LawFramework,
  periodStart: string,
  periodEnd: string,
): boolean {
  if (release.framework !== framework) return false;
  if (release.effectiveFrom === '') return false;
  if (release.effectiveFrom > periodEnd) return false;
  return release.effectiveTo === null || release.effectiveTo >= periodStart;
}

function latestOf(left: string, right: string): string {
  return left > right ? left : right;
}

function earliestOf(left: string, right: string): string {
  return left < right ? left : right;
}

export function validateElectionDeclaration(
  input: ElectionDeclarationInput,
  context: ElectionValidationContext,
): ValidatedElectionDeclaration {
  const covering = context.releases.filter((release) =>
    coversPeriod(release, context.framework, context.periodStart, context.periodEnd),
  );
  if (covering.length === 0) {
    reject(
      '/electionCode',
      'NO_RELEASE',
      `No rule release covers the case period, so election "${input.electionCode}" cannot be validated`,
    );
  }

  for (const release of covering) {
    const definition = release.elections.find((entry) => entry.electionCode === input.electionCode);
    if (!definition) continue;

    if (typeof input.selectedValue !== 'string' || input.selectedValue.trim() === '') {
      reject(
        '/selectedValue',
        'INVALID_VALUE_TYPE',
        `Selected value for ${definition.electionCode} must be a text value declared by the release`,
      );
    }
    const value = definition.values.find((entry) => entry.selectedValue === input.selectedValue);
    if (!value) {
      const permitted = definition.values.map((entry) => entry.selectedValue).join(', ');
      reject(
        '/selectedValue',
        'VALUE_NOT_PERMITTED',
        `Selected value "${input.selectedValue}" is not declared for ${definition.electionCode}; the release declares ${permitted}`,
      );
    }

    const lower = latestOf(release.effectiveFrom, context.periodStart);
    const upper = earliestOf(release.effectiveTo ?? context.periodEnd, context.periodEnd);
    for (const [field, date] of [
      ['/effectiveFrom', input.effectiveFrom],
      ['/effectiveTo', input.effectiveTo],
    ] as const) {
      if (date === null || date === '') continue;
      if (!isCalendarDate(date)) {
        reject(
          field,
          'INVALID_DATE',
          `${field.slice(1)} must be a calendar date in YYYY-MM-DD form`,
        );
      }
      if (date < lower || date > upper) {
        reject(
          field,
          'OUTSIDE_EFFECTIVE_PERIOD',
          `${field.slice(1)} must fall between ${lower} and ${upper} for this case period`,
        );
      }
    }
    if (
      input.effectiveFrom !== null &&
      input.effectiveFrom !== '' &&
      input.effectiveTo !== null &&
      input.effectiveTo !== '' &&
      input.effectiveFrom > input.effectiveTo
    ) {
      reject('/effectiveTo', 'INVALID_DATE_RANGE', 'effectiveTo must not precede effectiveFrom');
    }

    return {
      electionCode: definition.electionCode,
      selectedValue: value.selectedValue,
      regimeCode: value.regimeCode,
      effectiveFrom: input.effectiveFrom === '' ? null : input.effectiveFrom,
      effectiveTo: input.effectiveTo === '' ? null : input.effectiveTo,
      releaseCode: release.code,
    };
  }

  reject(
    '/electionCode',
    'UNKNOWN_ELECTION_CODE',
    `Election code "${input.electionCode}" is not defined by the release covering this case period`,
  );
}
