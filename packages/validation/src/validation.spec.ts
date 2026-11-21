import type { ReturnAdapterContext } from '@taxsuite/tax-engine';
import { describe, expect, it } from 'vitest';

type TaxCaseInput = ReturnAdapterContext['input'];
import {
  BusinessRuleError,
  BusinessRuleSet,
  Draft04ReturnValidator,
  Draft04StructuralValidator,
  SchemaReleaseError,
  sha256Hex,
  type BusinessRule,
  type PinnedSchemaSource,
  type SchemaReleasePin,
} from './index';

const SCHEMA = {
  $schema: 'http://json-schema.org/draft-04/schema#',
  type: 'object',
  required: ['ITR'],
  additionalProperties: false,
  properties: {
    ITR: {
      type: 'object',
      required: ['Form_ITR1'],
      additionalProperties: false,
      properties: {
        Form_ITR1: {
          type: 'object',
          required: ['AssessmentYear', 'Age'],
          additionalProperties: false,
          properties: {
            AssessmentYear: { type: 'string', pattern: '^2026$' },
            Age: { type: 'integer', minimum: 0, exclusiveMinimum: true },
          },
        },
      },
    },
  },
};

const schemaText = JSON.stringify(SCHEMA);

function pinFor(bytes: string, overrides: Partial<SchemaReleasePin> = {}): SchemaReleasePin {
  return {
    schemaReleaseId: '11111111-1111-4111-8111-111111111111',
    formCode: 'ITR-1',
    assessmentYear: '2026-27',
    utilityVersion: '1.2.5',
    schemaFileName: 'test-schema.json',
    schemaVersion: 'TEST-1',
    releaseDate: '2026-06-30',
    schemaSha256: sha256Hex(bytes),
    sourceUrl: 'https://example.test/schema.json',
    retrievedOn: '2026-11-15',
    approvalStatus: 'APPROVED',
    ...overrides,
  };
}

function source(bytes = schemaText, overrides: Partial<SchemaReleasePin> = {}): PinnedSchemaSource {
  return { pin: pinFor(bytes, overrides), schemaBytes: bytes };
}

const validPayload = { ITR: { Form_ITR1: { AssessmentYear: '2026', Age: 1 } } };

describe('Draft-04 structural validation', () => {
  it('accepts a payload that satisfies a Draft-04 schema', () => {
    const result = new Draft04StructuralValidator(source()).validate(validPayload);
    expect(result).toMatchObject({ passed: true, issues: [] });
    expect(result.schemaReleaseId).toBe('11111111-1111-4111-8111-111111111111');
  });

  it('applies Draft-04 boolean exclusiveMinimum (zero is rejected)', () => {
    const result = new Draft04StructuralValidator(source()).validate({
      ITR: { Form_ITR1: { AssessmentYear: '2026', Age: 0 } },
    });
    expect(result.passed).toBe(false);
    expect(result.issues[0]).toMatchObject({
      code: 'SCHEMA_MINIMUM',
      path: '/ITR/Form_ITR1/Age',
      severity: 'ERROR',
      source: 'JSON_SCHEMA_DRAFT_04',
    });
  });

  it('reports the instance path for a missing required property', () => {
    const result = new Draft04StructuralValidator(source()).validate({
      ITR: { Form_ITR1: { AssessmentYear: '2026' } },
    });
    expect(result.passed).toBe(false);
    expect(result.issues.some((issue) => issue.code === 'SCHEMA_REQUIRED')).toBe(true);
    expect(result.issues.some((issue) => issue.message.includes('Age'))).toBe(true);
  });

  it('rejects a schema whose bytes do not match the pin', () => {
    const moved = schemaText.replace('Age', 'AgeYears');
    expect(
      () => new Draft04StructuralValidator({ pin: pinFor(schemaText), schemaBytes: moved }),
    ).toThrow(SchemaReleaseError);
    expect(
      () => new Draft04StructuralValidator({ pin: pinFor(schemaText), schemaBytes: moved }),
    ).toThrow(/hashes to/);
  });

  it('refuses schemas that do not declare Draft-04', () => {
    const draft07 = JSON.stringify({
      ...SCHEMA,
      $schema: 'http://json-schema.org/draft-07/schema#',
    });
    expect(() => new Draft04StructuralValidator(source(draft07))).toThrow(/Draft-04 only/);
  });

  it('refuses a candidate release unless explicitly allowed', () => {
    const candidate = source(schemaText, { approvalStatus: 'CANDIDATE' });
    expect(() => new Draft04StructuralValidator(candidate)).toThrow(/CA approval is required/);
    expect(
      new Draft04StructuralValidator(candidate, { allowCandidate: true }).validate(validPayload)
        .passed,
    ).toBe(true);
  });

  it('rejects malformed pins before compiling', () => {
    expect(
      () => new Draft04StructuralValidator(source(schemaText, { schemaSha256: 'abc' })),
    ).toThrow(/incomplete or malformed/);
  });

  it('rejects non-JSON schema bytes', () => {
    const bytes = '{not json';
    expect(() => new Draft04StructuralValidator(source(bytes))).toThrow(/not valid JSON/);
  });
});

