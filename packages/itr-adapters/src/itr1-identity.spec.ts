import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TaxCaseInput, TaxComputationOutput } from '@taxsuite/domain';
import { CANDIDATE_ITR1_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { describe, expect, it } from 'vitest';
import { buildItr1Ay2026_27Draft, type Itr1IdentityInput } from './itr1-ay2026-27';

const ID = '00000000-0000-4000-8000-000000000001';

const computation = {
  caseId: ID,
  ruleRelease: {
    id: ID,
    releaseCode: 'ENGINE-TEST-NON-STATUTORY',
    framework: 'ACT_1961',
    engineCompatibility: '*',
    sourceManifestHash: 'x',
  },
  engineVersion: '0.1.0',
  computationMode: 'PREVIEW',
  snapshotId: ID,
  snapshotSha256: 'a'.repeat(64),
  disclaimer: 'NOT A TAX RESULT',
  selectedRegimeCode: 'NEW',
  incomeByHead: { SALARY: '1000000.00', OTHER_SOURCES: '0.00' },
  grossTotalIncome: '1000000.00',
  deductionsAllowed: '0.00',
  totalIncome: '1000000.00',
  normalRateTax: '50000.00',
  specialRateTax: '0.00',
  rebate: '0.00',
  surcharge: '0.00',
  cess: '2000.00',
  interest: { status: 'MISSING_RULE', components: [] },
  trace: [],
  warnings: [],
  computedAt: '2026-11-23T00:00:00.000Z',
} as unknown as TaxComputationOutput;

const input = {
  credits: [],
  facts: [{ factCode: 'ITR_DUE_DATE', status: 'CONFIRMED', value: '2026-07-31' }],
} as unknown as TaxCaseInput;

const fullIdentity: Itr1IdentityInput = {
  pan: 'ABCDE1234F',
  legalName: 'Sharma',
  email: 'asha@example.test',
  mobile: '+91 98765 43210',
  representativeAssessee: false,
  identity: {
    firstName: 'Asha',
    surnameOrOrgName: 'Sharma',
    dateOfBirth: '1985-04-12',
    fatherName: 'Ravi Sharma',
    employerCategory: 'OTH',
    address: {
      residenceNo: '12',
      localityOrArea: 'MG Road',
      cityOrTownOrDistrict: 'Bengaluru',
      stateCode: '15',
      countryCode: '91',
      pinCode: '560001',
    },
    mobileCountryCode: '91',
    bankAccounts: [
      {
        ifscCode: 'HDFC0001234',
        bankName: 'Example Bank',
        accountNo: '123456789012',
        accountType: 'SB',
        useForRefund: true,
      },
    ],
  },
};

function at(payload: unknown, pointer: string): unknown {
  return pointer
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], payload);
}

// Compiling the official schema is the slow step, so each spec file builds the validator once.
let cachedValidator: Draft04StructuralValidator | undefined;
function validator(): Draft04StructuralValidator {
  cachedValidator ??= buildValidator();
  return cachedValidator;
}

function buildValidator(): Draft04StructuralValidator {
  const schemaPath = path.resolve(
    __dirname,
    '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_1',
    CANDIDATE_ITR1_SCHEMA_V1_1.schemaFileName,
  );
  return new Draft04StructuralValidator(
    { pin: CANDIDATE_ITR1_SCHEMA_V1_1, schemaBytes: readFileSync(schemaPath) },
    { allowCandidate: true },
  );
}

describe('ITR-1 identity mapping', () => {
  it('writes identity, address, mobile and bank details from the supplied values', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation,
      engineeringRelease: true,
      identity: fullIdentity,
    });
    const base = '/ITR/ITR1/PersonalInfo';
    expect(at(draft.payload, `${base}/PAN`)).toBe('ABCDE1234F');
    expect(at(draft.payload, `${base}/DOB`)).toBe('1985-04-12');
    expect(at(draft.payload, `${base}/Address/MobileNo`)).toBe(9876543210);
    expect(at(draft.payload, `${base}/Address/PinCode`)).toBe(560001);
    expect(at(draft.payload, '/ITR/ITR1/Refund/BankAccountDtls/AddtnlBankDetails/0/IFSCCode')).toBe(
      'HDFC0001234',
    );
    expect(at(draft.payload, '/ITR/ITR1/FilingStatus/AsseseeRepFlg')).toBe('N');
    expect(at(draft.payload, '/ITR/ITR1/FilingStatus/ItrFilingDueDate')).toBe('2026-07-31');
  });

  it('leaves no schema error under PersonalInfo or the refund bank section', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation,
      engineeringRelease: true,
      identity: fullIdentity,
    });
    const result = validator().validate(draft.payload);
    const identityIssues = result.issues.filter(
      (issue) =>
        issue.path?.startsWith('/ITR/ITR1/PersonalInfo') ||
        issue.path?.startsWith('/ITR/ITR1/Refund/BankAccountDtls'),
    );
    expect(identityIssues).toEqual([]);
    // The genuine gaps remain and are still reported by the pinned schema.
    expect(result.passed).toBe(false);
    expect(result.issues.map((issue) => issue.path)).toContain('/ITR/ITR1');
  });

  it('does not touch identity when the caller was not given it', () => {
    const draft = buildItr1Ay2026_27Draft({ input, computation, engineeringRelease: true });
    expect(at(draft.payload, '/ITR/ITR1/PersonalInfo')).toBeUndefined();
    expect(draft.mapping.find((entry) => entry.path === '/ITR/ITR1/PersonalInfo')?.note).toMatch(
      /may not view/,
    );
  });

  it('reports a missing PAN, DOB and bank account instead of inventing them', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation,
      engineeringRelease: true,
      identity: { ...fullIdentity, pan: null, mobile: '12', identity: null },
    });
    const gaps = draft.mapping.filter((entry) => entry.status === 'NO_SOURCE').map((e) => e.path);
    expect(gaps).toEqual(
      expect.arrayContaining([
        '/ITR/ITR1/PersonalInfo/PAN',
        '/ITR/ITR1/PersonalInfo/DOB',
        '/ITR/ITR1/Refund/BankAccountDtls',
      ]),
    );
    expect(at(draft.payload, '/ITR/ITR1/PersonalInfo/PAN')).toBeUndefined();
  });

  it('refuses to draft a representative assessee as self-filed', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation,
      engineeringRelease: true,
      identity: { ...fullIdentity, representativeAssessee: true },
    });
    expect(at(draft.payload, '/ITR/ITR1/FilingStatus/AsseseeRepFlg')).toBeUndefined();
    expect(draft.mapping).toContainEqual(
      expect.objectContaining({ path: '/ITR/ITR1/FilingStatus/AssesseeRep', status: 'NO_SOURCE' }),
    );
  });

  it('does not read a mobile number it cannot parse unambiguously', () => {
    const draft = buildItr1Ay2026_27Draft({
      input,
      computation,
      engineeringRelease: true,
      identity: { ...fullIdentity, mobile: '0098765' },
    });
    expect(at(draft.payload, '/ITR/ITR1/PersonalInfo/Address/MobileNo')).toBeUndefined();
  });
});
