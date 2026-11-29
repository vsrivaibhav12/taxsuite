import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CANDIDATE_ITR2_SCHEMA_V1_2, Draft04StructuralValidator } from '@taxsuite/validation';
import { computeTaxCase, createAy202627Bundle } from '@taxsuite/tax-engine';
import type { TaxCaseInput } from '@taxsuite/domain';
import {
  buildItr2Ay2026_27Draft,
  checkPortalRules,
  classifyDraftIssues,
  type Itr1IdentityInput,
} from './index';

/**
 * Engine (release ACT1961.AY2026-27.R1) to the ITR-2 adapter to the official ITR-2 V1.2 schema.
 * A pass proves structure only; amounts and the questionnaire facts are owner-unverified.
 */
const identity: Itr1IdentityInput = {
  pan: 'ABCPE1234F',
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

// Compiling the official schema is the slow step, so each spec file builds the validator once.
let cachedValidator: Draft04StructuralValidator | undefined;
function validator(): Draft04StructuralValidator {
  cachedValidator ??= buildValidator();
  return cachedValidator;
}

function buildValidator(): Draft04StructuralValidator {
  const bytes = readFileSync(
    path.resolve(
      __dirname,
      '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_2',
      CANDIDATE_ITR2_SCHEMA_V1_2.schemaFileName,
    ),
  );
  return new Draft04StructuralValidator(
    { pin: CANDIDATE_ITR2_SCHEMA_V1_2, schemaBytes: bytes },
    { allowCandidate: true },
  );
}

const CASE_ID = '00000000-0000-4000-8000-0000000000c1';

function fact(id: string, factCode: string, value: string) {
  return {
    id,
    caseId: CASE_ID,
    factCode,
    value,
    status: 'CONFIRMED' as const,
    provenance: {},
    version: 1,
  };
}

const QUESTIONNAIRE = [
  ['RESIDENTIAL_STATUS', 'RES'],
  ['SEVENTH_PROVISO_139', 'N'],
  ['HELD_UNLISTED_EQ_SHARES', 'N'],
  ['FII_FPI', 'N'],
  ['FOREIGN_ASSETS', 'NO'],
] as const;

const salary = {
  id: '00000000-0000-4000-8000-0000000000e1',
  headCode: 'SALARY',
  sourceName: 'Employer A',
  grossAmount: '1500000.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    employerName: 'Employer A',
    employerTan: 'BLRA12345B',
    employerAddress: {
      addrDetail: '1 MG Road',
      cityOrTownOrDistrict: 'Bengaluru',
      stateCode: '15',
      pinCode: '560001',
    },
  },
};

const property = (details: Record<string, unknown>) => ({
  id: '00000000-0000-4000-8000-0000000000e9',
  headCode: 'HOUSE_PROPERTY',
  subheadCode: 'LET_OUT',
  sourceName: 'Flat in Pune',
  grossAmount: '120000.00',
  exemptAmount: '0.00',
  currencyCode: 'INR',
  details: {
    propertyType: 'LET_OUT',
    tenantName: 'Ravi Kumar',
    address: {
      addrDetail: '14 Park Street',
      cityOrTownOrDistrict: 'Pune',
      stateCode: '27',
      countryCode: '91',
      pinCode: '411001',
    },
    ...details,
  },
});

