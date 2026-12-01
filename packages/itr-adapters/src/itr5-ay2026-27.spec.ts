import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  buildBooksStatements,
  computeFirm,
  computeFirmInterest,
  type FirmPartnerInput,
} from '@taxsuite/tax-engine';
import { CANDIDATE_ITR5_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { describe, expect, it } from 'vitest';
import { classifyDraftIssues } from './draft-validation';
import { buildItr5Ay2026_27Draft, type Itr5DraftInput, type Itr5Partner } from './itr5-ay2026-27';

/**
 * Firm books and partners to the ITR-5 adapter to the official ITR-5 V1.1 schema. A pass proves
 * structure and the statements' arithmetic only; the amounts and the questionnaire facts are
 * owner-unverified (A-120 to A-129).
 */
const ledger = (
  ledgerName: string,
  line: string,
  closingAmount: string,
  closingSide: 'DR' | 'CR',
) => ({
  ledgerName,
  closingAmount,
  closingSide,
  line,
});

function books(salaries: string, profit: { capital: string; bank: string; debtors: string }) {
  return buildBooksStatements({
    ledgers: [
      ledger('Partners capital', 'BS_CAPITAL', profit.capital, 'CR'),
      ledger('Sundry Creditors', 'BS_CREDITORS', '200000.00', 'CR'),
      ledger('Furniture', 'BS_FIXED_ASSET_NET', '400000.00', 'DR'),
      ledger('Cash and bank', 'BS_BANK', profit.bank, 'DR'),
      ledger('Sundry Debtors', 'BS_DEBTORS', profit.debtors, 'DR'),
      ledger('Sales', 'PL_SALES_GOODS', '3000000.00', 'CR'),
      ledger('Purchases', 'PL_PURCHASES', '1500000.00', 'DR'),
      ledger('Salaries', 'PL_EXP_SALARY_WAGES', salaries, 'DR'),
      ledger('Interest', 'PL_EXP_INTEREST', '100000.00', 'DR'),
      ledger('Rent', 'PL_EXP_RENT', '100000.00', 'DR'),
      ledger('Depreciation', 'PL_EXP_DEPRECIATION', '100000.00', 'DR'),
    ],
    stock: {
      openingFinishedGoods: '0',
      closingFinishedGoods: '0',
      closingRawMaterial: '0',
      closingWorkInProgress: '0',
      closingStores: '0',
    },
  });
}

const addr = { addrDetail: '12 MG Road', city: 'Bengaluru', stateCode: '15', countryCode: '91' };
const partners = (a: string, b: string): Itr5Partner[] => [
  {
    name: 'Asha Sharma',
    pan: 'ABCPE1234F',
    status: 'IND_WORKING',
    profitSharePercent: '50',
    interestRatePercent: '12',
    remunerationPaid: a,
    interestPaid: '40000',
    address: addr,
  },
  {
    name: 'Ravi Rao',
    pan: 'ABCPR5678G',
    status: 'IND_WORKING',
    profitSharePercent: '50',
    interestRatePercent: '12',
    remunerationPaid: b,
    interestPaid: '20000',
    address: addr,
  },
];

function build(
  a: string,
  b: string,
  salaries: string,
  bs: { capital: string; bank: string; debtors: string },
  extra: Partial<Itr5DraftInput> = {},
) {
  const statements = books(salaries, bs);
  const p = partners(a, b);
  const firmInputs: FirmPartnerInput[] = p.map((x) => ({
    partnerKey: x.name,
    name: x.name,
    profitSharePercent: x.profitSharePercent,
    isWorkingPartner: true,
    remunerationPaid: x.remunerationPaid,
    interestPaid: x.interestPaid,
    interestRatePercent: x.interestRatePercent,
    deedAuthorisesRemuneration: true,
    deedAuthorisesInterest: true,
  }));
  const firmComputation = computeFirm({
    netProfitPerBooks: statements.profitAndLoss.pbt.toFixed(2),
    bookDepreciation: '100000',
    taxDepreciation: '100000',
    otherAdditions: '0',
    otherDeductions: '0',
    partners: firmInputs,
  });
  const draft = buildItr5Ay2026_27Draft({
    firm: {
      pan: 'AAAFS1234K',
      name: 'Sharma and Rao',
      entityKind: 'FIRM',
      dateOfFormation: '2015-04-01',
      address: {
        residenceNo: '12',
        localityOrArea: 'MG Road',
        cityOrTownOrDistrict: 'Bengaluru',
        stateCode: '15',
        countryCode: '91',
        pinCode: '560001',
      },
      mobileCountryCode: '91',
      mobile: '9876543210',
      email: 'firm@example.test',
    },
    statements,
    firmComputation,
    partners: p,
    taxDepreciation: '100000',
    facts: { RESIDENTIAL_STATUS: 'RES', ITR_DUE_DATE: '2026-10-31', ITR_FILING_DATE: '2026-10-20' },
    filingPurpose: 'ORIGINAL',
    taxesPaid: { advanceTax: '0', tds: '0', tcs: '0', selfAssessment: '0' },
    softwareIdentity: {
      swVersionNo: '1.0',
      swCreatedBy: 'SW00000000',
      jsonCreatedBy: 'SW00000000',
      intermediaryCity: 'Bengaluru',
      jsonCreationDate: '2026-12-01',
    },
    ...extra,
  });
  return { draft, firmComputation, statements };
}

let cached: Draft04StructuralValidator | undefined;
function validator(): Draft04StructuralValidator {
  cached ??= new Draft04StructuralValidator(
    {
      pin: CANDIDATE_ITR5_SCHEMA_V1_1,
      schemaBytes: readFileSync(
        path.resolve(
          __dirname,
          '../../../knowledge-base/04_Forms_and_Schemas/AY_2026_27/ITR_5',
          CANDIDATE_ITR5_SCHEMA_V1_1.schemaFileName,
        ),
      ),
    },
    { allowCandidate: true },
  );
  return cached;
}

const at = (payload: unknown, pointer: string): unknown =>
  pointer
    .split('/')
    .filter(Boolean)
    .reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], payload);

