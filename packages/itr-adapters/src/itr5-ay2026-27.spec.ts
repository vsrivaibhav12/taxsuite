import { readFileSync } from 'node:fs';
import path from 'node:path';
import { buildBooksStatements, computeFirm, type FirmPartnerInput } from '@taxsuite/tax-engine';
import { CANDIDATE_ITR5_SCHEMA_V1_1, Draft04StructuralValidator } from '@taxsuite/validation';
import { describe, expect, it } from 'vitest';
import { classifyDraftIssues } from './draft-validation';
import { buildItr5Ay2026_27Draft, type Itr5Partner } from './itr5-ay2026-27';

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
