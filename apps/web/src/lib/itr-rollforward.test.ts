import { describe, expect, it } from 'vitest';
import { parsePriorYearItr } from './itr-rollforward';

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