function caseInput(
  items: unknown[],
  losses: unknown[],
  regime: 'OLD' | 'NEW',
  questionnaire: boolean,
) {
  return {
    case: {
      id: CASE_ID,
      firmId: '00000000-0000-4000-8000-0000000000f1',
      clientId: '00000000-0000-4000-8000-0000000000a1',
      taxPeriod: {
        id: '00000000-0000-4000-8000-0000000000b1',
        framework: 'ACT_1961',
        periodKind: 'FINANCIAL_YEAR',
        periodCode: 'FY2025-26',
        periodStart: '2025-04-01',
        periodEnd: '2026-03-31',
        assessmentYearLabel: 'AY 2026-27',
      },
      purpose: 'ORIGINAL',
      status: 'READY_FOR_REVIEW',
      version: 1,
    },
    facts: [
      fact('00000000-0000-4000-8000-0000000000a2', 'ITR_DUE_DATE', '2026-07-31'),
      fact('00000000-0000-4000-8000-0000000000a3', 'ITR_FILING_DATE', '2026-07-20'),
      ...(questionnaire
        ? QUESTIONNAIRE.map(([code, value], index) =>
            fact(
              `00000000-0000-4000-8000-0000000001${String(index).padStart(2, '0')}`,
              code,
              value,
            ),
          )
        : []),
    ],
    incomeItems: items,
    capitalTransactions: [],
    deductions: [],
    credits: [
      {
        id: '00000000-0000-4000-8000-0000000000d1',
        creditType: 'TDS',
        deductorOrBank: 'Employer A',
        amountClaimed: '100000.00',
        details: {},
      },
    ],
    losses,
    elections: [
      {
        id: '00000000-0000-4000-8000-0000000000d9',
        electionCode: 'REGIME_PREFERENCE',
        selectedValue: regime === 'OLD' ? 'OLD_REGIME' : 'NEW_REGIME',
      },
    ],
    accountingSnapshotRefs: [],
  } as unknown as TaxCaseInput;
}

function build(
  items: unknown[],
  options: {
    losses?: unknown[];
    regime?: 'OLD' | 'NEW';
    questionnaire?: boolean;
    capitalTransactions?: unknown[];
  } = {},
) {
  const base = caseInput(
    items,
    options.losses ?? [],
    options.regime ?? 'OLD',
    options.questionnaire ?? true,
  );
  const request = {
    input: { ...base, capitalTransactions: options.capitalTransactions ?? [] } as typeof base,
    rules: createAy202627Bundle(),
    engineVersion: '0.1.0',
    computedAt: '2026-06-01T10:00:00Z',
    mode: 'FINAL' as const,
    snapshot: {
      id: '00000000-0000-4000-8000-0000000000f2',
      sha256: 'a'.repeat(64),
      confirmed: true,
    },
  };
  const computation = computeTaxCase(request);
  const draft = buildItr2Ay2026_27Draft({
    input: request.input,
    computation,
    engineeringRelease: false,
    wholeRupeeRounding: true,
    identity,
    softwareIdentity: {
      swVersionNo: '1.0',
      swCreatedBy: 'SW00000000',
      jsonCreatedBy: 'SW00000000',
      intermediaryCity: 'Bengaluru',
      jsonCreationDate: '2026-11-27',
    },
  });
  return {
    computation,
    draft,
    issues: classifyDraftIssues(validator().validate(draft.payload).issues, draft.mapping),
  };
}

const at = (payload: unknown, pointer: string): unknown =>
  pointer
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], payload);

const gaps = (draft: { mapping: Array<{ path: string; status: string }> }) =>
  draft.mapping.filter((entry) => !entry.status.startsWith('MAPPED')).map((entry) => entry.path);