describe('business validation separation', () => {
  const context = { formCode: 'ITR-1', assessmentYear: '2026-27', schemaReleaseId: 'r1' };

  const ageRule: BusinessRule = {
    code: 'ITR1.AGE.POSITIVE',
    description: 'Age must be a positive integer',
    evaluate: (payload) => {
      const age = (payload as { ITR?: { Form_ITR1?: { Age?: unknown } } }).ITR?.Form_ITR1?.Age;
      return typeof age === 'number' && age <= 0
        ? [
            {
              code: 'AGE_NOT_POSITIVE',
              path: '/ITR/Form_ITR1/Age',
              message: 'Age must be positive',
              severity: 'ERROR',
            },
          ]
        : [];
    },
  };

  it('runs independent business rules after structural validity', () => {
    const result = new BusinessRuleSet([ageRule]).run(
      { ITR: { Form_ITR1: { AssessmentYear: '2026', Age: 0 } } },
      context,
    );
    expect(result.passed).toBe(false);
    expect(result.issues[0]).toMatchObject({
      code: 'AGE_NOT_POSITIVE',
      source: 'BUSINESS_RULE:ITR1.AGE.POSITIVE',
    });
    expect(result.appliedRuleCodes).toEqual(['ITR1.AGE.POSITIVE']);
  });

  it('treats warnings as non-blocking', () => {
    const warningRule: BusinessRule = {
      code: 'ITR1.WARN',
      description: 'Emits a warning',
      evaluate: () => [{ code: 'CHECK_ME', message: 'Review this value', severity: 'WARNING' }],
    };
    expect(new BusinessRuleSet([warningRule]).run(validPayload, context).passed).toBe(true);
  });

  it('rejects duplicate rule codes', () => {
    expect(() => new BusinessRuleSet([ageRule, ageRule])).toThrow(BusinessRuleError);
  });

  it('ships no production business rules before an approved validation release', () => {
    expect(new BusinessRuleSet().size).toBe(0);
  });
});

describe('ReturnValidator orchestration', () => {
  it('validates a pinned release by id and reports unknown releases', async () => {
    const release = source();
    const validator = new Draft04ReturnValidator({ releases: [release] });

    await expect(
      validator.validateSchema(validPayload, release.pin.schemaReleaseId),
    ).resolves.toEqual({
      passed: true,
      issues: [],
    });
    await expect(validator.validateSchema(validPayload, 'unknown')).rejects.toThrow(
      /No pinned schema release/,
    );
  });

  it('runs business rules through the ReturnValidator interface', async () => {
    const release = source();
    const validator = new Draft04ReturnValidator({
      releases: [release],
      businessRules: [
        {
          code: 'ITR1.TEST.BLOCK',
          description: 'Blocks every payload',
          evaluate: () => [{ code: 'BLOCKED', message: 'Blocked by test rule', severity: 'ERROR' }],
        },
      ],
    });

    const input = {
      case: {
        id: 'case',
        firmId: 'firm',
        clientId: 'client',
        itrFormCode: 'ITR-1',
        taxPeriod: { assessmentYearLabel: '2026-27', periodCode: 'FY2025-26' },
      },
    } as unknown as TaxCaseInput;
    const context = {
      input,
      computation: {},
      schemaReleaseId: release.pin.schemaReleaseId,
      adapterVersion: 'test',
    } as unknown as ReturnAdapterContext;

    const result = await validator.validateBusinessRules(validPayload, context);
    expect(result.passed).toBe(false);
    expect(validator.businessRuleCount).toBe(1);
  });
});
