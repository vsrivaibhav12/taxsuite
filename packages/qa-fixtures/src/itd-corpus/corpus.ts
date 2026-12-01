import type { IncomeItem, TaxCaseInput } from '@taxsuite/domain';

/**
 * 100 synthetic AY 2026-27 cases built to be keyed into the Income Tax Department's own offline
 * utility and compared with this engine. Every case is invented; none holds client data. The cases
 * are chosen at the thresholds where tax software disagrees: the 87A rebate and its marginal relief,
 * every surcharge boundary, senior-citizen limits, Chapter VI-A edge cases, special-rate gains,
 * house-property loss, presumptive income and the 234A/234B/234C/234F interest rules.
 *
 * The inputs are not expected results. The expected figures come from the utility, recorded by a
 * person; this module only fixes what to enter.
 */
export interface ItdCase {
  id: string;
  category: string;
  title: string;
  input: TaxCaseInput;
}

const id = (suffix: string): string => `00000000-0000-4000-8000-${suffix.padStart(12, '0')}`;

type Deduction = TaxCaseInput['deductions'][number];
type Credit = TaxCaseInput['credits'][number];
type CapitalTransaction = TaxCaseInput['capitalTransactions'][number];

let counter = 0;
const next = (): string => (counter += 1).toString(16).padStart(6, '0');

function salary(gross: string, details: Record<string, unknown> = {}): IncomeItem {
  return {
    id: id(`5a${next()}`),
    headCode: 'SALARY',
    sourceName: 'Synthetic Employer',
    grossAmount: gross,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { employerName: 'Synthetic Employer', professionalTax: '0.00', ...details },
  };
}

function other(subheadCode: string, amount: string): IncomeItem {
  return {
    id: id(`0b${next()}`),
    headCode: 'OTHER_SOURCES',
    subheadCode,
    sourceName: 'Synthetic Payer',
    grossAmount: amount,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: {},
  };
}

function houseProperty(
  propertyType: 'SELF_OCCUPIED' | 'LET_OUT',
  annualValue: string,
  localTaxes: string,
  interest: string,
): IncomeItem {
  return {
    id: id(`4b${next()}`),
    headCode: 'HOUSE_PROPERTY',
    sourceName: 'Synthetic Property',
    grossAmount: annualValue,
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { propertyType, localTaxes, interestOnBorrowedCapital: interest },
  };
}

function presumptive(scheme: 'S44AD' | 'S44ADA', digital: string, cash: string): IncomeItem {
  return {
    id: id(`9d${next()}`),
    headCode: 'BUSINESS_PROFESSION',
    sourceName: 'Synthetic Business',
    grossAmount: '0.00',
    exemptAmount: '0.00',
    currencyCode: 'INR',
    details: { scheme, natureOfBusiness: '09028', receiptsDigital: digital, receiptsOther: cash },
  };
}

function deduction(
  provisionCode: string,
  amount: string,
  details: Record<string, unknown> = {},
): Deduction {
  return {
    id: id(`de${next()}`),
    provisionCode,
    claimedAmount: amount,
    evidenceStatus: 'SUPPORTED',
    details,
  };
}

function credit(creditType: Credit['creditType'], amount: string, paymentDate?: string): Credit {
  return {
    id: id(`c7${next()}`),
    creditType,
    amountClaimed: amount,
    ...(paymentDate ? { paymentDate } : {}),
    details: {},
  } as Credit;
}

function listedEquity(
  acquired: string,
  sold: string,
  consideration: string,
  cost: string,
): CapitalTransaction {
  return {
    id: id(`c9${next()}`),
    assetClass: 'LISTED_EQUITY',
    transactionType: 'TRANSFER',
    acquisitionDate: acquired,
    transferDate: sold,
    grossConsideration: consideration,
    acquisitionCost: cost,
    transferExpenses: '0.00',
    improvementCost: '0.00',
    sttAmount: '500.00',
    details: {},
  };
}