describe('ITR-2 AY 2026-27: house property loss to the official schema', () => {
  it('a let-out loss set off in the old regime and carried forward above the cap', () => {
    // 1,20,000 - 36,000 - 4,00,000 interest = -3,16,000: Rs 2,00,000 against salary, 1,16,000 carried.
    const { draft, issues } = build(
      [
        salary,
        property({
          interestOnBorrowedCapital: '400000.00',
          loan: {
            lender: 'B',
            lenderName: 'Example Bank',
            accountNo: 'LN1',
            loanDate: '2020-06-15',
            totalLoanAmount: '3000000.00',
            outstandingAmount: '2500000.00',
          },
        }),
      ],
      { regime: 'OLD' },
    );
    expect(issues).toEqual([]);
    expect(at(draft.payload, '/ITR/ITR2/ScheduleHP/TotalIncomeChargeableUnHP')).toBe(-316000);
    expect(at(draft.payload, '/ITR/ITR2/ScheduleCYLA/Salary/IncCYLA/HPlossCurYrSetoff')).toBe(
      200000,
    );
    expect(
      at(draft.payload, '/ITR/ITR2/ScheduleCYLA/LossRemAftSetOff/BalHPlossCurYrAftSetoff'),
    ).toBe(116000);
    expect(
      at(
        draft.payload,
        '/ITR/ITR2/ScheduleCFL/TotalLossCFSummary/LossSummaryDetail/TotalHPPTILossCF',
      ),
    ).toBe(116000);
    expect(at(draft.payload, '/ITR/ITR2/PartB-TI/CurrentYearLoss')).toBe(200000);
    expect(at(draft.payload, '/ITR/ITR2/PartB-TI/IncomeFromHP')).toBe(0);
    // Salary 15,00,000 - 50,000 standard deduction - 2,00,000 loss.
    expect(at(draft.payload, '/ITR/ITR2/PartB-TI/GrossTotalIncome')).toBe(1250000);
    // The unmapped entries are the work list; the only ones left are the employer-independent gaps.
    expect(gaps(draft)).toEqual([]);
  });

  it('puts a brought-forward loss in the year it came from and asks for its filing date', () => {
    const losses = [
      {
        id: '00000000-0000-4000-8000-000000000091',
        lossHeadCode: 'HOUSE_PROPERTY',
        lossTypeCode: 'HP_LOSS',
        originPeriodCode: 'FY2023-24',
        openingAmount: '50000.00',
        utilisedAmount: '0.00',
        closingAmount: '50000.00',
        verified: true,
      },
    ];
    const { draft } = build(
      [
        salary,
        property({
          interestOnBorrowedCapital: '0.00',
          localTaxes: '0.00',
          grossAmount: '360000.00',
        }),
      ],
      { losses, regime: 'NEW' },
    );
    expect(
      at(draft.payload, '/ITR/ITR2/ScheduleBFLA/HP/IncBFLA/BFlossPrevYrUndSameHeadSetoff'),
    ).toBe(50000);
    expect(
      at(
        draft.payload,
        '/ITR/ITR2/ScheduleCFL/LossCFFromPrev2ndYearFromAY/CarryFwdLossDetail/TotalHPPTILossCF',
      ),
    ).toBe(50000);
    expect(gaps(draft)).toContain(
      '/ITR/ITR2/ScheduleCFL/LossCFFromPrev2ndYearFromAY/CarryFwdLossDetail/DateOfFiling',
    );
  });

  it('reports the questionnaire answers and employer address as gaps instead of inventing them', () => {
    const bare = { ...salary, details: { employerName: 'Employer A' } };
    const { draft } = build([bare], { questionnaire: false });
    const missing = gaps(draft);
    expect(missing).toEqual(
      expect.arrayContaining([
        '/ITR/ITR2/PartA_GEN1/FilingStatus/ResidentialStatus',
        '/ITR/ITR2/PartA_GEN1/FilingStatus/FiiFpiFlag',
        '/ITR/ITR2/PartB_TTI/AssetOutIndiaFlag',
        '/ITR/ITR2/ScheduleS/Salaries/0/AddressDetail',
      ]),
    );
  });
});

const equity = (id: string, overrides: Record<string, unknown>) => ({
  id: `00000000-0000-4000-8000-0000000000${id}`,
  assetClass: 'LISTED_EQUITY',
  assetIdentifier: 'INE002A01018',
  transactionType: 'TRANSFER',
  quantity: '100',
  transferExpenses: '0.00',
  improvementCost: '0.00',
  sttAmount: '500.00',
  details: { assetDescription: 'Example Industries' },
  ...overrides,
});

