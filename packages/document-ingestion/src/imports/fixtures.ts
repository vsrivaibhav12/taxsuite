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

export const SYNTHETIC_FORM26AS_TEXT = [
  'Form 26AS / Annual Tax Statement',
  'PART-I ^ Details of Tax Deducted at Source',
  '',
  '^ Sr. No. ^ Section ^ Transaction Date ^ Status of Booking ^ Amount Paid / Credited(Rs.) ^ Tax Deducted(Rs.) ^ TDS Deposited(Rs.) ^ Name of Deductor ^ TAN of Deductor',
  '^ 1 ^ 192 ^ 31-Mar-2026 ^ F ^ 1,500,000.00 ^ 100,000.00 ^ 100,000.00 ^ Synthetic Employer Pvt Ltd ^ SYNE12345A',
  '^ 2 ^ 194A ^ 28-Feb-2026 ^ F ^ 30,000.00 ^ 3,000.00 ^ 3,000.00 ^ Synthetic FD Bank ^ SYNB12345B',
  '',
].join('\n');

export const SYNTHETIC_AIS_OFFICIAL_JSON: Record<string, unknown> = {
  partB: {
    sections: [
      {
        sectionKey: 'SALARY',
        heading: 'Salary',
        elements: [
          {
            title: 'Salary',
            l1: {
              columnLabel: ['Amount Paid/Credited', 'Status'],
              columnData: [['1500000.00', 'Active']],
            },
            l2: {
              columnLabel: ['Information Source', 'TSN'],
              columnData: [['Synthetic Employer Pvt Ltd', 'SYNE12345A']],
            },
          },
        ],
      },
      {
        sectionKey: 'TDS',
        heading: 'Tax Deducted at Source (TDS)',
        elements: [
          {
            title: 'Tax Deducted at Source (TDS)',
            l1: {
              columnLabel: ['Section', 'Amount Paid/Credited', 'TDS Deducted', 'Status'],
              columnData: [
                ['192', '1500000.00', '100000.00', 'Active'],
                ['194A', '30000.00', '3000.00', 'Inactive'],
              ],
            },
            l2: {
              columnLabel: ['Information Source', 'TSN'],
              columnData: [
                ['Synthetic Employer Pvt Ltd', 'SYNE12345A'],
                ['Synthetic FD Bank', 'SYNB12345B'],
              ],
            },
          },
        ],
      },
      {
        sectionKey: 'INTEREST',
        heading: 'Other Interest',
        elements: [
          {
            title: 'Interest on Saving Bank',
            l1: {
              columnLabel: ['Interest Amount', 'Status'],
              columnData: [['12500.00', 'Active']],
            },
            l2: {
              columnLabel: ['Information Source'],
              columnData: [['Synthetic Savings Bank']],
            },
          },
        ],
      },
      {
        sectionKey: 'UNKNOWN',
        heading: 'Unsupported table',
        elements: [
          {
            title: 'Some Unsupported Table',
            l1: {
              columnLabel: ['Value'],
              columnData: [['999.00']],
            },
          },
        ],
      },
    ],
  },
};

export const SYNTHETIC_PREFILL_OFFICIAL_JSON: Record<string, unknown> = {
  assessmentYear: '2026-27',
  profile: {
    name: 'Synthetic Taxpayer',
    residentialStatus: 'RESIDENT',
    citizenship: 'Indian',
    identityCategory: 'INDIVIDUAL',
  },
  address: { secret: 'do-not-read' },
  bankDetails: { secret: 'do-not-read' },
};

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