const within = { capital: '1000000.00', bank: '500000.00', debtors: '900000.00' };

describe('ITR-5 AY 2026-27: a firm on regular books to the official schema', () => {
  it('has no schema defect and only the gaps it reports itself', () => {
    const { draft } = build('250000', '150000', '600000.00', within);
    const issues = classifyDraftIssues(validator().validate(draft.payload).issues, draft.mapping);
    expect(
      issues.filter((i) => i.category === 'SCHEMA_DEFECT').map((i) => `${i.pointer}: ${i.message}`),
    ).toEqual([]);
    const gapPaths = new Set(
      draft.mapping.filter((e) => !e.status.startsWith('MAPPED')).map((e) => e.path),
    );
    const unexplained = issues.filter(
      (i) => !gapPaths.has(i.pointer) && ![...gapPaths].some((g) => i.pointer.startsWith(`${g}/`)),
    );
    expect(unexplained.map((i) => `${i.pointer}: ${i.message}`)).toEqual([]);
  });

  it('writes partner remuneration on its own line, equal to the partners table (rule 165)', () => {
    const { draft } = build('250000', '150000', '600000.00', within);
    const p = draft.payload;
    expect(at(p, '/ITR/ITR5/PARTA_PL/DebitsToPL/DebitPlAcnt/SalRemuneration')).toBe(400000);
    expect(at(p, '/ITR/ITR5/PARTA_PL/DebitsToPL/DebitPlAcnt/EmployeeComp/SalsWages')).toBe(200000);
    expect(at(p, '/ITR/ITR5/PARTA_PL/DebitsToPL/DebitPlAcnt/InterestExpdrtDtls/ResPartners')).toBe(
      60000,
    );
    expect(at(p, '/ITR/ITR5/PARTA_PL/DebitsToPL/DebitPlAcnt/InterestExpdrtDtls/ResOthers')).toBe(
      40000,
    );
    const members = at(p, '/ITR/ITR5/PartA_GEN2/PartnerOrMemberInfo') as Array<{
      RemunerationPaid: number;
    }>;
    expect(members.reduce((s, m) => s + m.RemunerationPaid, 0)).toBe(400000);
    expect(at(p, '/ITR/ITR5/PARTA_PL/DebitsToPL/DebitPlAcnt/PBT')).toBe(600000);
  });

  it('carries the business income to Part B-TI and the firm tax', () => {
    const { draft, firmComputation } = build('250000', '150000', '600000.00', within);
    const p = draft.payload;
    expect(firmComputation.businessIncome).toBe('600000.00');
    expect(at(p, '/ITR/ITR5/CorpScheduleBP/IncChrgUnHdProftGain')).toBe(600000);
    expect(at(p, '/ITR/ITR5/PartB-TI/TotalIncome')).toBe(600000);
    // 30% of 6,00,000 = 1,80,000; cess 7,200.
    expect(
      at(p, '/ITR/ITR5/PartB_TTI/ComputationOfTaxLiability/TaxPayableOnTI/TaxAtNormalRates'),
    ).toBe(180000);
    expect(at(p, '/ITR/ITR5/PartB_TTI/ComputationOfTaxLiability/NetTaxLiability')).toBe(187200);
    expect(at(p, '/ITR/ITR5/PartA_GEN1/OrgFirmInfo/SubStatus')).toBe('10');
  });

  it('adds the s.40(b) excess back in Part A-OI and Schedule BP', () => {
    // Partner remuneration 10,00,000 against a limit of 9,00,000: 1,00,000 disallowed.
    const { draft, firmComputation } = build('600000', '400000', '1000000.00', {
      capital: '1000000.00',
      bank: '300000.00',
      debtors: '700000.00',
    });
    const p = draft.payload;
    expect(firmComputation.s40bDisallowed).toBe('100000.00');
    expect(at(p, '/ITR/ITR5/PARTA_OI/AmtDisallUs40/IntSalBonPartner')).toBe(100000);
    expect(at(p, '/ITR/ITR5/PARTA_OI/AmtDisallUs40/TotAmtDisallUs40')).toBe(100000);
    expect(at(p, '/ITR/ITR5/CorpScheduleBP/BusinessIncOthThanSpec/AmtDebPLDisallowUs40')).toBe(
      100000,
    );
    expect(at(p, '/ITR/ITR5/CorpScheduleBP/IncChrgUnHdProftGain')).toBe(300000);
    expect(
      draft.mapping.some(
        (e) => e.path.endsWith('IncChrgUnHdProftGain') && !e.status.startsWith('MAPPED'),
      ),
    ).toBe(false);
  });

  it('balances the balance sheet and pins the archived schema release', () => {
    const { draft } = build('250000', '150000', '600000.00', within);
    const bs = at(draft.payload, '/ITR/ITR5/PARTA_BS/FundSrc') as { TotFundSrc: number };
    const apply = at(draft.payload, '/ITR/ITR5/PARTA_BS/FundApply') as { TotFundApply: number };
    expect(bs.TotFundSrc).toBe(apply.TotFundApply);
    expect(CANDIDATE_ITR5_SCHEMA_V1_1.schemaSha256).toBe(
      '3bb5f158f63556c3b91706de2901dba7e4c71039e12ec7a181c4dfc96fead6a9',
    );
  });
});