describe('ITR-2 AY 2026-27: listed-equity capital gains', () => {
  it('writes Schedule CG, 112A, CYLA, SI and the special-rate tax for a short- and a long-term sale', () => {
    const { computation, draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        equity('c1', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
        equity('c2', {
          acquisitionDate: '2024-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '600000.00',
          acquisitionCost: '400000.00',
        }),
      ],
    });
    // 2,00,000 short-term at 20% and 2,00,000 long-term (1,25,000 of it exempt from tax but still in total income).
    expect(computation.incomeByHead['CAPITAL_GAINS']).toBe('400000.00');
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const itr2 = (draft.payload as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;
    expect(itr2.ScheduleCGFor23.ShortTermCapGainFor23.EquityMFonSTT[0].MFSectionCode).toBe('1A');
    expect(itr2.ScheduleCGFor23.ShortTermCapGainFor23.TotalSTCG).toBe(200000);
    expect(itr2.ScheduleCGFor23.LongTermCapGain23.TotalLTCG).toBe(200000);
    expect(itr2.Schedule112A.Balance112A).toBe(200000);
    expect(itr2['PartB-TI'].CapGain.TotalCapGains).toBe(400000);
    expect(itr2['PartB-TI'].IncChargeTaxSplRate111A112).toBe(400000);
    expect(itr2.ScheduleSI.SplCodeRateTax).toEqual([
      { SecCode: '1A', SplRatePercent: 20, SplRateInc: 200000, SplRateIncTax: 40000 },
      { SecCode: '2A', SplRatePercent: 12.5, SplRateInc: 75000, SplRateIncTax: 9375 },
    ]);
    expect(itr2.PartB_TTI.ComputationOfTaxLiability.TaxPayableOnTI.TaxAtSpecialRates).toBe(49375);
    // The structural validator must find nothing wrong with what was written.
    // Nothing the schema or the department's ITR-2 arithmetic rules can object to.
    expect(issues).toEqual([]);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });

  it('maps indexed-option property as the portal does: unindexed gain in income, excess tax as relief', () => {
    const { computation, draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        equity('c3', {
          assetClass: 'IMMOVABLE_PROPERTY',
          assetIdentifier: undefined,
          sttAmount: '0.00',
          acquisitionDate: '2018-04-01',
          transferDate: '2025-10-01',
          grossConsideration: '5500000.00',
          acquisitionCost: '4000000.00',
        }),
      ],
    });
    // Unindexed gain 15,00,000 is in total income; tax 1,87,500 less relief 1,61,785.71.
    expect(computation.incomeByHead['CAPITAL_GAINS']).toBe('1500000.00');
    expect(computation.specialRateTax).toBe('25714.29');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const itr2 = (draft.payload as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;
    const row = itr2.ScheduleCGFor23.LongTermCapGain23.SaleofLandBuild.SaleofLandBuildDtls[0];
    expect(row.LTCGonImmvblPrprty).toBe(1500000);
    expect(row.ExcessAmtSec1121a).toBe(161786);
    expect(itr2.ScheduleCGFor23.LongTermCapGain23.SaleofLandBuild.TotalExcessTax).toBe(161786);
    expect(itr2.ScheduleSI.SplCodeRateTax[0]).toMatchObject({ SecCode: '21', SplRateInc: 1500000 });
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
    expect(issues).toEqual([]);
  });

  it('nets a loss inside the same rate category and reports no gap', () => {
    const { draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        equity('c4', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
        equity('c5', {
          acquisitionDate: '2025-05-01',
          transferDate: '2025-09-01',
          grossConsideration: '100000.00',
          acquisitionCost: '150000.00',
        }),
      ],
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const itr2 = (draft.payload as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;
    expect(itr2.ScheduleCGFor23.ShortTermCapGainFor23.TotalSTCG).toBe(150000);
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
    expect(issues).toEqual([]);
    expect(checkPortalRules(draft.payload)).toEqual([]);
  });
});

const asset = (id: string, overrides: Record<string, unknown>) => ({
  id: `00000000-0000-4000-8000-0000000000${id}`,
  assetClass: 'UNLISTED_SHARES',
  transactionType: 'TRANSFER',
  transferExpenses: '0.00',
  improvementCost: '0.00',
  sttAmount: '0.00',
  details: {},
  ...overrides,
});

describe('ITR-2 AY 2026-27: property, other assets, virtual digital assets and losses', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const itr2Of = (draft: { payload: unknown }): Record<string, any> =>
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (draft.payload as { ITR: { ITR2: Record<string, any> } }).ITR.ITR2;

  it('maps long-term land without indexation with a s.54EC exemption', () => {
    const { computation, draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        asset('d1', {
          assetClass: 'IMMOVABLE_PROPERTY',
          acquisitionDate: '2023-03-01',
          transferDate: '2025-10-01',
          grossConsideration: '5000000.00',
          acquisitionCost: '2000000.00',
          details: {
            exemptionSection: '54EC',
            newAssetCost: '500000.00',
            newAssetDate: '2025-11-15',
          },
        }),
      ],
    });
    // 30,00,000 gain less 5,00,000 exempt.
    expect(computation.incomeByHead['CAPITAL_GAINS']).toBe('2500000.00');
    const itr2 = itr2Of(draft);
    const row = itr2.ScheduleCGFor23.LongTermCapGain23.SaleofLandBuild.SaleofLandBuildDtls[0];
    expect(row.Balance).toBe(3000000);
    expect(row.ExemptionOrDednUs54.ExemptionOrDednUs54Dtls).toEqual([
      { ExemptionSecCode: '54EC', ExemptionAmount: 500000 },
    ]);
    expect(row.LTCGonImmvblPrprty).toBe(2500000);
    expect(row.TaxSec1121a).toBe(312500);
    expect(row.ExcessAmtSec1121a).toBe(0);
    expect(itr2.ScheduleCGFor23.LongTermCapGain23.TotalLTCG).toBe(2500000);
    expect(itr2.ScheduleCGFor23.DeducClaimInfo.TotDeductClaim).toBe(500000);
    expect(itr2.ScheduleSI.SplCodeRateTax[0].SecCode).toBe('21');
    // The buyer's state and country are not captured, so the draft asks for them.
    expect(gaps(draft)).toContain('/ITR/ITR2/ScheduleCGFor23/TrnsfImmblPrprty');
    expect(issues).toEqual([]);
  });

  it('maps short-term unlisted shares as other assets at slab rates', () => {
    const { computation, draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        asset('d2', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '800000.00',
          acquisitionCost: '500000.00',
        }),
      ],
    });
    expect(computation.incomeByHead['CAPITAL_GAINS']).toBe('300000.00');
    const itr2 = itr2Of(draft);
    expect(itr2.ScheduleCGFor23.ShortTermCapGainFor23.SaleOnOtherAssets.CapgainonAssets).toBe(
      300000,
    );
    expect(itr2['PartB-TI'].CapGain.ShortTerm.ShortTermAppRate).toBe(300000);
    expect(itr2.ScheduleSI).toBeUndefined();
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
    expect(issues).toEqual([]);
  });

  it('maps a virtual digital asset sale with Schedule VDA and 30% tax', () => {
    const { draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        asset('d3', {
          assetClass: 'VDA_CRYPTO',
          acquisitionDate: '2025-05-01',
          transferDate: '2025-11-01',
          grossConsideration: '300000.00',
          acquisitionCost: '100000.00',
        }),
      ],
    });
    const itr2 = itr2Of(draft);
    expect(itr2.ScheduleVDA.ScheduleVDADtls[0].IncomeFromVDA).toBe(200000);
    expect(itr2.ScheduleCGFor23.IncmFromVDATrnsf).toBe(200000);
    expect(itr2['PartB-TI'].CapGain.CapGains30Per115BBH).toBe(200000);
    expect(itr2.ScheduleSI.SplCodeRateTax[0]).toMatchObject({
      SecCode: '5BBH',
      SplRateIncTax: 60000,
    });
    expect(issues).toEqual([]);
  });

  it('sets a brought-forward long-term loss against a long-term gain and asks for its filing date', () => {
    const losses = [
      {
        id: '00000000-0000-4000-8000-0000000000a9',
        lossHeadCode: 'CAPITAL_GAINS_LTCL',
        lossTypeCode: 'BROUGHT_FORWARD',
        originPeriodCode: 'FY2023-24',
        openingAmount: '60000.00',
        utilisedAmount: '0.00',
        closingAmount: '60000.00',
        verified: true,
      },
    ];
    const { draft, issues } = build([salary], {
      regime: 'NEW',
      losses,
      capitalTransactions: [
        equity('d4', {
          acquisitionDate: '2024-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '600000.00',
          acquisitionCost: '400000.00',
        }),
      ],
    });
    const itr2 = itr2Of(draft);
    expect(itr2.ScheduleBFLA.LTCG12_5Per.IncBFLA).toEqual({
      IncOfCurYrUndHeadFromCYLA: 200000,
      BFlossPrevYrUndSameHeadSetoff: 60000,
      IncOfCurYrAfterSetOffBFLosses: 140000,
    });
    expect(itr2.ScheduleCFL.LossCFFromPrev2ndYearFromAY.CarryFwdLossDetail.TotalLTCGPTILossCF).toBe(
      60000,
    );
    expect(itr2.ScheduleCFL.AdjTotBFLossInBFLA.LossSummaryDetail.TotalLTCGPTILossCF).toBe(60000);
    expect(itr2.ScheduleCFL.TotalLossCFSummary.LossSummaryDetail.TotalLTCGPTILossCF).toBe(0);
    expect(gaps(draft)).toContain(
      '/ITR/ITR2/ScheduleCFL/LossCFFromPrev2ndYearFromAY/CarryFwdLossDetail/DateOfFiling',
    );
    // The only thing the schema still wants is the filing date the case cannot yet give.
    expect(issues.map((issue) => issue.pointer)).toEqual([
      '/ITR/ITR2/ScheduleCFL/LossCFFromPrev2ndYearFromAY/CarryFwdLossDetail/DateOfFiling',
    ]);
  });

  it('writes the filing date of the earlier return when the loss records it', () => {
    const { draft, issues } = build([salary], {
      regime: 'NEW',
      losses: [
        {
          id: '00000000-0000-4000-8000-0000000000aa',
          lossHeadCode: 'CAPITAL_GAINS_LTCL',
          lossTypeCode: 'BROUGHT_FORWARD',
          originPeriodCode: 'FY2023-24',
          openingAmount: '60000.00',
          utilisedAmount: '0.00',
          closingAmount: '60000.00',
          verified: true,
          priorReturnFilingDate: '2024-07-25',
        },
      ],
      capitalTransactions: [
        equity('db', {
          acquisitionDate: '2024-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '600000.00',
          acquisitionCost: '400000.00',
        }),
      ],
    });
    expect(
      itr2Of(draft).ScheduleCFL.LossCFFromPrev2ndYearFromAY.CarryFwdLossDetail.DateOfFiling,
    ).toBe('2024-07-25');
    expect(issues).toEqual([]);
  });

  it('sets a short-term loss on shares against a long-term gain across categories (table E)', () => {
    const { draft, issues } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        asset('d5', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '400000.00',
          acquisitionCost: '500000.00',
        }),
        equity('d6', {
          acquisitionDate: '2024-01-01',
          transferDate: '2025-08-01',
          grossConsideration: '600000.00',
          acquisitionCost: '400000.00',
        }),
      ],
    });
    const itr2 = itr2Of(draft);
    const tableE = itr2.ScheduleCGFor23.CurrYrLosses;
    expect(tableE.InLossSetOff.StclSetoffAppRate).toBe(100000);
    expect(tableE.InLtcg12_5Per.StclSetoffAppRate).toBe(100000);
    expect(tableE.InLtcg12_5Per.CurrYrCapGain).toBe(100000);
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
    expect(issues).toEqual([]);
  });

  it('sets a house-property loss off against short-term gains in the old regime', () => {
    const { draft, issues } = build([property({ interestOnBorrowedCapital: '400000.00' })], {
      regime: 'OLD',
      capitalTransactions: [
        equity('d8', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '500000.00',
          acquisitionCost: '300000.00',
        }),
      ],
    });
    const itr2 = itr2Of(draft);
    const cyla = itr2.ScheduleCYLA.STCG20Per.IncCYLA;
    expect(cyla.IncOfCurYrUnderThatHead).toBe(200000);
    expect(cyla.HPlossCurYrSetoff).toBeGreaterThan(0);
    expect(cyla.IncOfCurYrAfterSetOff).toBe(200000 - cyla.HPlossCurYrSetoff);
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
    expect(issues.filter((issue) => issue.code !== 'SCHEMA_REQUIRED')).toEqual([]);
  });

  it('sets a s.111A loss off against a slab-rate gain across categories (table E)', () => {
    const { draft } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        equity('d9', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '100000.00',
          acquisitionCost: '150000.00',
        }),
        asset('da', {
          acquisitionDate: '2025-06-01',
          transferDate: '2025-12-01',
          grossConsideration: '400000.00',
          acquisitionCost: '300000.00',
        }),
      ],
    });
    const tableE = itr2Of(draft).ScheduleCGFor23.CurrYrLosses;
    expect(tableE.InLossSetOff.StclSetoff20Per).toBe(50000);
    expect(tableE.InStcgAppRate.StclSetoff20Per).toBe(50000);
    expect(tableE.InStcgAppRate.CurrYrCapGain).toBe(50000);
    expect(gaps(draft)).not.toContain('/ITR/ITR2/ScheduleCGFor23');
  });

  it('keeps a gap for exemptions the schema has no row for (s.54G)', () => {
    const { draft } = build([salary], {
      regime: 'NEW',
      capitalTransactions: [
        asset('d7', {
          assetClass: 'IMMOVABLE_PROPERTY',
          acquisitionDate: '2023-03-01',
          transferDate: '2025-10-01',
          grossConsideration: '5000000.00',
          acquisitionCost: '2000000.00',
          details: {
            exemptionSection: '54G',
            propertyKind: 'INDUSTRIAL_UNDERTAKING',
            shiftedFromUrbanArea: 'true',
            newAssetCost: '1000000.00',
            newAssetDate: '2025-12-01',
          },
        }),
      ],
    });
    expect(gaps(draft)).toContain('/ITR/ITR2/ScheduleCGFor23');
  });
});

