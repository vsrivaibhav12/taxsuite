import { describe, expect, it } from 'vitest';
import type { RuleReleaseSummary } from './computations';
import {
  validateElectionDeclaration,
  type ElectionDeclarationInput,
  type ElectionValidationContext,
} from './election-definitions';
import { ServiceError } from './errors';

const RELEASE: RuleReleaseSummary = {
  code: 'ENGINE-TEST-NON-STATUTORY',
  kind: 'ENGINEERING_TEST',
  framework: 'ACT_1961',
  status: 'RELEASED',
  label: 'Engineering test release (synthetic; never a tax result)',
  statutory: false,
  effectiveFrom: '2025-04-01',
  effectiveTo: '2026-03-31',
  elections: [
    {
      electionCode: 'REGIME_PREFERENCE',
      values: [
        { selectedValue: 'OLD_REGIME', regimeCode: 'OLD' },
        { selectedValue: 'NEW_REGIME', regimeCode: 'NEW' },
      ],
    },
  ],
};

const CONTEXT: ElectionValidationContext = {
  framework: 'ACT_1961',
  periodStart: '2025-04-01',
  periodEnd: '2026-03-31',
  releases: [RELEASE],
};

function declaration(overrides: Partial<ElectionDeclarationInput> = {}): ElectionDeclarationInput {
  return {
    electionCode: 'REGIME_PREFERENCE',
    selectedValue: 'OLD_REGIME',
    effectiveFrom: null,
    effectiveTo: null,
    ...overrides,
  };
}

function expectRejection(
  input: ElectionDeclarationInput,
  context: ElectionValidationContext,
  fieldError: { path: string; code: string },
): void {
  let error: unknown;
  try {
    validateElectionDeclaration(input, context);
  } catch (caught) {
    error = caught;
  }
  expect(error).toBeInstanceOf(ServiceError);
  const serviceError = error as ServiceError;
  expect(serviceError.code).toBe('VALIDATION_FAILED');
  expect(serviceError.fieldErrors).toContainEqual(
    expect.objectContaining({ path: fieldError.path, code: fieldError.code }),
  );
}

describe('validateElectionDeclaration', () => {
  it('returns the declared value and the regime code it maps to', () => {
    expect(
      validateElectionDeclaration(
        declaration({ selectedValue: 'NEW_REGIME', effectiveFrom: '2025-04-01' }),
        CONTEXT,
      ),
    ).toEqual({
      electionCode: 'REGIME_PREFERENCE',
      selectedValue: 'NEW_REGIME',
      regimeCode: 'NEW',
      effectiveFrom: '2025-04-01',
      effectiveTo: null,
      releaseCode: 'ENGINE-TEST-NON-STATUTORY',
    });
  });

  it('treats blank effective dates as "the whole case period"', () => {
    const validated = validateElectionDeclaration(
      declaration({ effectiveFrom: '', effectiveTo: '' }),
      CONTEXT,
    );
    expect(validated.effectiveFrom).toBeNull();
    expect(validated.effectiveTo).toBeNull();
  });

  it('rejects every election when no release covers the period', () => {
    expectRejection(
      declaration(),
      { ...CONTEXT, releases: [] },
      {
        path: '/electionCode',
        code: 'NO_RELEASE',
      },
    );
  });

  it('ignores a release whose effective window does not overlap the period', () => {
    expectRejection(
      declaration(),
      {
        ...CONTEXT,
        releases: [{ ...RELEASE, effectiveFrom: '2024-04-01', effectiveTo: '2025-03-31' }],
      },
      { path: '/electionCode', code: 'NO_RELEASE' },
    );
  });

  it('ignores a release resolved for a different framework', () => {
    expectRejection(
      declaration(),
      { ...CONTEXT, releases: [{ ...RELEASE, framework: 'ACT_2025' }] },
      {
        path: '/electionCode',
        code: 'NO_RELEASE',
      },
    );
  });

  it('rejects an election code the release does not define', () => {
    expectRejection(declaration({ electionCode: 'HRA_EXEMPTION' }), CONTEXT, {
      path: '/electionCode',
      code: 'UNKNOWN_ELECTION_CODE',
    });
  });

  it('rejects a non-text selected value', () => {
    expectRejection(declaration({ selectedValue: 123 }), CONTEXT, {
      path: '/selectedValue',
      code: 'INVALID_VALUE_TYPE',
    });
    expectRejection(declaration({ selectedValue: null }), CONTEXT, {
      path: '/selectedValue',
      code: 'INVALID_VALUE_TYPE',
    });
  });

  it('rejects a value the definition does not declare', () => {
    expectRejection(declaration({ selectedValue: 'LOW_REGIME' }), CONTEXT, {
      path: '/selectedValue',
      code: 'VALUE_NOT_PERMITTED',
    });
  });

  it('rejects a date that is not a calendar date', () => {
    expectRejection(declaration({ effectiveFrom: '2025-02-30' }), CONTEXT, {
      path: '/effectiveFrom',
      code: 'INVALID_DATE',
    });
    expectRejection(declaration({ effectiveFrom: '01-04-2025' }), CONTEXT, {
      path: '/effectiveFrom',
      code: 'INVALID_DATE',
    });
  });

  it('rejects dates outside the case period', () => {
    expectRejection(declaration({ effectiveFrom: '2024-04-01' }), CONTEXT, {
      path: '/effectiveFrom',
      code: 'OUTSIDE_EFFECTIVE_PERIOD',
    });
    expectRejection(declaration({ effectiveTo: '2026-04-01' }), CONTEXT, {
      path: '/effectiveTo',
      code: 'OUTSIDE_EFFECTIVE_PERIOD',
    });
  });

  it('rejects a range that ends before it starts', () => {
    expectRejection(
      declaration({ effectiveFrom: '2026-03-01', effectiveTo: '2025-04-01' }),
      CONTEXT,
      { path: '/effectiveTo', code: 'INVALID_DATE_RANGE' },
    );
  });

  it('narrows the window to the overlap of release and case period', () => {
    const shortened = { ...CONTEXT, periodEnd: '2025-12-31' };
    expect(
      validateElectionDeclaration(declaration({ effectiveFrom: '2025-06-01' }), shortened)
        .effectiveFrom,
    ).toBe('2025-06-01');
    expectRejection(declaration({ effectiveFrom: '2026-01-15' }), shortened, {
      path: '/effectiveFrom',
      code: 'OUTSIDE_EFFECTIVE_PERIOD',
    });
  });
});
