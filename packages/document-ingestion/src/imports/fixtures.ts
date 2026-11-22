/**
 * SYNTHETIC import fixtures. Every name, TAN and amount below is invented; none
 * is a real taxpayer, deductor or record, and none is an official portal file.
 * They are shared by unit tests and by the API and browser verification so one
 * documented example drives every layer.
 */
export const SYNTHETIC_SOURCE = {
  origin: 'synthetic fixture (not a portal download)',
  retrievedOn: '2026-07-01',
  assessmentYear: '2026-27',
} as const;

export function syntheticAis(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    contract: 'taxsuite.ais.v1',
    source: { ...SYNTHETIC_SOURCE },
    records: [
      {
        recordType: 'TDS',
        recordId: 'AIS-TDS-1',
        deductor: { name: 'Synthetic Employer Pvt Ltd', tan: 'SYNE12345A' },
        section: '192',
        amountPaid: '1500000.00',
        taxDeducted: '100000.00',
        transactionDate: '2026-03-31',
      },
      {
        recordType: 'SALARY',
        recordId: 'AIS-SAL-1',
        employer: { name: 'Synthetic Employer Pvt Ltd', tan: 'SYNE12345A' },
        reportedAmount: '1500000.00',
      },
      {
        recordType: 'SAVINGS_INTEREST',
        recordId: 'AIS-INT-1',
        payer: { name: 'Synthetic Savings Bank' },
        reportedAmount: '12500.00',
      },
      {
        recordType: 'FD_INTEREST',
        recordId: 'AIS-FD-1',
        payer: { name: 'Synthetic FD Bank', tan: 'SYNB12345B' },
        reportedAmount: '30000.00',
        derivedAmount: '30000.00',
        feedbackStatus: 'NONE',
      },
      {
        recordType: 'DIVIDEND',
        recordId: 'AIS-DIV-1',
        payer: { name: 'Synthetic Equity Fund' },
        reportedAmount: '5000.00',
      },
    ],
    ...overrides,
  };
}

export const SYNTHETIC_FORM26AS_CSV = [
  '#contract=taxsuite.form26as.v1',
  '#retrievedOn=2026-07-01',
  '#origin=synthetic fixture (not a portal download)',
  '#assessmentYear=2026-27',
  'section,deductorName,deductorTan,amountPaid,taxDeducted,taxDeposited,transactionDate,bookingStatus',
  '192,Synthetic Employer Pvt Ltd,SYNE12345A,1500000.00,100000.00,100000.00,2026-03-31,F',
  '194A,Synthetic FD Bank,SYNB12345B,30000.00,3000.00,3000.00,2026-02-28,F',
  '',
].join('\n');

export function syntheticPrefill(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    contract: 'taxsuite.prefill.v1',
    source: { ...SYNTHETIC_SOURCE },
    profile: {
      name: 'Synthetic Taxpayer',
      residentialStatus: 'RESIDENT',
      citizenship: 'Indian',
      identityCategory: 'INDIVIDUAL',
      assessmentYear: '2026-27',
    },
    ...overrides,
  };
}