describe('ITR-2 portal rules (V1.0) on the adapter output', () => {
  const lossCase = () =>
    build([salary, property({ interestOnBorrowedCapital: '400000.00' })], { regime: 'OLD' });

  it('accepts the loss case, the new-regime case and a case with a brought-forward loss', () => {
    expect(checkPortalRules(lossCase().draft.payload)).toEqual([]);
    expect(checkPortalRules(build([salary], { regime: 'NEW' }).draft.payload)).toEqual([]);
    const losses = [
      {
        id: '00000000-0000-4000-8000-000000000091',
        lossHeadCode: 'HOUSE_PROPERTY',
        lossTypeCode: 'HP_LOSS',
        originPeriodCode: 'FY2023-24',
        openingAmount: '50000.00',
        utilisedAmount: '0.00',
        closingAmount: '50000.00',
        verified: true,
      },
    ];
    const withBf = build([salary, property({ grossAmount: '360000.00' })], {
      losses,
      regime: 'NEW',
    });
    expect(checkPortalRules(withBf.draft.payload)).toEqual([]);
  });

  it('writes the TDS schedule from the salary entry and checks the claim against it (rule 493)', () => {
    const { draft } = lossCase();
    expect(at(draft.payload, '/ITR/ITR2/ScheduleTDS1/TotalTDSonSalaries')).toBe(100000);
    const broken = structuredClone(draft.payload) as Record<string, unknown>;
    (at(broken, '/ITR/ITR2/ScheduleTDS1') as Record<string, unknown>)['TotalTDSonSalaries'] = 90000;
    expect(checkPortalRules(broken).map((violation) => violation.rule)).toContain(493);
  });

  it('flags tampered figures with the rule numbers of the document', () => {
    const tamper = (pointer: string, value: number): number[] => {
      const copy = structuredClone(lossCase().draft.payload) as Record<string, unknown>;
      const keys = pointer.split('/').filter(Boolean);
      const last = keys.pop() as string;
      (
        keys.reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], copy) as Record<
          string,
          unknown
        >
      )[last] = value;
      return checkPortalRules(copy).map((violation) => violation.rule);
    };
    expect(tamper('/ITR/ITR2/ScheduleS/NetSalary', 1)).toContain(25);
    expect(tamper('/ITR/ITR2/ScheduleCYLA/TotalLossSetOff/TotHPlossCurYrSetoff', 250000)).toContain(
      249,
    );
    expect(tamper('/ITR/ITR2/PartB-TI/GrossTotalIncome', 5)).toContain(505);
    expect(tamper('/ITR/ITR2/PartB_TTI/ComputationOfTaxLiability/GrossTaxLiability', 5)).toContain(
      525,
    );
    expect(tamper('/ITR/ITR2/PartB_TTI/Refund/RefundDue', 9)).toContain(536);
    expect(tamper('/ITR/ITR2/PartB-TI/LossesOfCurrentYearCarriedFwd', 1)).toContain(486);
  }, 15000);

  it('gaps a TDS credit that matches no salary employer', () => {
    const request = build([{ ...salary, details: { employerName: 'Employer A' } }]);
    expect(gaps(request.draft)).toContain('/ITR/ITR2/ScheduleTDS1');
  });
});