describe('ITR-5 interest, bank, verification and audit details', () => {
  const issuesOf = (draft: ReturnType<typeof build>['draft']) =>
    classifyDraftIssues(validator().validate(draft.payload).issues, draft.mapping);
  const schemaDefects = (draft: ReturnType<typeof build>['draft']) =>
    issuesOf(draft)
      .filter((i) => i.category === 'SCHEMA_DEFECT')
      .map((i) => `${i.pointer}: ${i.message}`);
  const gapPaths = (draft: ReturnType<typeof build>['draft']) =>
    draft.mapping.filter((e) => !e.status.startsWith('MAPPED')).map((e) => e.path);

  const interestFor = (
    tax: string,
    payments: Parameters<typeof computeFirmInterest>[0]['payments'],
  ) =>
    computeFirmInterest({
      periodCode: 'FY2025-26',
      periodStart: '2025-04-01',
      periodEnd: '2026-03-31',
      dueDate: '2026-10-31',
      filingDate: '2026-10-20',
      taxBeforeInterest: tax,
      totalIncome: '600000.00',
      payments,
    });

  it('writes interest and fee and lets them move the balance payable', () => {
    const base = build('250000', '150000', '600000.00', within).draft;
    const gross = at(
      base.payload,
      '/ITR/ITR5/PartB_TTI/ComputationOfTaxLiability/GrossTaxPayable',
    ) as number;
    const interest = interestFor(String(gross), []);
    expect(interest.status).toBe('COMPUTED');
    const { draft } = build('250000', '150000', '600000.00', within, { interest });
    const tti = '/ITR/ITR5/PartB_TTI';
    const total = at(
      draft.payload,
      `${tti}/ComputationOfTaxLiability/IntrstPay/TotalIntrstPay`,
    ) as number;
    expect(total).toBeGreaterThan(0);
    expect(
      at(draft.payload, `${tti}/ComputationOfTaxLiability/AggregateTaxInterestLiability`),
    ).toBe(gross + total);
    expect(at(draft.payload, `${tti}/TaxPaid/BalTaxPayable`)).toBe(gross + total);
    expect(schemaDefects(draft)).toEqual([]);
    expect(gapPaths(draft)).not.toContain(`${tti}/ComputationOfTaxLiability/IntrstPay`);
  });

  it('keeps interest as a gap when a payment has no date, and says why', () => {
    const interest = interestFor('100000.00', [{ type: 'ADVANCE_TAX', amount: '50000.00' }]);
    expect(interest.status).toBe('NOT_COMPUTED');
    const { draft } = build('250000', '150000', '600000.00', within, { interest });
    const gap = draft.mapping.find((e) => e.path.endsWith('/IntrstPay'));
    expect(gap?.status).not.toMatch(/^MAPPED/);
    expect(JSON.stringify(gap)).toMatch(/could not be computed/);
  });

  it('writes valid bank accounts, the declaration and the auditor details without schema defects', () => {
    const { draft } = build('250000', '150000', '600000.00', within, {
      facts: {
        RESIDENTIAL_STATUS: 'RES',
        ITR_DUE_DATE: '2026-10-31',
        ITR_FILING_DATE: '2026-10-20',
        AUDIT_LIABLE_44AB: 'Y',
      },
      refundBanks: [
        {
          ifsc: 'HDFC0001234',
          bankName: 'HDFC Bank',
          accountNumber: '50100123456789',
          accountType: 'CA',
          useForRefund: true,
        },
      ],
      verification: {
        name: 'A Sharma',
        fatherName: 'R Sharma',
        pan: 'ABCPS1234D',
        capacity: 'PA',
        place: 'Bengaluru',
        date: '2026-10-20',
      },
      audit: {
        auditorName: 'K Rao and Co',
        auditorPan: 'AAAFK1234P',
        reportFurnishDate: '2026-09-25',
        acknowledgementNumber: '123456789012345',
      },
    });
    const p = draft.payload;
    expect(at(p, '/ITR/ITR5/PartB_TTI/Refund/BankAccountDtls/BankDtlsFlag')).toBe('Y');
    expect(at(p, '/ITR/ITR5/Verification/Declaration/Capacity')).toBe('PA');
    expect(at(p, '/ITR/ITR5/PartA_GEN2/AuditInfo/AudFrmPAN')).toBe('AAAFK1234P');
    expect(schemaDefects(draft)).toEqual([]);
    const gaps = gapPaths(draft);
    expect(gaps.some((g) => g.includes('/Verification'))).toBe(false);
    expect(gaps.some((g) => g.includes('/BankAccountDtls'))).toBe(false);
    expect(gaps.some((g) => g.includes('/AuditInfo'))).toBe(false);
  });

  it('leaves out an invalid bank account and a malformed declaration field, as gaps', () => {
    const { draft } = build('250000', '150000', '600000.00', within, {
      refundBanks: [
        {
          ifsc: 'bad',
          bankName: 'HDFC Bank',
          accountNumber: '50100123456789',
          accountType: 'CA',
          useForRefund: true,
        },
      ],
      verification: {
        name: 'A Sharma',
        fatherName: 'R Sharma',
        pan: 'AAAFS1234K',
        capacity: 'PA',
        place: 'Bengaluru',
        date: '20-10-2026',
      },
    });
    const gaps = gapPaths(draft);
    expect(gaps.some((g) => g.includes('/AddtnlBankDetails/0'))).toBe(true);
    expect(gaps.some((g) => g.endsWith('/Declaration/AssesseeVerPAN'))).toBe(true);
    expect(gaps.some((g) => g.endsWith('/Declaration/Date'))).toBe(true);
    expect(
      at(draft.payload, '/ITR/ITR5/PartB_TTI/Refund/BankAccountDtls/BankDtlsFlag'),
    ).toBeUndefined();
  });
});

