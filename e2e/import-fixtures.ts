/**
 * Synthetic import files (invented names, TANs and amounts; not portal downloads).
 * They follow the TaxSuite import contracts documented in
 * docs/IMPORT_SOURCE_FORMATS_2026-11-23.md.
 */
export const SOURCE = {
  origin: 'synthetic fixture',
  retrievedOn: '2026-07-01',
  assessmentYear: '2026-27',
};
export const AIS = {
  contract: 'taxsuite.ais.v1',
  source: SOURCE,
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
      employer: { name: 'Synthetic Employer Pvt Ltd', tan: 'SYNE12345A' },
      reportedAmount: '1500000.00',
    },
    {
      recordType: 'SAVINGS_INTEREST',
      payer: { name: 'Synthetic Savings Bank' },
      reportedAmount: '12500.00',
    },
    {
      recordType: 'FD_INTEREST',
      payer: { name: 'Synthetic FD Bank', tan: 'SYNB12345B' },
      reportedAmount: '30000.00',
    },
  ],
};
export const FORM26AS = [
  '#contract=taxsuite.form26as.v1',
  '#retrievedOn=2026-07-01',
  '#origin=synthetic fixture',
  'section,deductorName,deductorTan,amountPaid,taxDeducted,taxDeposited,transactionDate,bookingStatus',
  '192,Synthetic Employer Pvt Ltd,SYNE12345A,1500000.00,100000.00,100000.00,2026-03-31,F',
  '194A,Synthetic FD Bank,SYNB12345B,30000.00,3000.00,3000.00,2026-02-28,F',
  '',
].join('\n');
export const PREFILL = {
  contract: 'taxsuite.prefill.v1',
  source: SOURCE,
  profile: {
    name: 'Synthetic Taxpayer',
    residentialStatus: 'RESIDENT',
    citizenship: 'Indian',
    identityCategory: 'INDIVIDUAL',
    assessmentYear: '2026-27',
  },
};
