import { describe, expect, it } from 'vitest';
import { findMissingItems, parsePriorYearItr } from './itr-rollforward';

const PRIOR_ITR1 = {
  ITR: {
    ITR1: {
      FormInfo: { FormCode: 'ITR1', AssessmentYear: '2025-26' },
      PartA_GEN1: {
        PAN: 'ABCDE1234F',
        AssesseeName: { FirstName: 'Asha', MiddleName: 'Kumar', SurName: 'Rao' },
        Address: {
          ResidenceNo: '12',
          RoadOrStreet: 'MG Road',
          LocalityOrArea: 'Indiranagar',
          CityOrTownOrDistrict: 'Bengaluru',
          State: 'Karnataka',
          PinCode: '560038',
          Country: 'India',
        },
      },
      PartA_GEN2: { MobileNo: '9876543210', EmailAddress: 'asha@example.in' },
      PartB_TI1: { ScheduleSalary: { Salary: '1500000' } },
      ScheduleOS: { OtherInc: { Interest: '42310' } },
      Refund: {
        BankAccountDetails: [
          {
            BankName: 'State Bank of India',
            IFSCCode: 'SBIN0001234',
            AccountNumber: '12345678901',
            AccountType: 'Savings',
          },
        ],
      },
    },
  },
};

describe('parsePriorYearItr', () => {
  it('extracts identity, banks and suggested heads from an official-style export', () => {
    const proposal = parsePriorYearItr(PRIOR_ITR1);
    expect(proposal.formCode).toBe('ITR1');
    expect(proposal.assessmentYear).toBe('2025-26');
    expect(proposal.pan).toBe('ABCDE1234F');
    expect(proposal.displayName).toBe('Asha Kumar Rao');
    expect(proposal.mobile).toBe('9876543210');
    expect(proposal.email).toBe('asha@example.in');
    expect(proposal.address).toContain('MG Road');
    expect(proposal.address).toContain('560038');
    expect(proposal.bankAccounts).toHaveLength(1);
    expect(proposal.bankAccounts[0]).toMatchObject({
      bankName: 'State Bank of India',
      ifsc: 'SBIN0001234',
      accountNumber: '12345678901',
      accountType: 'Savings',
    });
    expect(proposal.suggestedHeads).toEqual(['SALARY', 'OTHER_SOURCES']);
  });

  it('rejects a malformed PAN instead of proposing it', () => {
    const proposal = parsePriorYearItr({ PAN: 'not-a-pan' });
    expect(proposal.pan).toBeNull();
  });

  it('returns an empty proposal for unrecognised documents', () => {
    const proposal = parsePriorYearItr({ something: 'else' });
    expect(proposal.pan).toBeNull();
    expect(proposal.displayName).toBeNull();
    expect(proposal.bankAccounts).toEqual([]);
    expect(proposal.suggestedHeads).toEqual([]);
  });

  it('handles a flat name string and alternate bank keys', () => {
    const proposal = parsePriorYearItr({
      AssesseeName: 'Rajesh Iyer',
      BankDetails: [{ Bank: 'HDFC Bank', IFSC: 'HDFC0000099', AccNumber: '5555' }],
    });
    expect(proposal.displayName).toBe('Rajesh Iyer');
    expect(proposal.bankAccounts[0]).toMatchObject({
      bankName: 'HDFC Bank',
      ifsc: 'HDFC0000099',
      accountNumber: '5555',
    });
  });

  it('caps the number of bank accounts read', () => {
    const many = Array.from({ length: 50 }, (_, index) => ({ AccountNumber: `A${index}` }));
    const proposal = parsePriorYearItr({ Refund: { BankAccountDetails: many } });
    expect(proposal.bankAccounts).toHaveLength(20);
  });

  it('prefers AssesseeName over an earlier nested Name and supports CBDT ITR-2 keys', () => {
    const proposal = parsePriorYearItr({
      ScheduleS: { Salaries: [{ EmployerName: { Name: 'Acme Corp' } }] },
      PartA_GEN1: {
        PersonalInfo: {
          AssesseeName: { FirstName: 'Meera', SurNameOrOrgName: 'Nair' },
        },
      },
      Refund: {
        BankAccountDtls: {
          AddtnlBankDetails: [
            { BankName: 'ICICI Bank', IFSCCode: 'ICIC0000123', BankAccNo: '99887766' },
          ],
        },
      },
    });
    expect(proposal.displayName).toBe('Meera Nair');
    expect(proposal.suggestedHeads).toEqual(['SALARY']);
    expect(proposal.bankAccounts[0]).toMatchObject({
      bankName: 'ICICI Bank',
      ifsc: 'ICIC0000123',
      accountNumber: '99887766',
    });
  });
});