describe('ITR-5 business loss carry-forward', () => {
  const FACTS = {
    RESIDENTIAL_STATUS: 'RES',
    ITR_DUE_DATE: '2026-10-31',
    ITR_FILING_DATE: '2026-10-20',
  };
  // Salaries of 20 lakh against sales of 10 lakh leave the firm with a loss.
  const lossy = (facts: Record<string, string>) =>
    build('0', '0', '2000000.00', within, { facts }).draft;
  const at2 = (draft: ReturnType<typeof lossy>, pointer: string) => at(draft.payload, pointer);

  it('carries the whole loss forward when no brought-forward loss is confirmed', () => {
    const draft = lossy({ ...FACTS, BROUGHT_FORWARD_LOSSES: 'N' });
    const loss = at2(
      draft,
      '/ITR/ITR5/ScheduleCFL/CurrentAYloss/LossSummaryDetail/BusLossOthThanSpecLossCF',
    ) as number;
    expect(loss).toBeGreaterThan(0);
    expect(
      at2(
        draft,
        '/ITR/ITR5/ScheduleCFL/TotalLossCFSummary/LossSummaryDetail/BusLossOthThanSpecLossCF',
      ),
    ).toBe(loss);
    // Total income stays at zero: a loss never reduces it below nil.
    expect(at2(draft, '/ITR/ITR5/PartB-TI/TotalIncome')).toBe(0);
    expect(
      draft.mapping.filter(
        (e) => e.path === '/ITR/ITR5/ScheduleCFL' && !e.status.startsWith('MAPPED'),
      ),
    ).toHaveLength(0);
  });

  it('leaves the carry-forward as a gap until the brought-forward fact is confirmed', () => {
    const cflGaps = (draft: ReturnType<typeof lossy>) =>
      draft.mapping.filter(
        (e) => e.path === '/ITR/ITR5/ScheduleCFL' && !e.status.startsWith('MAPPED'),
      );
    const unconfirmed = lossy(FACTS);
    expect(cflGaps(unconfirmed)).toHaveLength(1);
    expect(JSON.stringify(cflGaps(unconfirmed))).toMatch(/BROUGHT_FORWARD_LOSSES/);
    const existing = lossy({ ...FACTS, BROUGHT_FORWARD_LOSSES: 'Y' });
    expect(JSON.stringify(cflGaps(existing))).toMatch(/Brought-forward losses exist/);
  });
});