interface Parts {
  income?: IncomeItem[];
  deductions?: Deduction[];
  credits?: Credit[];
  gains?: CapitalTransaction[];
  /** Taxpayer date of birth, for the age-based limits. */
  dob?: string;
  filing?: string;
}

function build(parts: Parts): TaxCaseInput {
  const fact = (suffix: string, factCode: string, value: string) => ({
    id: id(`fa${suffix}${next()}`),
    caseId: id('ca5e'),
    factCode,
    value,
    status: 'CONFIRMED' as const,
    provenance: { note: 'Synthetic corpus fact' },
    version: 1,
  });
  return {
    case: {
      id: id('ca5e'),
      firmId: id('f12m'),
      clientId: id('c11e'),
      taxPeriod: {
        id: id('per1'),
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
      fact('01', 'ITR_DUE_DATE', '2026-07-31'),
      fact('02', 'ITR_FILING_DATE', parts.filing ?? '2026-07-28'),
      ...(parts.dob ? [fact('03', 'TAXPAYER.DOB', parts.dob)] : []),
      fact('04', 'RESIDENTIAL_STATUS', 'RESIDENT'),
    ],
    incomeItems: parts.income ?? [],
    capitalTransactions: parts.gains ?? [],
    deductions: parts.deductions ?? [],
    credits: parts.credits ?? [],
    losses: [],
    elections: [],
    accountingSnapshotRefs: [],
  };
}

const inr = (value: string): string =>
  Number(value).toLocaleString('en-IN', { maximumFractionDigits: 2 });

function cases(): ItdCase[] {
  const out: ItdCase[] = [];
  const add = (category: string, title: string, parts: Parts): void => {
    const sequence = out.filter((item) => item.category === category).length + 1;
    out.push({
      id: `ITD-${category}-${String(sequence).padStart(3, '0')}`,
      category,
      title,
      input: build(parts),
    });
  };

  // A. Salary only: the 87A rebate, marginal relief and every surcharge boundary, both regimes shown.
  for (const gross of [
    '600000',
    '775000',
    '1275000',
    '1275001',
    '1280000',
    '1300000',
    '1500000',
    '2000000',
    '2500000',
    '5075000',
    '5075001',
    '5100000',
    '10075000',
    '10075001',
    '20075000',
    '20075001',
    '300000',
    '700000',
    '1000000',
    '3000000',
  ]) {
    add('SAL', `Salary Rs ${inr(gross)} only`, { income: [salary(`${gross}.00`)] });
  }

  // B. Old-regime deductions on a salary.
  const old = (label: string, gross: string, deductions: Deduction[]): void =>
    add('OLD', label, { income: [salary(`${gross}.00`)], deductions });
  old('Salary 9,00,000 with 80C 1,50,000', '900000', [deduction('SEC_80C', '150000.00')]);
  old('Salary 9,00,000 with 80C above the cap', '900000', [deduction('SEC_80C', '200000.00')]);
  old('Salary 12,00,000 with 80C and 80D self', '1200000', [
    deduction('SEC_80C', '150000.00'),
    deduction('SEC_80D', '25000.00', { selfFamilyPremium: '25000.00' }),
  ]);
  old('Salary 12,00,000 with 80D self and parents (non-senior)', '1200000', [
    deduction('SEC_80D', '50000.00', { selfFamilyPremium: '25000.00', parentsPremium: '25000.00' }),
  ]);
  old('Salary 12,00,000 with 80D self and senior parents', '1200000', [
    deduction('SEC_80D', '75000.00', {
      selfFamilyPremium: '25000.00',
      parentsPremium: '50000.00',
      parentsSenior: true,
    }),
  ]);
  old('Salary 12,00,000 with 80D preventive check-up 5,000 over a full premium', '1200000', [
    deduction('SEC_80D', '30000.00', {
      selfFamilyPremium: '25000.00',
      preventiveCheckup: '5000.00',
    }),
  ]);
  old('Salary 15,00,000 with 80C and employee NPS 80CCD(1B)', '1500000', [
    deduction('SEC_80C', '150000.00'),
    deduction('SEC_80CCD_1B', '50000.00'),
  ]);
  old('Salary 15,00,000 with 80E education-loan interest', '1500000', [
    deduction('SEC_80E', '80000.00', { loanPeriodYears: 3 }),
  ]);
  old('Salary 18,00,000 with 80G 100% donation', '1800000', [
    deduction('SEC_80G', '40000.00', { category: '100_NOP', doneeName: 'Synthetic Fund' }),
  ]);
  old('Salary 18,00,000 with 80G 50% donation', '1800000', [
    deduction('SEC_80G', '40000.00', { category: '50_NOP', doneeName: 'Synthetic Fund' }),
  ]);
  old('Salary 18,00,000 with 80G cash donation above 2,000', '1800000', [
    deduction('SEC_80G', '10000.00', {
      category: '100_NOP',
      doneeName: 'Synthetic Fund',
      cashAmount: '10000.00',
    }),
  ]);
  old('Salary 18,00,000 with 80G cash donation within 2,000', '1800000', [
    deduction('SEC_80G', '2000.00', {
      category: '100_NOP',
      doneeName: 'Synthetic Fund',
      cashAmount: '2000.00',
    }),
  ]);
  old('Salary 20,00,000 with employer NPS 80CCD(2) on Basic+DA 8,00,000', '2000000', [
    deduction('SEC_80CCD_2', '120000.00', { basicAndDaAmount: '800000.00', employerType: 'OTHER' }),
  ]);
  old('Salary 20,00,000 with employer NPS 80CCD(2), government employer', '2000000', [
    deduction('SEC_80CCD_2', '120000.00', { basicAndDaAmount: '800000.00', employerType: 'GOVT' }),
  ]);
  old('Salary 5,50,000 with 80C', '550000', [deduction('SEC_80C', '50000.00')]);
  old('Salary 5,60,000 with no deduction (87A edge, old regime)', '560000', []);
  old('Salary 6,00,000 with 80C 1,00,000 (old-regime 87A threshold)', '600000', [
    deduction('SEC_80C', '100000.00'),
  ]);
  old('Salary 6,00,001 with 80C 1,00,000 (just above the old-regime threshold)', '600001', [
    deduction('SEC_80C', '100000.00'),
  ]);

  // C. Senior and super-senior citizens.
  const senior = (label: string, dob: string, gross: string, extra: Partial<Parts> = {}): void =>
    add('SEN', label, { dob, income: [salary(`${gross}.00`)], ...extra });
  senior('Senior citizen, salary 4,00,000', '1960-01-01', '400000');
  senior('Senior citizen, salary 5,60,000', '1960-01-01', '560000');
  senior('Super senior citizen, salary 6,00,000', '1944-01-01', '600000');
  senior('Super senior citizen, salary 8,00,000', '1944-01-01', '800000');
  senior('Senior with savings and FD interest 60,000 under 80TTB', '1960-01-01', '300000', {
    income: [
      salary('300000.00'),
      other('BANK_INTEREST', '30000.00'),
      other('FIXED_DEPOSIT_INTEREST', '30000.00'),
    ],
    deductions: [deduction('SEC_80TTB', '50000.00')],
  });
  senior('Senior with savings interest 20,000 and 80TTB claim', '1960-01-01', '300000', {
    income: [salary('300000.00'), other('BANK_INTEREST', '20000.00')],
    deductions: [deduction('SEC_80TTB', '20000.00')],
  });
  senior('Non-senior with savings interest 20,000 and 80TTA claim', '1990-01-01', '600000', {
    income: [salary('600000.00'), other('BANK_INTEREST', '20000.00')],
    deductions: [deduction('SEC_80TTA', '10000.00')],
  });
  senior('Senior with 80D self and parents both senior', '1960-01-01', '900000', {
    deductions: [
      deduction('SEC_80D', '100000.00', {
        selfFamilyPremium: '50000.00',
        selfFamilySenior: true,
        parentsPremium: '50000.00',
        parentsSenior: true,
      }),
    ],
  });
  senior('Senior citizen pension-style income 7,00,000 with 80C', '1955-01-01', '700000', {
    deductions: [deduction('SEC_80C', '100000.00')],
  });
  senior('Turning 60 exactly at the year end', '1966-03-31', '450000');

  // D. Other-sources income and dividend.
  for (const [label, items] of [
    ['Salary 7,00,000 with dividend 50,000', [salary('700000.00'), other('DIVIDEND', '50000.00')]],
    [
      'Salary 12,75,000 with dividend 1,00,000',
      [salary('1275000.00'), other('DIVIDEND', '100000.00')],
    ],
    [
      'Salary 5,00,000 with FD interest 1,50,000',
      [salary('500000.00'), other('FIXED_DEPOSIT_INTEREST', '150000.00')],
    ],
    [
      'Salary 12,00,000 with savings interest 40,000',
      [salary('1200000.00'), other('BANK_INTEREST', '40000.00')],
    ],
    ['Dividend only 6,00,000', [other('DIVIDEND', '600000.00')]],
    ['FD interest only 3,00,000', [other('FIXED_DEPOSIT_INTEREST', '300000.00')]],
    [
      'Salary 6,00,000 with savings interest 12,000 and 80TTA',
      [salary('600000.00'), other('BANK_INTEREST', '12000.00')],
    ],
    [
      'Salary 52,00,000 with dividend 10,00,000 (surcharge cap on dividend)',
      [salary('5200000.00'), other('DIVIDEND', '1000000.00')],
    ],
  ] as const) {
    add('OS', label, { income: [...items] });
  }

  // E. Capital gains with salary, rebate and surcharge.
  const gain = (label: string, income: IncomeItem[], gains: CapitalTransaction[]): void =>
    add('CG', label, { income, gains });
  gain(
    'Salary 6,75,000 with STCG 111A 1,00,000',
    [salary('675000.00')],
    [listedEquity('2025-06-01', '2025-12-01', '400000.00', '300000.00')],
  );
  gain(
    'Salary 12,75,000 with LTCG 112A 2,00,000',
    [salary('1275000.00')],
    [listedEquity('2023-01-01', '2025-08-01', '600000.00', '400000.00')],
  );
  gain(
    'Salary 6,00,000 with LTCG 112A exactly at the 1,25,000 exemption',
    [salary('600000.00')],
    [listedEquity('2023-01-01', '2025-08-01', '525000.00', '400000.00')],
  );
  gain(
    'Salary 6,00,000 with LTCG 112A 1,25,001',
    [salary('600000.00')],
    [listedEquity('2023-01-01', '2025-08-01', '525001.00', '400000.00')],
  );
  gain(
    'No salary, LTCG 112A 9,00,000',
    [],
    [listedEquity('2022-01-01', '2025-09-01', '1500000.00', '600000.00')],
  );
  gain(
    'No salary, STCG 111A 9,00,000',
    [],
    [listedEquity('2025-05-01', '2025-09-01', '1500000.00', '600000.00')],
  );
  gain(
    'Salary 51,00,000 with LTCG 112A 20,00,000 (surcharge on special rate)',
    [salary('5100000.00')],
    [listedEquity('2022-01-01', '2025-09-01', '3000000.00', '1000000.00')],
  );
  gain(
    'Salary 12,75,000 with STCG 111A and LTCG 112A together',
    [salary('1275000.00')],
    [
      listedEquity('2025-06-01', '2025-12-01', '400000.00', '300000.00'),
      listedEquity('2022-01-01', '2025-08-01', '700000.00', '400000.00'),
    ],
  );
  gain(
    'Capital loss only (short-term), salary 9,00,000',
    [salary('900000.00')],
    [listedEquity('2025-06-01', '2025-12-01', '200000.00', '300000.00')],
  );
  gain(
    'Long-term loss only, salary 9,00,000',
    [salary('900000.00')],
    [listedEquity('2022-01-01', '2025-08-01', '200000.00', '400000.00')],
  );
  gain(
    'Short-term gain and long-term loss, salary 9,00,000',
    [salary('900000.00')],
    [
      listedEquity('2025-06-01', '2025-12-01', '500000.00', '300000.00'),
      listedEquity('2022-01-01', '2025-08-01', '200000.00', '400000.00'),
    ],
  );
  gain(
    'Salary 2,00,000 with STCG 111A 3,00,000 (basic exemption absorbs the gap)',
    [salary('200000.00')],
    [listedEquity('2025-06-01', '2025-12-01', '600000.00', '300000.00')],
  );

  // F. House property.
  const hp = (label: string, items: IncomeItem[]): void => add('HP', label, { income: items });
  hp('Salary 9,00,000 with self-occupied property, loan interest 1,50,000', [
    salary('900000.00'),
    houseProperty('SELF_OCCUPIED', '0.00', '0.00', '150000.00'),
  ]);
  hp('Salary 9,00,000 with self-occupied property, loan interest 2,50,000 (cap)', [
    salary('900000.00'),
    houseProperty('SELF_OCCUPIED', '0.00', '0.00', '250000.00'),
  ]);
  hp('Salary 9,00,000 with let-out rent 3,60,000', [
    salary('900000.00'),
    houseProperty('LET_OUT', '360000.00', '20000.00', '0.00'),
  ]);
  hp('Salary 9,00,000 with let-out rent 3,60,000 and loan interest 1,00,000', [
    salary('900000.00'),
    houseProperty('LET_OUT', '360000.00', '20000.00', '100000.00'),
  ]);
  hp('Salary 12,00,000 with let-out loss 1,00,000 (set-off cap 2,00,000)', [
    salary('1200000.00'),
    houseProperty('LET_OUT', '120000.00', '0.00', '220000.00'),
  ]);
  hp('Salary 12,00,000 with let-out loss above the 2,00,000 set-off cap', [
    salary('1200000.00'),
    houseProperty('LET_OUT', '100000.00', '0.00', '500000.00'),
  ]);
  hp('Salary 12,00,000 with two properties, one self-occupied and one let out', [
    salary('1200000.00'),
    houseProperty('SELF_OCCUPIED', '0.00', '0.00', '100000.00'),
    houseProperty('LET_OUT', '240000.00', '10000.00', '50000.00'),
  ]);
  hp('Salary 20,00,000 with let-out rent 12,00,000', [
    salary('2000000.00'),
    houseProperty('LET_OUT', '1200000.00', '60000.00', '0.00'),
  ]);
  hp('Self-occupied loan interest exactly at the 2,00,000 cap, salary 15,00,000', [
    salary('1500000.00'),
    houseProperty('SELF_OCCUPIED', '0.00', '0.00', '200000.00'),
  ]);
  hp('Let-out rent only 6,00,000', [houseProperty('LET_OUT', '600000.00', '30000.00', '0.00')]);

  // G. Presumptive business.
  const pres = (label: string, items: IncomeItem[], extra: Partial<Parts> = {}): void =>
    add('PRE', label, { income: items, ...extra });
  pres('S44AD digital turnover 50,00,000', [presumptive('S44AD', '5000000.00', '0.00')]);
  pres('S44AD cash turnover 50,00,000', [presumptive('S44AD', '0.00', '5000000.00')]);
  pres('S44AD mixed turnover 40,00,000 digital and 20,00,000 cash', [
    presumptive('S44AD', '4000000.00', '2000000.00'),
  ]);
  pres('S44AD turnover 3,00,00,000 mostly digital', [presumptive('S44AD', '30000000.00', '0.00')]);
  pres('S44ADA professional receipts 30,00,000 digital', [
    presumptive('S44ADA', '3000000.00', '0.00'),
  ]);
  pres('S44ADA professional receipts 60,00,000 digital', [
    presumptive('S44ADA', '6000000.00', '0.00'),
  ]);
  pres('S44AD digital turnover exactly 2,00,00,000', [presumptive('S44AD', '20000000.00', '0.00')]);
  pres('S44ADA receipts 50,00,000 half in cash', [
    presumptive('S44ADA', '2500000.00', '2500000.00'),
  ]);
  pres('S44AD with salary 5,00,000', [
    presumptive('S44AD', '2000000.00', '0.00'),
    salary('500000.00'),
  ]);
  pres(
    'S44AD with FD interest 80,000 and an advance-tax shortfall',
    [presumptive('S44AD', '3000000.00', '0.00'), other('FIXED_DEPOSIT_INTEREST', '80000.00')],
    {
      credits: [credit('ADVANCE_TAX', '10000.00', '2026-03-10')],
    },
  );

  // H. Interest: 234A, 234B, 234C, 234F.
  const interest = (label: string, parts: Parts): void => add('INT', label, parts);
  const base = { income: [salary('2000000.00')] };
  interest('Salary 20,00,000, TDS only, filed on time', {
    ...base,
    credits: [credit('TDS', '100000.00')],
  });
  interest('Salary 20,00,000, TDS only, filed in September (234A)', {
    ...base,
    credits: [credit('TDS', '100000.00')],
    filing: '2026-09-10',
  });
  interest('Salary 20,00,000, advance tax paid in four instalments', {
    ...base,
    credits: [
      credit('TDS', '100000.00'),
      credit('ADVANCE_TAX', '14000.00', '2025-06-14'),
      credit('ADVANCE_TAX', '28000.00', '2025-09-14'),
      credit('ADVANCE_TAX', '28000.00', '2025-12-14'),
      credit('ADVANCE_TAX', '22400.00', '2026-03-14'),
    ],
  });
  interest('Salary 20,00,000, one late March advance-tax payment', {
    ...base,
    credits: [credit('TDS', '100000.00'), credit('ADVANCE_TAX', '92400.00', '2026-03-14')],
  });
  interest('Salary 20,00,000, self-assessment tax paid before filing (234B(2))', {
    ...base,
    credits: [credit('TDS', '100000.00'), credit('SELF_ASSESSMENT_TAX', '92400.00', '2026-06-15')],
  });
  interest('Salary 20,00,000, advance tax at exactly 90% of assessed tax', {
    ...base,
    credits: [credit('TDS', '100000.00'), credit('ADVANCE_TAX', '83160.00', '2026-03-14')],
  });
  interest('Salary 20,00,000, tax after TDS below 10,000 (no advance tax)', {
    income: [salary('1000000.00')],
    credits: [credit('TDS', '50000.00')],
  });
  interest('Senior citizen salary 20,00,000 (no advance-tax obligation if no business)', {
    ...base,
    dob: '1960-01-01',
    credits: [credit('TDS', '100000.00')],
  });
  interest('Salary 4,00,000 filed in September (234F low-income cap)', {
    income: [salary('400000.00')],
    filing: '2026-09-10',
  });
  interest('Salary 8,00,000 filed in January (234F 10,000)', {
    income: [salary('800000.00')],
    filing: '2027-01-15',
  });
  interest('Salary 8,00,000 filed in December (234F 5,000)', {
    income: [salary('800000.00')],
    filing: '2026-12-20',
  });
  interest('Capital gain arising in March with advance tax by 15 March (234C proviso)', {
    income: [salary('1500000.00')],
    gains: [listedEquity('2022-01-01', '2026-03-05', '2500000.00', '500000.00')],
    credits: [credit('TDS', '100000.00'), credit('ADVANCE_TAX', '150000.00', '2026-03-14')],
  });

  return out;
}

export const ITD_CORPUS: readonly ItdCase[] = Object.freeze(cases());