describe('findMissingItems (prior-year missing-item alert)', () => {
  const PRIOR = {
    ITR: {
      ITR1: {
        FormInfo: { FormCode: 'ITR1', AssessmentYear: '2025-26' },
        PartB_TI1: { ScheduleSalary: { Salary: '1500000' } },
        ScheduleOS: { OtherInc: { IntrstFrmSavingBank: '12500', IntrstFrmTermDeposit: '30000' } },
        UsrDeductUndChapVIA: {
          Section80C: '150000',
          Section80D: '25000',
          Section80TTA: '0',
        },
        ScheduleHP: { TotalIncomeOfHP: '0' },
      },
    },
  };
  const none = { incomeItems: [], deductionClaims: [] };

  it('lists every non-zero prior item that is absent now, and skips zero amounts', () => {
    const report = findMissingItems(PRIOR, none);
    expect(report.basis).toBe('UPLOADED_PRIOR_JSON_ONLY');
    expect(report.alerts.map((alert) => `${alert.kind}:${alert.code}`)).toEqual([
      'INCOME_HEAD:SALARY',
      'OTHER_SOURCE:SAVINGS_ACCOUNT_INTEREST',
      'OTHER_SOURCE:FIXED_DEPOSIT_INTEREST',
      'DEDUCTION:SEC_80C',
      'DEDUCTION:SEC_80D',
    ]);
    expect(
      report.alerts.every((alert) => alert.action === 'CONFIRM_CLOSED_OR_MISSING_DOCUMENT'),
    ).toBe(true);
    expect(report.alerts[3]).toMatchObject({ label: 'Chapter VI-A 80C', priorAmount: '150000' });
    expect(report.alerts[0]?.message).toContain('Confirm it has ended');
  });

  it('does not alert for an item that is entered, whatever its amount', () => {
    const report = findMissingItems(PRIOR, {
      incomeItems: [
        { headCode: 'SALARY' },
        { headCode: 'OTHER_SOURCES', subheadCode: 'BANK_INTEREST' },
        { headCode: 'OTHER_SOURCES', details: { sourceCategory: 'FIXED_DEPOSIT_INTEREST' } },
      ],
      deductionClaims: [{ provisionCode: 'SEC_80C' }],
    });
    expect(report.alerts.map((alert) => alert.code)).toEqual(['SEC_80D']);
  });

  it('treats interest reported without a split as satisfied by either interest category', () => {
    const unsplit = PRIOR_ITR1;
    const report = findMissingItems(unsplit, none);
    expect(report.alerts.map((alert) => alert.code)).toEqual(['SALARY', 'INTEREST_UNSPECIFIED']);
    const covered = findMissingItems(unsplit, {
      incomeItems: [
        { headCode: 'SALARY' },
        { headCode: 'OTHER_SOURCES', subheadCode: 'FIXED_DEPOSIT_INTEREST' },
      ],
      deductionClaims: [],
    });
    expect(covered.alerts).toEqual([]);
  });

  it('counts a capital transaction as the capital-gains head being entered', () => {
    const prior = { ScheduleCG: { ShortTerm: '8000' } };
    expect(findMissingItems(prior, none).alerts.map((alert) => alert.code)).toEqual([
      'CAPITAL_GAINS',
    ]);
    expect(findMissingItems(prior, { ...none, capitalTransactionCount: 1 }).alerts).toEqual([]);
  });

  it('notes a prior file that is not the immediately preceding year', () => {
    expect(findMissingItems(PRIOR, none, { caseAssessmentYear: 'AY 2026-27' }).yearNote).toBeNull();
    expect(findMissingItems(PRIOR, none, { caseAssessmentYear: 'AY 2027-28' }).yearNote).toContain(
      '2025-26',
    );
  });

  it('never reads an address or identifier number as a prior amount', () => {
    const scheduleS = {
      ScheduleS: {
        Salaries: [
          {
            NameOfEmployer: 'Synthetic Employer',
            TANofEmployer: 'SYNE12345A',
            AddressDetail: { PinCode: 560038, StateCode: '15', CityOrTownOrDistrict: 'Bengaluru' },
            Salarys: { GrossSalary: '900000' },
          },
        ],
      },
    };
    const [salary] = findMissingItems(scheduleS, none).alerts;
    expect(salary).toMatchObject({ code: 'SALARY', priorAmount: '900000' });
    // Only address numbers inside the schedule: no money, so no alert and no invented amount.
    const addressOnly = {
      ScheduleS: { Salaries: [{ AddressDetail: { PinCode: 560038, StateCode: '15' } }] },
    };
    expect(findMissingItems(addressOnly, none).alerts).toEqual([]);
    // Money present under an unrecognised key: reported, but without an amount.
    const unknownKey = { ScheduleHP: { AddressDetail: { PinCode: 560038 }, NetRent: '120000' } };
    expect(findMissingItems(unknownKey, none).alerts[0]).toMatchObject({
      code: 'HOUSE_PROPERTY',
      priorAmount: null,
    });
  });

  it('is pure and silent on an unrecognised document: nothing is invented', () => {
    const input = structuredClone(PRIOR);
    findMissingItems(input, none);
    expect(input).toEqual(PRIOR);
    expect(findMissingItems({ something: 'else' }, none)).toMatchObject({
      alerts: [],
      priorItemCount: 0,
      priorAssessmentYear: null,
    });
    expect(findMissingItems('not json', none).alerts).toEqual([]);
  });
});
